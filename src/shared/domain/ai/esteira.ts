import type { Pipeline, RepositoryDef, Settings, SystemDef, Task } from '../model';
import type { AgentModelChoice } from './model';
import type { MascotId, MascotMood } from './mascots';
import { levelModel, modelSpec, readModelSpec, roleModelOf } from './agent-models';
import { parallelLimitOf } from './parallel';

/**
 * A esteira (18/12, pedido do João): a pessoa escolhe várias tarefas de uma
 * vez (histórias, bugs pequenos) e elas andam juntas, cada uma na sua pista,
 * por estações que a tela mostra como ícones, com o mascote do agente da vez
 * parado na estação onde a tarefa está:
 *
 *   Planejar → Codificar → Enviar (seu ok) → Pipeline da dev → Testar na dev → Homologação
 *
 * Cada tarefa parte de produção numa pasta à parte (um worktree do Git, como
 * a correção do agente já faz), então uma não pisa na outra. Planejar e
 * codificar usam o modelo escolhido ao pôr na esteira (de fábrica, o mais
 * forte da conta: a Fusion High no Copilot). O código fica só neste
 * computador até a pessoa aprovar o envio: o ok manda a branch, abre o pull
 * request como rascunho e roda a pipeline que o agente sugeriu (a pessoa pode
 * trocar) até a etapa da dev. Depois o agente confere a dev e, passando, a
 * tarefa espera o "Levar para homologação" de sempre.
 *
 * Aqui ficam as regras puras: as estações, o que cada pista mostra, a
 * pipeline sugerida e a leitura do arquivo. Quem anda a esteira é
 * `application/ai/esteira`.
 */

/** As estações, na ordem. */
export const LANE_STATIONS = ['plan', 'code', 'send', 'pipeline', 'dev-test', 'staging'] as const;
export type LaneStation = (typeof LANE_STATIONS)[number];

/**
 * Como a pista está na estação dela:
 * - `queued`: esperando vaga (o limite de agentes juntos);
 * - `working`: um agente trabalhando;
 * - `waiting`: esperando a pessoa (o ok do envio, levar para homologação);
 * - `failed`: parou com um problema; "Tentar de novo" volta à estação;
 * - `done`: chegou à homologação;
 * - `stopped`: a pessoa tirou da esteira.
 */
export type LaneStatus = 'queued' | 'working' | 'waiting' | 'failed' | 'done' | 'stopped';

/** A pipeline que leva um repositório da tarefa até a dev. */
export interface LanePipeline {
  repositoryId: string;
  pipelineId: string;
  /** O agente escolheu (`true`) ou a pessoa trocou. */
  suggested?: boolean;
  /** A execução que o envio começou. */
  runId?: string;
}

/** O que o agente conferiu na dev, item por item. */
export interface DevCheck {
  text: string;
  /** `null`: não deu para saber. */
  ok: boolean | null;
}

/** A conferência na dev. */
export interface LaneDevTest {
  at: string;
  verdict: 'pass' | 'fail' | 'unsure';
  summary: string;
  checks: DevCheck[];
  /** Os endereços abertos e o que responderam. */
  looked: Array<{ url: string; status: number; ms: number }>;
  by: 'ai' | 'rules';
  credits?: number;
  model?: string;
}

export interface Lane {
  /** As tarefas postas juntas ganham o mesmo lote: o envio delas aparece junto em "Para aprovar". */
  batchId: string;
  startedAt: string;
  station: LaneStation;
  status: LaneStatus;
  /** Quando entrou na estação atual. */
  since: string;
  /** O modelo de planejar e codificar ("fusion#tier=high&effort=high"). Ausente: o de cada agente. */
  model?: string;
  /** A correção desta pista (o `runId` dela), para não confundir com uma de antes. */
  fixRunId?: string;
  /** A leitura desta pista, idem. */
  planRunId?: string;
  pipelines: LanePipeline[];
  /** O pedido "Para aprovar" do envio. */
  requestId?: string;
  devTest?: LaneDevTest;
  /** Por que parou, ou o que espera, em palavras simples. */
  note?: string;
  /** O que voltou da dev para o agente corrigir (vai junto na próxima vez que ele codifica). */
  redo?: string[];
  finishedAt?: string;
}

/* ------------------------------------------------------------- o modelo */

