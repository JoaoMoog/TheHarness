import type { Connection, ConnectionId } from './model';
import type { Settings, SystemDef } from '../model';

/**
 * Aviso antes de a conexão cair: um lugar que diz, com antecedência, o que
 * vai parar de funcionar. O login da AWS pelo navegador perto das 12 horas,
 * um token que vence (a data que a pessoa disse), a cota do Copilot perto do
 * fim, o agente da pipeline desligado, e o que já caiu. Hoje se descobre
 * quando algo falha, às vezes na hora da Subida.
 */

/** O que o app leu de fora para avisar: só fica na memória, e é lido de tempos em tempos. */
export interface ConnectionWatchReading {
  checkedAt: string;
  /** A cota do Copilot da conta (as requisições premium). */
  copilotQuota?: { remainingPercent: number; resetAt?: string; unlimited: boolean; overageAllowed: boolean };
  /** Os pools de agentes próprios (self-hosted) do Azure DevOps e quantos agentes estão ligados em cada. */
  pools?: AgentPoolState[];
}

export interface AgentPoolState {
  name: string;
  online: number;
  offline: number;
  /** Quantos jobs dos projetos escolhidos esperam na fila do pool. Sem o número, não deu para ler (0.72.0). */
  waiting?: number;
}

/**
 * Os projetos do Azure cujos pools de agentes o app vigia: os do código e das pipelines dos sistemas escolhidos.
 * O projeto que só guarda cards fica fora: ele não roda pipeline de ninguém (0.72.0).
 */
