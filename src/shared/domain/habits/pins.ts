import type { Snapshot } from '../snapshot';
import type { TaskStage } from '../model';
import type { ChatCardRef } from '../chat/model';
import { isIncidentActive } from '../delivery/incident';
import { liveSince } from '../delivery/health';
import { t } from '../../presentation/textos';

/**
 * Fixar uma resposta da conversa na Sala (0.50.0): uma pergunta útil ("PRs do
 * Portal esperando revisão há mais de 2 dias") vira um bloco que se atualiza
 * sozinho. A pergunta é entendida uma vez, por regra ou, quando a regra não
 * entende, pelo Copilot, e vira um filtro guardado (`PinQuery`); depois o
 * bloco é refeito por regra, sem custo. No máximo três blocos; um que fica 14
 * dias sem uso sai sozinho, como a limpeza sugerida.
 */

export type PinSource = 'reviews' | 'tasks' | 'runs' | 'incidents' | 'releases';

export const PIN_SOURCES: readonly PinSource[] = ['reviews', 'tasks', 'runs', 'incidents', 'releases'];

/** O filtro guardado: o que o bloco mostra, sempre pela regra. */
export interface PinQuery {
  source: PinSource;
  /** O sistema (o id), quando a pergunta fala de um. */
  systemId?: string;
  /** Esperando (ou parado) há mais de tantos dias. */
  olderThanDays?: number;
  /** Aconteceu nos últimos tantos dias (pipelines, Subidas, erros). */
  withinDays?: number;
  /** Tarefas: só nestas etapas. */
  stages?: TaskStage[];
  /** Pipelines: só as que falharam. */
  failedOnly?: boolean;
  /** Palavra no título. */
  text?: string;
}

export interface Pin {
  id: string;
  /** A pergunta como a pessoa fez. */
  question: string;
  /** O nome do bloco. */
  title: string;
  query: PinQuery;
  /** Quem entendeu a pergunta. */
  by: 'rules' | 'ai';
  createdAt: string;
  /** A última vez que a pessoa usou o bloco (abriu um item ou "Ver tudo"). */
  usedAt: string;
}

export const PINS_MAX = 3;
/** Dias sem uso até o bloco sair sozinho. */
export const PIN_IDLE_DAYS = 14;
/** Quantos itens o bloco mostra; o resto fica em "Ver tudo". */
export const PIN_SHOWN = 5;

const DAY = 86_400_000;