/** O modelo de fábrica da esteira: o do nível "Caprichado" da conta (a Fusion High, quando o Copilot tem). */
export function laneDefaultModel(settings: (Pick<Settings, 'modelCatalogs'> & Partial<Pick<Settings, 'roleModels' | 'agentModels'>>) | undefined): AgentModelChoice | undefined {
  // O modelo para código que a pessoa escolheu nos Ajustes (18/12); de fábrica, a Fusion High.
  return roleModelOf({ agentModels: settings?.agentModels, modelCatalogs: settings?.modelCatalogs, roleModels: settings?.roleModels }, 'code') ?? levelModel(settings?.modelCatalogs?.copilot, 'premium');
}

/** O modelo que a pista usa nos agentes de planejar e codificar, já no formato do pedido à IA. */
export const laneModelOf = (task: Pick<Task, 'lane'>): string | undefined => (task.lane && laneActive(task.lane) ? task.lane.model : undefined);

export const laneModelChoice = (lane: Pick<Lane, 'model'>): AgentModelChoice | undefined => (lane.model ? readModelSpec(lane.model) : undefined);

export const laneModelSpec = (choice: AgentModelChoice | undefined): string | undefined => (choice?.model ? modelSpec(choice) : undefined);

/* ------------------------------------------------------------ a pista */

/** A pista ainda anda (ou espera alguém). */
export const laneActive = (lane: Pick<Lane, 'status'> | undefined): boolean => lane !== undefined && lane.status !== 'done' && lane.status !== 'stopped';

/** A pista ocupa uma vaga de agente: planejando ou codificando. */
export const laneBusy = (lane: Pick<Lane, 'status' | 'station'> | undefined): boolean => lane?.status === 'working' && (lane.station === 'plan' || lane.station === 'code' || lane.station === 'dev-test');

/** Quantas vagas a esteira tem: o mesmo limite de agentes juntos dos Ajustes. */
export const laneSlots = (settings: Pick<Settings, 'parallelAgents'> | undefined): number => parallelLimitOf(settings);

/** As tarefas que podem entrar na esteira: abertas e ainda fora dela. */
export function canJoinLane(task: Pick<Task, 'stage' | 'lane' | 'archivedAt'>): boolean {
  return task.stage !== 'done' && !task.archivedAt && !laneActive(task.lane);
}

export function newLane(input: { batchId: string; now: string; model?: string }): Lane {
  return { batchId: input.batchId, startedAt: input.now, station: 'plan', status: 'queued', since: input.now, pipelines: [], ...(input.model ? { model: input.model } : {}) };
}

/** A pista vai para outra estação (ou só muda de estado na mesma). */
export function moveLane(lane: Lane, station: LaneStation, status: LaneStatus, now: string, note?: string): Lane {
  const { note: _note, ...rest } = lane;
  return { ...rest, station, status, since: station === lane.station && status !== 'queued' ? lane.since : now, ...(note ? { note } : {}), ...(status === 'done' ? { finishedAt: now } : {}) };
}

/** O índice da estação, para desenhar o que já passou. */
export const stationIndex = (station: LaneStation): number => LANE_STATIONS.indexOf(station);

/** Como cada estação aparece numa pista: feita, a da vez (com o humor), ou ainda por vir. */
export type StationLook = 'done' | 'here' | 'next' | 'skipped';

export function stationLooks(lane: Pick<Lane, 'station' | 'status' | 'pipelines'>): Record<LaneStation, StationLook> {
  const at = stationIndex(lane.station);
  return Object.fromEntries(
    LANE_STATIONS.map((station, index) => {
      if (station === 'pipeline' && index < at && lane.pipelines.length === 0) return [station, 'skipped'];
      if (lane.status === 'done') return [station, 'done'];
      return [station, index < at ? 'done' : index === at ? 'here' : 'next'];
    }),
  ) as Record<LaneStation, StationLook>;
}

/** Quem trabalha em cada estação: o mascote que fica parado nela. */
export const STATION_MASCOT: Readonly<Record<LaneStation, MascotId>> = {
  plan: 'prevalidator',
  code: 'fixer',
  send: 'maestro',
  pipeline: 'pipeline-explainer',
  'dev-test': 'tester',
  staging: 'release-reviewer',
};

