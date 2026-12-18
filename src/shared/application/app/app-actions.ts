import type { MaestroApi, Snapshot } from '../../contracts/api';
import { addAlerts, markAlertsRead } from '../../domain/control/alerts';
import type { AlertDraft } from '../../domain/control/alerts';
import { changeTask } from '../../domain/connections/connected-state';
import * as connected from '../../domain/connections/connected-state';
import { variableValue } from '../../domain/connections/variables';
import { connectionWatch, poolProjects, watchWarnings } from '../../domain/connections/watch';
import type { WatchItem } from '../../domain/connections/watch';
import { UPDATE_EVERY_MS, hasUpdateFeed, updateFeedOf } from '../../domain/app/update';
import type { AppUpdateState } from '../../domain/app/update';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { watchText } from '../../presentation/format/watch';
import type { Services } from '../ports';
import { applySettingsBundle, exportSettings, readSettingsBundle, transferFileName } from './settings-transfer';

/**
 * O próprio app, do lado do motor: o "É falso alarme" da procura de segredos,
 * levar os ajustes para outro computador, os avisos antes de uma conexão cair
 * e a atualização automática.
 */

export interface AppHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** A versão deste app, para o arquivo de ajustes. */
  appVersion: string;
}

export type AppActions = Pick<
  MaestroApi,
  | 'allowSecretFindings'
  | 'dismissSecretScan'
  | 'exportSettings'
  | 'previewSettingsImport'
  | 'importSettings'
  | 'checkForUpdates'
  | 'installUpdate'
  | 'refreshConnectionWatch'
  | 'setTokenExpiry'
> & {
  /** Chamado de tempos em tempos: os avisos de conexão e a procura de versão nova, quando dá a hora. */
  tick(): Promise<void>;
  /** Lê os avisos de conexão e os guarda já como lidos: o exemplo abre com eles na caixa sem mudar o número do sino. */
  seedConnectionWatch(): Promise<void>;
  dispose(): void;
};

/** De quanto em quanto tempo lê de fora (a cota, os agentes da pipeline). */
const WATCH_READ_EVERY_MS = 30 * 60_000;