/** Sem acento e em minúsculas, para comparar palavras. */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** O sistema de que a pergunta fala, pelo nome dele ou de um repositório dele. */
function systemIn(words: string, snapshot: Pick<Snapshot, 'systems' | 'repositories'>): string | undefined {
  for (const system of snapshot.systems) {
    // O nome inteiro, a primeira palavra dele ("Portal") ou o nome de um repositório.
    const first = system.name.trim().split(/\s+/)[0] ?? '';
    const names = [system.name, ...(first.length >= 4 ? [first] : []), ...system.repositoryIds.flatMap((id) => snapshot.repositories.find((repository) => repository.id === id)?.name ?? [])];
    if (names.some((name) => name.trim().length >= 3 && new RegExp(`\\b${plain(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(words))) return system.id;
  }
  return undefined;
}

function sourceIn(words: string): PinSource | undefined {
  if (/\b(prs?|pull ?requests?|revis(ao|ar|oes))\b/.test(words)) return 'reviews';
  if (/\b(pipelines?|builds?|execuc(ao|oes)|esteiras?)\b/.test(words)) return 'runs';
  if (/\b(erros?|incidentes?|alarmes?|monitor(es)?)\b/.test(words)) return 'incidents';
  if (/\b(subidas?|releases?|deploys?)\b/.test(words)) return 'releases';
  if (/\b(tarefas?|cards?|bugs?|historias?|itens)\b/.test(words)) return 'tasks';
  return undefined;
}

/**
 * Entende a pergunta pela regra: de que fala, de qual sistema, há quantos
 * dias. `null` quando não dá para saber de que fala: aí o Copilot tenta.
 */
export function pinByRules(question: string, snapshot: Pick<Snapshot, 'systems' | 'repositories'>): PinQuery | null {
  const words = plain(question);
  const source = sourceIn(words);
  if (!source) return null;
  const query: PinQuery = { source };
  const systemId = systemIn(words, snapshot);
  if (systemId) query.systemId = systemId;
  const days = /(?:mais de|ha|acima de|>)\s*(\d{1,3})\s*dias?/.exec(words) ?? /(\d{1,3})\s*dias?/.exec(words);
  const within = /\b(hoje|ontem|semana|mes)\b/.exec(words)?.[1];
  if (days && /(mais de|ha |acima|parad|esperando|aberto|sem )/.test(words)) query.olderThanDays = Number(days[1]);
  else if (days) query.withinDays = Number(days[1]);
  else if (within) query.withinDays = within === 'hoje' ? 1 : within === 'ontem' ? 2 : within === 'semana' ? 7 : 30;
  if (source === 'runs' && /\b(falh|quebr|vermelh|erro)/.test(words)) query.failedOnly = true;
  if (source === 'tasks') {
    const stages: TaskStage[] = [];
    if (/homolog/.test(words)) stages.push('homologation');
    if (/\b(fazendo|andamento|comecad)/.test(words)) stages.push('doing');
    if (/\b(a fazer|fila|backlog)\b/.test(words)) stages.push('todo');
    if (/\bpront[ao]s?\b/.test(words)) stages.push('ready');
    if (stages.length > 0) query.stages = stages;
    if (!query.olderThanDays && /\b(parad|travad|esquecid)/.test(words)) query.olderThanDays = 3;
  }
  return query;
}

/** Lê o filtro que veio do Copilot (ou do arquivo): só o que a regra entende passa. */
export function readPinQuery(value: unknown, snapshot: Pick<Snapshot, 'systems'>): PinQuery | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const source = PIN_SOURCES.find((each) => each === raw['source']);
  if (!source) return null;
  const query: PinQuery = { source };
  const system = typeof raw['systemId'] === 'string' ? raw['systemId'] : typeof raw['system'] === 'string' ? raw['system'] : undefined;
  const found = system ? snapshot.systems.find((each) => each.id === system || plain(each.name) === plain(system)) : undefined;
  if (found) query.systemId = found.id;
  // Lido do arquivo, sem a lista de sistemas à mão: o id fica como estava.
  else if (snapshot.systems.length === 0 && typeof raw['systemId'] === 'string') query.systemId = raw['systemId'].slice(0, 200);
  const count = (key: string): number | undefined => {
    const n = raw[key];
    return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 365 ? n : undefined;
  };
  const older = count('olderThanDays');
  const within = count('withinDays');
  if (older) query.olderThanDays = older;
  if (within) query.withinDays = within;
  if (Array.isArray(raw['stages'])) {
    const stages = (raw['stages'] as unknown[]).filter((stage): stage is TaskStage => ['todo', 'doing', 'homologation', 'ready', 'done'].includes(String(stage)));
    if (stages.length > 0) query.stages = stages;
  }
  if (raw['failedOnly'] === true) query.failedOnly = true;
  if (typeof raw['text'] === 'string' && raw['text'].trim()) query.text = raw['text'].trim().slice(0, 60);
  return query;
}

/** O nome do bloco: a pergunta, limpa ("quais PRs..." vira "PRs..."). */
export function pinTitle(question: string): string {
  const clean = question
    .trim()
    .replace(/[?!.]+$/, '')
    .replace(/^(me (mostra|diz|diga)|mostre|liste|quais (sao )?(os |as )?|quais|que|o que|quantos|quantas)\s+/i, '')
    .trim();
  const title = clean.charAt(0).toUpperCase() + clean.slice(1);
  return title.length > 60 ? `${title.slice(0, 59)}…` : title || question.slice(0, 60);
}

/** Um item do bloco. */
export interface PinItem {
  id: string;
  label: string;
  /** Uma informação curta: há quanto tempo, de quem, onde. */
  detail: string;
  at: string;
  ref?: ChatCardRef;
  url?: string;
}

const older = (at: string, now: Date, days: number | undefined): boolean => !days || now.getTime() - Date.parse(at) >= days * DAY;
const within = (at: string, now: Date, days: number | undefined): boolean => !days || now.getTime() - Date.parse(at) <= days * DAY;
const hasText = (title: string, text: string | undefined): boolean => !text || plain(title).includes(plain(text));
const daysAgo = (at: string, now: Date): number => Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / DAY));

/** O que o bloco mostra agora, pela regra: os mais antigos (ou mais novos, conforme o caso) primeiro. */
export function evaluatePin(snapshot: Snapshot, query: PinQuery, now: Date): PinItem[] {
  const p = t.habits.pins;
  const system = query.systemId ? snapshot.systems.find((each) => each.id === query.systemId) : undefined;
  const repoNames = new Set(system ? system.repositoryIds.flatMap((id) => snapshot.repositories.find((repository) => repository.id === id)?.name ?? []) : []);
  const inSystem = (systemId: string | undefined): boolean => !system || systemId === system.id;
  switch (query.source) {
    case 'reviews':
      return (snapshot.reviewRequests ?? [])
        .filter((review) => (!system || repoNames.has(review.repository)) && older(review.createdAt, now, query.olderThanDays) && hasText(review.title, query.text))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((review) => ({ id: review.id, label: `PR ${review.pullRequestId} · ${review.title}`, detail: p.waiting(daysAgo(review.createdAt, now), review.author), at: review.createdAt, url: review.url }));
    case 'tasks':
      return snapshot.tasks
        .filter((task) => task.stage !== 'done' && inSystem(task.systemId) && (!query.stages || query.stages.includes(task.stage)) && older(task.lastActivityAt, now, query.olderThanDays) && hasText(task.title, query.text))
        .sort((a, b) => a.lastActivityAt.localeCompare(b.lastActivityAt))
        .map((task) => ({
          id: task.id,
          label: `${task.cardId === undefined ? '' : `#${task.cardId} `}${task.title}`,
          detail: p.stopped(daysAgo(task.lastActivityAt, now), t.stage[task.stage]),
          at: task.lastActivityAt,
          ref: { kind: 'task', taskId: task.id },
        }));
    case 'runs': {
      const pipelines = new Map(snapshot.pipelines.map((pipeline) => [pipeline.id, pipeline] as const));
      return snapshot.runs
        .filter((run) => {
          const pipeline = pipelines.get(run.pipelineId);
          if (system && pipeline && !repoNames.has(snapshot.repositories.find((repository) => repository.id === pipeline.repositoryId)?.name ?? '')) return false;
          return (!query.failedOnly || run.status === 'failed') && within(run.startedAt, now, query.withinDays ?? 7) && hasText(pipeline?.name ?? '', query.text);
        })
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .map((run) => ({
          id: run.id,
          label: `${pipelines.get(run.pipelineId)?.name ?? run.pipelineId}${run.azureRunId ? ` #${run.azureRunId}` : ''}`,
          detail: p.run(run.status, run.branch),
          at: run.startedAt,
          ref: { kind: 'pipeline', pipelineId: run.pipelineId, runId: run.id },
        }));
    }
    case 'incidents':
      return (snapshot.incidents ?? [])
        .filter((incident) => isIncidentActive(incident) && inSystem(incident.systemId) && within(incident.detectedAt, now, query.withinDays) && hasText(incident.alarm, query.text))
        .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt))
        .map((incident) => ({ id: incident.id, label: incident.alarm, detail: p.incident(daysAgo(incident.detectedAt, now)), at: incident.detectedAt, ref: { kind: 'incident', incidentId: incident.id } }));
    case 'releases':
      return (snapshot.releases ?? [])
        .filter((release) => release.status !== 'canceled')
        .filter((release) => !system || release.taskIds.some((id) => snapshot.tasks.find((task) => task.id === id)?.systemId === system.id))
        .filter((release) => {
          const at = release.status === 'live' ? liveSince(release) : (release.scheduledFor ?? release.createdAt);
          return release.status !== 'live' || within(at, now, query.withinDays ?? 7);
        })
        .sort((a, b) => (b.scheduledFor ?? liveSince(b)).localeCompare(a.scheduledFor ?? liveSince(a)))
        .map((release) => ({ id: release.id, label: release.name, detail: p.release(t.release.status[release.status], release.taskIds.length), at: release.scheduledFor ?? liveSince(release), ref: { kind: 'release', releaseId: release.id } }));
  }
}

/** Os blocos que continuam: sem os que ficaram 14 dias sem uso. */
export function livePins(pins: readonly Pin[] | undefined, now: Date): Pin[] {
  return (pins ?? []).filter((pin) => now.getTime() - Date.parse(pin.usedAt) < PIN_IDLE_DAYS * DAY).slice(0, PINS_MAX);
}

/** Lê os blocos fixados guardados. */
export function readPins(value: unknown, snapshot: Pick<Snapshot, 'systems'>): Pin[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): Pin[] => {
      const raw = entry as Record<string, unknown> | null;
      if (!raw || typeof raw['id'] !== 'string' || typeof raw['question'] !== 'string' || typeof raw['createdAt'] !== 'string') return [];
      const query = readPinQuery(raw['query'], snapshot);
      if (!query) return [];
      const title = typeof raw['title'] === 'string' && raw['title'].trim() ? raw['title'].trim().slice(0, 60) : pinTitle(raw['question']);
      return [{ id: raw['id'], question: raw['question'].slice(0, 300), title, query, by: raw['by'] === 'ai' ? 'ai' : 'rules', createdAt: raw['createdAt'], usedAt: typeof raw['usedAt'] === 'string' ? raw['usedAt'] : raw['createdAt'] }];
    })
    .slice(0, PINS_MAX);
}
