import type { UpdaterService } from '@shared/application/ports';
import type { AppUpdateState, UpdateFeed } from '@shared/domain/app/update';
import { updateProblemOf } from '@shared/domain/app/update';
import { redactSecrets } from '@shared/kernel/redact';
import { note } from './journal';

/**
 * A atualização automática do app instalado, pelo electron-updater: procura o
 * latest.yml nas versões do GitHub (ou num endereço da empresa), baixa o
 * instalador novo em segundo plano (só o que mudou, quando dá) e instala ao
 * fechar. "Reiniciar e atualizar" instala na hora e abre de novo.
 *
 * O token de um repositório privado sai do cofre só na hora de procurar, e
 * nunca vai para a tela nem para o arquivo de dados.
 */

/** O pedaço do electron-updater que o app usa (o NsisUpdater), para os testes poderem passar um de mentira. */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  addAuthHeader(token: string): void;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: string, listener: (...args: never[]) => void): unknown;
}

export interface UpdaterOptions {
  /** Só o app instalado no Windows se atualiza: no desenvolvimento e no protótipo, não há o que instalar. */
  supported: boolean;
  /** Um segredo do cofre (ATUALIZACOES_TOKEN). */
  secret(name: string): string | undefined;
  /** Cria o atualizador para uma origem; o de verdade é o NsisUpdater. */
  create?(feed: Record<string, unknown>): Promise<UpdaterLike>;
}

/** As opções do electron-updater para a origem: as versões do GitHub, ou uma pasta qualquer (generic). */
export function feedOptions(feed: UpdateFeed, token: string | undefined): Record<string, unknown> {
  if (feed.kind === 'github') return { provider: 'github', owner: feed.owner, repo: feed.repo, ...(token ? { private: true, token } : {}) };
  return { provider: 'generic', url: feed.url };
}

async function nsisUpdater(feed: Record<string, unknown>): Promise<UpdaterLike> {
  // Carregado só quando o app instalado procura: o desenvolvimento nunca precisa dele.
  const updater = await import('electron-updater');
  const { NsisUpdater } = (updater as unknown as { default?: typeof updater }).default ?? updater;
  return new NsisUpdater(feed as never) as unknown as UpdaterLike;
}

export function createUpdater(options: UpdaterOptions): UpdaterService {
  const listeners = new Set<(state: AppUpdateState) => void>();
  let state: AppUpdateState = { status: options.supported ? 'idle' : 'unsupported' };
  let current: { key: string; updater: UpdaterLike } | null = null;
  let checking: Promise<void> | null = null;

  const tell = (next: AppUpdateState): void => {
    state = next;
    for (const listener of listeners) listener(state);
  };
  const stamp = (): string => new Date().toISOString();

  function wire(updater: UpdaterLike): void {
    updater.on('checking-for-update', () => tell({ ...state, status: 'checking', problem: undefined, detail: undefined }));
    updater.on('update-not-available', () => tell({ status: 'current', checkedAt: stamp() }));
    updater.on('update-available', (info: { version?: string }) => tell({ status: 'downloading', version: info?.version, percent: 0, checkedAt: stamp() }));
    updater.on('download-progress', (progress: { percent?: number }) =>
      tell({ ...state, status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0))) }),
    );
    updater.on('update-downloaded', (info: { version?: string }) => {
      note('a new version of the app is ready', { version: info?.version ?? '' });
      tell({ status: 'ready', version: info?.version ?? state.version, checkedAt: stamp() });
    });
    updater.on('error', (error: Error) => {
      const said = redactSecrets(String(error?.message ?? error), [options.secret('ATUALIZACOES_TOKEN') ?? '']).slice(0, 300);
      // Uma versão já baixada continua pronta: o erro de uma procura depois dela não a perde.
      if (state.status === 'ready') return;
      tell({ status: 'failed', problem: updateProblemOf(said), detail: said, checkedAt: stamp() });
    });
  }

  async function updaterFor(feed: UpdateFeed): Promise<UpdaterLike> {
    const token = options.secret('ATUALIZACOES_TOKEN');
    // Um token novo (ou outra origem) cria outro atualizador: o antigo guardava o token velho.
    const key = `${JSON.stringify(feed)}#${token ? token.length : 0}:${token ? token.slice(-4) : ''}`;
    if (current?.key === key) return current.updater;
    const updater = await (options.create ?? nsisUpdater)(feedOptions(feed, token));
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    // O registro do electron-updater escreve endereços e cabeçalhos; o app tem o próprio diário.
    updater.logger = null;
    if (feed.kind === 'url' && token) updater.addAuthHeader(`Bearer ${token}`);
    wire(updater);
    current = { key, updater };
    return updater;
  }

  return {
    state: () => state,
    async check({ feed }) {
      if (!options.supported) return tell({ status: 'unsupported' });
      // Já baixada: nada a procurar até instalar.
      if (state.status === 'ready') return tell({ ...state });
      if (checking) return checking;
      checking = (async () => {
        try {
          tell({ ...state, status: 'checking', problem: undefined, detail: undefined });
          const updater = await updaterFor(feed);
          await updater.checkForUpdates();
        } catch (error) {
          const said = redactSecrets(String((error as Error)?.message ?? error), [options.secret('ATUALIZACOES_TOKEN') ?? '']).slice(0, 300);
          if ((state.status as string) !== 'ready') tell({ status: 'failed', problem: updateProblemOf(said), detail: said, checkedAt: stamp() });
        } finally {
          checking = null;
        }
      })();
      return checking;
    },
    install() {
      if (state.status !== 'ready' || !current) return;
      note('installing the new version and opening again', { version: state.version ?? '' });
      // Silencioso (sem as telas do instalador) e abre de novo quando termina.
      current.updater.quitAndInstall(true, true);
    },
    onChange(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
  };
}