export function appActions(host: AppHost): AppActions {
  const { read, write, services } = host;
  let watchReadAt = 0;
  let updateCheckedAt = 0;
  let reading: Promise<void> | null = null;

  const setUpdate = (state: AppUpdateState): void => {
    const before = read().appUpdate;
    if (before && JSON.stringify(before) === JSON.stringify(state)) return;
    write({ ...read(), appUpdate: state });
  };
  const stopListening = services.updater?.onChange(setUpdate);
  // A tela já sabe, desde o começo, se aqui a atualização roda.
  if (services.updater) setUpdate(services.updater.state());

  /** Os avisos de conexão que pedem atenção vão para a caixa (o sino), uma vez cada. */
  function recordWarnings(items: readonly WatchItem[], seen = false): void {
    const snapshot = read();
    const drafts: AlertDraft[] = watchWarnings(items).map((item) => {
      const said = watchText(item, new Date(host.context().now));
      return { key: `watch:${item.key}`, group: 'connections', title: said.title, body: said.body, tone: item.level === 'down' ? 'danger' : 'warn', target: { kind: 'screen', screen: 'connections' } };
    });
    if (drafts.length === 0 || snapshot.alerts === undefined) return;
    const added = addAlerts(snapshot, drafts, host.context());
    const keys = new Set(drafts.map((draft) => draft.key));
    const next = seen ? markAlertsRead(added, (added.alerts ?? []).filter((alert) => keys.has(alert.key)).map((alert) => alert.id), host.context().now) : added;
    if (next !== snapshot) write(next);
  }

  async function readWatch(): Promise<void> {
    const snapshot = read();
    const isOn = (id: string): boolean => snapshot.connections.some((connection) => connection.id === id && connection.status === 'connected');
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    // Só os pools dos projetos escolhidos: os outros pools da organização são de outros times.
    const projects = poolProjects(snapshot);
    const [quota, pools] = await Promise.all([
      isOn('copilot') && services.ai?.quota ? services.ai.quota().catch(() => undefined) : Promise.resolve(undefined),
      isOn('azure') && org && services.azure?.agentPools ? (projects.length > 0 ? services.azure.agentPools(org, projects).catch(() => undefined) : Promise.resolve([])) : Promise.resolve(undefined),
    ]);
    const before = read().connectionWatch;
    write({
      ...read(),
      connectionWatch: {
        checkedAt: host.context().now,
        // Uma leitura que falhou mantém a anterior: melhor um número de meia hora atrás do que nada.
        ...(quota ? { copilotQuota: quota } : quota === null ? {} : before?.copilotQuota ? { copilotQuota: before.copilotQuota } : {}),
        ...(pools ? { pools } : before?.pools ? { pools: before.pools } : {}),
      },
    });
  }

  async function checkForUpdates(auto = false): Promise<void> {
    const updater = services.updater;
    if (!updater) return;
    updateCheckedAt = Date.now();
    const snapshot = read();
    if (auto && snapshot.settings.autoUpdate === false) return;
    const given = variableValue(snapshot.variables, 'ATUALIZACOES');
    // Sem origem: a procura sozinha fica quieta; o "Procurar agora" diz o que falta.
    if (!hasUpdateFeed(given)) {
      if (!auto) setUpdate({ status: 'failed', problem: 'no-feed', checkedAt: host.context().now });
      return;
    }
    const feed = updateFeedOf(given);
    if (!feed) {
      setUpdate({ status: 'failed', problem: 'feed', checkedAt: host.context().now });
      return;
    }
    // O token de um repositório privado (ATUALIZACOES_TOKEN) o próprio atualizador lê do cofre: o motor nunca vê segredos.
    await updater.check({ feed, auto: snapshot.settings.autoUpdate !== false });
  }

  return {
    async allowSecretFindings(taskId) {
      const now = host.context().now;
      write(
        changeTask(read(), taskId, (task) => {
          const scan = task.secretScan;
          if (!scan || scan.findings.length === 0) return task;
          const allowed = [...new Set([...(scan.allowed ?? []), ...scan.findings.map((finding) => finding.fingerprint)])];
          return {
            ...task,
            secretScan: { ...scan, findings: [], blocked: false, allowed },
            history: [{ at: now, text: t.app.secrets.history.allowed(scan.findings.length) }, ...task.history],
          };
        }),
      );
    },

    async dismissSecretScan(taskId) {
      write(
        changeTask(read(), taskId, (task) => {
          if (!task.secretScan) return task;
          if (task.secretScan.allowed?.length) return { ...task, secretScan: { ...task.secretScan, findings: [], blocked: false } };
          const { secretScan: _gone, ...rest } = task;
          return rest;
        }),
      );
    },

    async exportSettings(local, parts) {
      const now = host.context().now;
      const { text, removed } = exportSettings(read(), local, { appVersion: host.appVersion, now }, parts);
      return { text, removed, fileName: transferFileName(now) };
    },

    async previewSettingsImport(text) {
      const found = readSettingsBundle(text);
      if (!found.ok) return found;
      const { room, theme } = found.bundle.parts;
      return {
        ok: true,
        appVersion: found.bundle.appVersion,
        exportedAt: found.bundle.exportedAt,
        parts: found.parts,
        ...(room !== undefined ? { room } : {}),
        ...(typeof theme === 'string' ? { theme } : {}),
      };
    },

    async importSettings(text, parts) {
      const found = readSettingsBundle(text);
      if (!found.ok) throw new Error(found.problem);
      const { snapshot, variables, result } = applySettingsBundle(read(), found.bundle, parts);
      write(Object.keys(variables).length > 0 ? connected.setVariables(snapshot, variables, 'you') : snapshot);
      return result;
    },

    checkForUpdates: () => checkForUpdates(false),

    async installUpdate() {
      if (read().appUpdate?.status === 'ready') services.updater?.install();
    },

    async refreshConnectionWatch() {
      watchReadAt = Date.now();
      await readWatch();
      recordWarnings(connectionWatch(read(), new Date(host.context().now)));
    },

    async seedConnectionWatch() {
      watchReadAt = Date.now();
      await readWatch();
      recordWarnings(connectionWatch(read(), new Date(host.context().now)), true);
    },

    async setTokenExpiry(variable, day) {
      const snapshot = read();
      const current = { ...(snapshot.settings.tokenExpiry ?? {}) };
      if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) current[variable] = day;
      else delete current[variable];
      const { tokenExpiry: _old, ...rest } = snapshot.settings;
      write({ ...snapshot, settings: Object.keys(current).length > 0 ? { ...rest, tokenExpiry: current } : rest });
      recordWarnings(connectionWatch(read(), new Date(host.context().now)));
    },

    async tick() {
      if (Date.now() - watchReadAt > WATCH_READ_EVERY_MS && !reading) {
        watchReadAt = Date.now();
        reading = readWatch()
          .catch(() => undefined)
          .finally(() => {
            reading = null;
          });
        await reading;
      }
      recordWarnings(connectionWatch(read(), new Date(host.context().now)));
      if (services.updater && Date.now() - updateCheckedAt > UPDATE_EVERY_MS) await checkForUpdates(true).catch(() => undefined);
    },

    dispose() {
      stopListening?.();
    },
  };
}