/** O humor do mascote da estação da vez. */
export function laneMood(lane: Pick<Lane, 'status'>): MascotMood {
  switch (lane.status) {
    case 'queued':
      return 'queued';
    case 'working':
      return 'working';
    case 'waiting':
      return 'waiting';
    case 'failed':
      return 'failed';
    case 'done':
      return 'done';
    case 'stopped':
      return 'idle';
  }
}

/** A pista pede a pessoa agora: o ok do envio, levar para homologação, ou um problema. */
export const laneNeedsMe = (lane: Pick<Lane, 'status'>): boolean => lane.status === 'waiting' || lane.status === 'failed';

/** As pistas da esteira, na ordem da tela: o que pede você primeiro, depois o que anda, por quem entrou antes. */
export function lanesOf(tasks: readonly Task[], options: { keepDoneFor?: number; now?: string } = {}): Task[] {
  const keep = options.keepDoneFor ?? 12 * 60 * 60_000;
  const now = options.now ? new Date(options.now).getTime() : Date.now();
  const rank = (task: Task): number => {
    const lane = task.lane!;
    if (laneNeedsMe(lane)) return 0;
    if (lane.status === 'working') return 1;
    if (lane.status === 'queued') return 2;
    return 3;
  };
  return tasks
    .filter((task) => {
      const lane = task.lane;
      if (!lane || lane.status === 'stopped') return false;
      if (lane.status !== 'done') return true;
      return now - new Date(lane.finishedAt ?? lane.since).getTime() < keep;
    })
    .sort((a, b) => rank(a) - rank(b) || a.lane!.startedAt.localeCompare(b.lane!.startedAt) || a.title.localeCompare(b.title));
}

/** Os números do alto da esteira. */
export function laneCounts(lanes: readonly Pick<Task, 'lane'>[]): { moving: number; needsMe: number; done: number } {
  let moving = 0;
  let needsMe = 0;
  let done = 0;
  for (const { lane } of lanes) {
    if (!lane) continue;
    if (lane.status === 'done') done += 1;
    else if (laneNeedsMe(lane)) needsMe += 1;
    else if (lane.status === 'working' || lane.status === 'queued') moving += 1;
  }
  return { moving, needsMe, done };
}

/* --------------------------------------------------------- a pipeline */

/** A etapa da dev de uma pipeline: a última marcada como dev. */
export function devStageOf(pipeline: Pick<Pipeline, 'stages'>): string | undefined {
  return [...pipeline.stages].reverse().find((stage) => stage.environment === 'dev')?.id;
}

/** As pipelines de um repositório que levam até a dev. */
export function devPipelinesFor(pipelines: readonly Pipeline[], repositoryId: string): Pipeline[] {
  return pipelines.filter((pipeline) => pipeline.repositoryId === repositoryId && pipeline.azureId !== undefined && devStageOf(pipeline) !== undefined);
}

/**
 * A pipeline que o agente sugere para cada repositório que a tarefa mudou: a
 * do sistema da tarefa que tem a etapa da dev; com mais de uma, a que mais
 * rodou para a dev nas execuções guardadas; empatou, a de nome mais curto
 * (a principal costuma ter o nome do repositório). A pessoa troca na pista.
 */
export function suggestPipelines(
  input: { pipelines: readonly Pipeline[]; runs: ReadonlyArray<{ pipelineId: string; upToStageId: string }>; system?: Pick<SystemDef, 'pipelineIds'> },
  repositoryIds: readonly string[],
): LanePipeline[] {
  const ofSystem = (pipeline: Pipeline): boolean => !input.system || input.system.pipelineIds.length === 0 || input.system.pipelineIds.includes(pipeline.id);
  const used = (pipeline: Pipeline): number => {
    const stage = devStageOf(pipeline);
    return input.runs.filter((run) => run.pipelineId === pipeline.id && run.upToStageId === stage).length;
  };
  return repositoryIds.flatMap((repositoryId) => {
    const options = devPipelinesFor(input.pipelines, repositoryId);
    const mine = options.filter(ofSystem);
    const pool = mine.length > 0 ? mine : options;
    const best = [...pool].sort((a, b) => used(b) - used(a) || a.name.length - b.name.length || a.name.localeCompare(b.name))[0];
    return best ? [{ repositoryId, pipelineId: best.id, suggested: true }] : [];
  });
}