export function poolProjects(snapshot: { systems: readonly Pick<SystemDef, 'code' | 'pipelines'>[]; settings: Pick<Settings, 'cardsProject'> }): string[] {
  const cardsProject = snapshot.settings.cardsProject?.trim();
  const names = snapshot.systems.flatMap((system) => [system.pipelines.azureProject, system.code.azureProject]).filter((name) => name && name !== cardsProject);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

export type WatchLevel = 'down' | 'soon' | 'ok';
export type WatchSource = ConnectionId | 'token' | 'pipeline-agents';

export interface WatchItem {
  /** Único e estável: o mesmo aviso não entra duas vezes na caixa. */
  key: string;
  source: WatchSource;
  level: WatchLevel;
  /** O que é: a conexão, o token ou o pool. */
  subject: string;
  /** O que acontece: os textos ficam na tela, aqui só o tipo e os números. */
  kind: 'attention' | 'aws-session' | 'token-expiry' | 'copilot-quota' | 'pool-offline' | 'pool-partial' | 'pool-ok' | 'pool-idle';
  /** Até quando (o login, o token) ou quando renova (a cota). */
  due?: string;
  /** Quanto resta: a porcentagem da cota, os agentes ligados. */
  amount?: number;
  total?: number;
  /** Quantos pools o aviso junta: vários pools desligados viram um aviso só (0.65.0). */
  pools?: number;
  /** Quantos jobs esperam na fila dos pools (só quando deu para ler). */
  waiting?: number;
  connectionId?: ConnectionId;
  /** O token, pela variável dele (AZURE_DEVOPS_PAT, DATADOG_TOKEN...). */
  variable?: string;
}

/** Os tokens que vencem numa data que só a pessoa sabe, e a conexão de cada um. */
export const EXPIRING_TOKENS: ReadonlyArray<{ variable: string; connectionId?: ConnectionId }> = [
  { variable: 'AZURE_DEVOPS_PAT', connectionId: 'azure' },
  { variable: 'COPILOT_GITHUB_TOKEN', connectionId: 'copilot' },
  { variable: 'AWS_ACCESS_KEY_ID', connectionId: 'bedrock' },
  { variable: 'DATADOG_TOKEN', connectionId: 'datadog' },
  { variable: 'DATADOG_APP_KEY', connectionId: 'datadog' },
  { variable: 'ATUALIZACOES_TOKEN' },
];

/** O login da AWS pelo navegador vale, no máximo, 12 horas (a duração da sessão do console). */
export const AWS_CONSOLE_SESSION_MS = 12 * 3_600_000;
/** Quanto antes do fim o login da AWS começa a avisar. */
export const AWS_WARN_MS = 90 * 60_000;
/** Quantos dias antes um token começa a avisar. */
export const TOKEN_WARN_DAYS = 7;
/** Abaixo disto, a cota do Copilot avisa. */
export const QUOTA_WARN_PERCENT = 20;

const DAY_MS = 86_400_000;
const ORDER: Record<WatchLevel, number> = { down: 0, soon: 1, ok: 2 };

/** O fim de um dia "AAAA-MM-DD" no horário de Brasília (o token vale o dia todo). */
export function endOfDay(day: string): Date {
  return new Date(`${day}T23:59:59-03:00`);
}

export interface WatchInput {
  connections: readonly Connection[];
  variables: ReadonlyArray<{ name: string; set: boolean }>;
  settings: Pick<Settings, 'tokenExpiry'>;
  connectionWatch?: ConnectionWatchReading;
}

/** Tudo o que pode cair, do mais urgente para o que está em dia. */
export function connectionWatch(input: WatchInput, now: Date): WatchItem[] {
  const items: WatchItem[] = [];
  const connected = (id: ConnectionId): Connection | undefined => input.connections.find((connection) => connection.id === id && connection.status === 'connected');

  // O que já caiu: uma conexão que precisa de atenção.
  for (const connection of input.connections) {
    if (connection.status !== 'attention') continue;
    items.push({ key: `attention:${connection.id}:${connection.problem?.kind ?? ''}`, source: connection.id, level: 'down', subject: connection.id, kind: 'attention', connectionId: connection.id });
  }

  // O login da AWS pelo navegador: no máximo 12 horas depois de entrar.
  const aws = connected('bedrock');
  if (aws?.method === 'aws-console' && aws.signedInAt) {
    const ends = new Date(new Date(aws.signedInAt).getTime() + AWS_CONSOLE_SESSION_MS);
    const left = ends.getTime() - now.getTime();
    items.push({
      key: `aws-session:${aws.signedInAt}:${left <= 0 ? 'down' : left <= AWS_WARN_MS ? 'soon' : 'ok'}`,
      source: 'bedrock',
      level: left <= 0 ? 'down' : left <= AWS_WARN_MS ? 'soon' : 'ok',
      subject: 'bedrock',
      kind: 'aws-session',
      due: ends.toISOString(),
      connectionId: 'bedrock',
    });
  }

  // Os tokens com data de vencimento dita pela pessoa.
  for (const { variable, connectionId } of EXPIRING_TOKENS) {
    const day = input.settings.tokenExpiry?.[variable];
    if (!day || !input.variables.some((each) => each.name === variable && each.set)) continue;
    const ends = endOfDay(day);
    const days = Math.ceil((ends.getTime() - now.getTime()) / DAY_MS);
    const level: WatchLevel = ends.getTime() <= now.getTime() ? 'down' : days <= TOKEN_WARN_DAYS ? 'soon' : 'ok';
    items.push({ key: `token:${variable}:${day}:${level}`, source: 'token', level, subject: variable, kind: 'token-expiry', due: ends.toISOString(), amount: Math.max(0, days), variable, ...(connectionId ? { connectionId } : {}) });
  }

  // A cota do Copilot.
  const quota = input.connectionWatch?.copilotQuota;
  if (quota && connected('copilot') && !quota.unlimited) {
    const remaining = Math.max(0, Math.round(quota.remainingPercent));
    const level: WatchLevel = remaining <= 0 && !quota.overageAllowed ? 'down' : remaining <= QUOTA_WARN_PERCENT ? 'soon' : 'ok';
    items.push({
      key: `copilot-quota:${quota.resetAt ?? ''}:${level}`,
      source: 'copilot',
      level,
      subject: 'copilot',
      kind: 'copilot-quota',
      amount: remaining,
      ...(quota.resetAt ? { due: quota.resetAt } : {}),
      connectionId: 'copilot',
    });
  }

  // Os agentes da pipeline (pools próprios dos projetos escolhidos): todos desligados para tudo; alguns desligados deixam a fila lenta.
  // Vários pools todos desligados viram um aviso só: é o mesmo problema, e quatro linhas iguais enchiam o "Agora" (0.65.0).
  // Agente desligado sem nenhuma pipeline esperando não é problema: fica só como informação em Conexões, sem aviso (0.72.0).
  // Sem saber se há fila (a leitura falhou), avisa como antes: melhor um aviso a mais do que uma pipeline parada sem ninguém saber.
  if (connected('azure')) {
    const offline: Array<{ name: string; total: number; waiting?: number }> = [];
    const idle: Array<{ name: string; total: number }> = [];
    for (const pool of input.connectionWatch?.pools ?? []) {
      const total = pool.online + pool.offline;
      if (total === 0) continue;
      const kind = pool.online === 0 ? 'pool-offline' : pool.offline > 0 ? 'pool-partial' : undefined;
      if (!kind) {
        items.push({ key: `pool:${pool.name}:ok`, source: 'pipeline-agents', level: 'ok', subject: pool.name, kind: 'pool-ok', amount: pool.online, total });
        continue;
      }
      const nobodyWaiting = pool.waiting === 0;
      if (kind === 'pool-offline') {
        if (nobodyWaiting) idle.push({ name: pool.name, total });
        else offline.push({ name: pool.name, total, ...(pool.waiting === undefined ? {} : { waiting: pool.waiting }) });
        continue;
      }
      items.push({
        key: `pool:${pool.name}:${kind}:${pool.online}${nobodyWaiting ? ':idle' : ''}`,
        source: 'pipeline-agents',
        level: nobodyWaiting ? 'ok' : 'soon',
        subject: pool.name,
        kind,
        amount: pool.online,
        total,
        ...(pool.waiting === undefined ? {} : { waiting: pool.waiting }),
      });
    }
    const sumOf = (list: ReadonlyArray<{ total: number }>): number => list.reduce((sum, each) => sum + each.total, 0);
    const namesOf = (list: ReadonlyArray<{ name: string }>): string[] => list.map((each) => each.name).sort((a, b) => a.localeCompare(b));
    if (offline.length > 0) {
      const names = namesOf(offline);
      const known = offline.filter((each) => each.waiting !== undefined);
      const waiting = known.length > 0 ? known.reduce((sum, each) => sum + each.waiting!, 0) : undefined;
      items.push({
        key: offline.length === 1 ? `pool:${names[0]}:pool-offline:0` : `pools:${names.join('|')}:pool-offline`,
        source: 'pipeline-agents',
        level: 'down',
        subject: names.join(', '),
        kind: 'pool-offline',
        amount: 0,
        total: sumOf(offline),
        ...(offline.length > 1 ? { pools: names.length } : {}),
        ...(waiting ? { waiting } : {}),
      });
    }
    if (idle.length > 0) {
      const names = namesOf(idle);
      items.push({ key: `pools:${names.join('|')}:pool-idle`, source: 'pipeline-agents', level: 'ok', subject: names.join(', '), kind: 'pool-idle', amount: 0, total: sumOf(idle), pools: names.length });
    }
  }

  return items.sort((a, b) => ORDER[a.level] - ORDER[b.level] || (a.due ?? '').localeCompare(b.due ?? ''));
}

/** Os que pedem atenção (caiu ou vai cair), para o sino e o número na tela. */
export const watchWarnings = (items: readonly WatchItem[]): WatchItem[] => items.filter((item) => item.level !== 'ok');