/** Troca a pipeline de um repositório da pista (a pessoa escolheu outra). */
export function withLanePipeline(lane: Lane, repositoryId: string, pipelineId: string | null): Lane {
  const others = lane.pipelines.filter((each) => each.repositoryId !== repositoryId);
  return { ...lane, pipelines: pipelineId ? [...others, { repositoryId, pipelineId }] : others };
}

/** Os repositórios que a correção desta pista mudou (ou vai mudar). */
export function laneRepositories(task: Pick<Task, 'fix' | 'repositories'>, repositories: readonly Pick<RepositoryDef, 'id' | 'name'>[]): string[] {
  const held = task.fix?.held?.map((each) => each.repositoryId) ?? [];
  if (held.length > 0) return held;
  const named = new Set(task.fix?.branches.map((branch) => branch.repository) ?? []);
  const byName = repositories.filter((repository) => named.has(repository.name)).map((repository) => repository.id);
  return byName.length > 0 ? byName : task.repositories.map((entry) => entry.repositoryId);
}

/** As execuções da pista: todas terminaram bem, alguma falhou, ou ainda andam. */
export function pipelinesState(lane: Pick<Lane, 'pipelines'>, runs: ReadonlyArray<{ id: string; status: 'running' | 'succeeded' | 'failed' }>): 'none' | 'running' | 'succeeded' | 'failed' {
  const started = lane.pipelines.filter((each) => each.runId);
  if (started.length === 0) return 'none';
  const states = started.map((each) => runs.find((run) => run.id === each.runId)?.status ?? 'running');
  if (states.includes('failed')) return 'failed';
  if (states.every((state) => state === 'succeeded')) return 'succeeded';
  return 'running';
}

/* ------------------------------------------------------- a conferência na dev */

/** Os endereços da dev escritos na variável (um ou vários, separados por vírgula, espaço ou linha). */
export function devAddresses(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,;]+/)
    .map((each) => each.trim())
    .filter((each) => /^https?:\/\/[^\s]+$/i.test(each))
    .slice(0, 5);
}

/** O endereço da dev de um sistema, como a pessoa escreveu na pista. */
export const devUrlOf = (settings: Pick<Settings, 'devUrls'> | undefined, systemId: string): string | undefined => settings?.devUrls?.[systemId];

/** Lê os endereços da dev do arquivo: só texto que começa com http. */
export function readDevUrls(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out = Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, url]) => (typeof url === 'string' && devAddresses(url).length > 0 ? [[key.slice(0, 200), url.trim().slice(0, 1000)]] : [])),
  );
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Sem a IA: os endereços abriram (2xx ou 3xx)? Isso só diz que a dev está no ar, não que a mudança funciona. */
export function devCheckByRules(looked: ReadonlyArray<{ url: string; status: number }>, says: { up: (url: string) => string; down: (url: string, status: number) => string; summaryUp: string; summaryDown: string }): Pick<LaneDevTest, 'verdict' | 'summary' | 'checks'> {
  const checks = looked.map((each) => ({ text: each.status > 0 && each.status < 400 ? says.up(each.url) : says.down(each.url, each.status), ok: each.status > 0 && each.status < 400 }));
  const allUp = checks.length > 0 && checks.every((check) => check.ok);
  return { verdict: allUp ? 'unsure' : 'fail', summary: allUp ? says.summaryUp : says.summaryDown, checks };
}

/** A resposta da IA da conferência na dev, conferida: só veredito conhecido, até 8 itens curtos. */
export function readDevCheckAnswer(raw: unknown): Pick<LaneDevTest, 'verdict' | 'summary' | 'checks'> | null {
  const answer = typeof raw === 'string' ? safeJson(raw) : raw;
  if (!answer || typeof answer !== 'object') return null;
  const value = answer as Record<string, unknown>;
  const verdict = value['verdict'] === 'pass' || value['verdict'] === 'fail' || value['verdict'] === 'unsure' ? value['verdict'] : null;
  const summary = typeof value['summary'] === 'string' ? value['summary'].replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (!verdict || !summary) return null;
  const checks = (Array.isArray(value['checks']) ? value['checks'] : [])
    .flatMap((entry): DevCheck[] => {
      if (!entry || typeof entry !== 'object') return [];
      const text = (entry as Record<string, unknown>)['text'];
      const ok = (entry as Record<string, unknown>)['ok'];
      if (typeof text !== 'string' || !text.trim()) return [];
      return [{ text: text.replace(/\s+/g, ' ').trim().slice(0, 200), ok: ok === true ? true : ok === false ? false : null }];
    })
    .slice(0, 8);
  return { verdict, summary, checks };
}

function safeJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** O que voltou da dev para o agente consertar: os itens que não passaram. */
export function redoFrom(devTest: Pick<LaneDevTest, 'checks' | 'summary'>): string[] {
  const failed = devTest.checks.filter((check) => check.ok === false).map((check) => check.text);
  return (failed.length > 0 ? failed : [devTest.summary]).slice(0, 6);
}

/* ------------------------------------------------------------ o arquivo */

const STATUSES: readonly LaneStatus[] = ['queued', 'working', 'waiting', 'failed', 'done', 'stopped'];

const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);

/**
 * A pista como ficou gravada. Um agente que trabalhava quando o app fechou
 * parou junto: a pista volta como "parou", para "Tentar de novo".
 */
export function readLane(value: unknown, interrupted: string): Lane | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const station = LANE_STATIONS.find((each) => each === raw['station']);
  const status = STATUSES.find((each) => each === raw['status']);
  const batchId = text(raw['batchId'], 80);
  const startedAt = text(raw['startedAt'], 40);
  if (!station || !status || !batchId || !startedAt) return undefined;
  const pipelines = (Array.isArray(raw['pipelines']) ? raw['pipelines'] : []).flatMap((entry): LanePipeline[] => {
    if (!entry || typeof entry !== 'object') return [];
    const each = entry as Record<string, unknown>;
    const repositoryId = text(each['repositoryId'], 200);
    const pipelineId = text(each['pipelineId'], 200);
    if (!repositoryId || !pipelineId) return [];
    const runId = text(each['runId'], 200);
    return [{ repositoryId, pipelineId, ...(each['suggested'] === true ? { suggested: true } : {}), ...(runId ? { runId } : {}) }];
  });
  const devTest = readDevTest(raw['devTest']);
  const redo = (Array.isArray(raw['redo']) ? raw['redo'] : []).flatMap((line) => (typeof line === 'string' && line.trim() ? [line.trim().slice(0, 200)] : [])).slice(0, 6);
  // Planejar, codificar e conferir a dev rodam aqui: com o app fechado, pararam.
  const stuck = status === 'working' && (station === 'plan' || station === 'code' || station === 'dev-test');
  const lane: Lane = {
    batchId,
    startedAt,
    station,
    status: stuck ? 'failed' : status,
    since: text(raw['since'], 40) ?? startedAt,
    pipelines,
    ...(text(raw['model'], 200) ? { model: text(raw['model'], 200) } : {}),
    ...(text(raw['fixRunId'], 80) ? { fixRunId: text(raw['fixRunId'], 80) } : {}),
    ...(text(raw['planRunId'], 80) ? { planRunId: text(raw['planRunId'], 80) } : {}),
    ...(text(raw['requestId'], 80) ? { requestId: text(raw['requestId'], 80) } : {}),
    ...(devTest ? { devTest } : {}),
    ...(redo.length > 0 ? { redo } : {}),
    ...(text(raw['finishedAt'], 40) ? { finishedAt: text(raw['finishedAt'], 40) } : {}),
  };
  const note = stuck ? interrupted : text(raw['note'], 400);
  return note ? { ...lane, note } : lane;
}

function readDevTest(value: unknown): LaneDevTest | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const read = readDevCheckAnswer(raw);
  const at = text(raw['at'], 40);
  if (!read || !at) return undefined;
  const looked = (Array.isArray(raw['looked']) ? raw['looked'] : []).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const each = entry as Record<string, unknown>;
    const url = text(each['url'], 400);
    return url && typeof each['status'] === 'number' ? [{ url, status: each['status'], ms: typeof each['ms'] === 'number' ? each['ms'] : 0 }] : [];
  });
  return {
    ...read,
    at,
    looked: looked.slice(0, 5),
    by: raw['by'] === 'ai' ? 'ai' : 'rules',
    ...(typeof raw['credits'] === 'number' ? { credits: raw['credits'] } : {}),
    ...(text(raw['model'], 200) ? { model: text(raw['model'], 200) } : {}),
  };
}
