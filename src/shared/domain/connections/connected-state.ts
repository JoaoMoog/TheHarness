import type { Snapshot } from '../snapshot';
import { withAutomaticCredits } from '../tasks/usage';
import type {
  Connection,
  ConnectionId,
  Finding,
  Prevalidation,
  PrevalidationProblem,
  RepositoryDef,
  SystemDef,
  Task,
  FlowRun,
} from '../model';
import type { PrevalidationAnswer } from '../ai/prevalidation';
import type { AzureDiscovery, FoundRepository } from './discovery';
import { sameRepository } from './azure-urls';
import { boardFor, cardsProjectOf } from './cards-project';
import { slugify } from '../tasks/naming';
import { variablesOf } from './variables';
import type { KeptValue } from './variables';
import { t } from '../../presentation/textos';
import type { ChangeContext, Changed } from '../tasks/transitions';

/**
 * As mudanças que vêm com as conexões: o que o "Conectar" achou, os valores de
 * Ajustes › Administração, os sistemas, o que a IA disse sobre uma tarefa e o
 * que a pessoa ensinou a ela. Funções simples que levam de um retrato do app ao
 * próximo, compartilhadas pelo exemplo e pelo app de verdade, como `transitions`.
 */

/* ---------------------------------------------------------------- conexões */

/** Muda uma conexão. Deixar `step` ou `problem` fora do patch apaga esses campos. */
export function patchConnection(
  snapshot: Snapshot,
  id: ConnectionId,
  patch: Partial<Omit<Connection, 'id'>> & Pick<Connection, 'status'>,
): Snapshot {
  return {
    ...snapshot,
    connections: snapshot.connections.map((connection) =>
      connection.id === id ? { ...connection, step: undefined, problem: undefined, ...patch } : connection,
    ),
  };
}

/** Só o que o app sabe da leitura dos e-mails (no registro do calendário, o do login do Microsoft 365): o resto fica como está. */
export function patchMail(snapshot: Snapshot, patch: Pick<Connection, 'mailReadAt' | 'mailBlocked'>): Snapshot {
  return {
    ...snapshot,
    connections: snapshot.connections.map((connection) => (connection.id === 'calendar' ? { ...connection, ...patch } : connection)),
  };
}

export const connectionOf = (snapshot: Snapshot, id: ConnectionId): Connection | undefined =>
  snapshot.connections.find((connection) => connection.id === id);

/* --------------------------------------------------------------- variáveis */

/** O que foi dado para as variáveis que não são segredo, e os segredos que estão definidos. */
function keptOf(snapshot: Snapshot): { kept: Record<string, KeptValue>; secrets: Set<string> } {
  const kept: Record<string, KeptValue> = {};
  const secrets = new Set<string>();
  for (const variable of snapshot.variables) {
    if (variable.value === undefined) {
      if (variable.set) secrets.add(variable.name);
    } else if (variable.source !== 'default') {
      kept[variable.name] = { value: variable.value, source: variable.source };
    }
  }
  return { kept, secrets };
}

/**
 * Guarda valores que não são segredo; `null` volta ao padrão. O que o "Conectar"
 * acha nunca sobrescreve o que a pessoa digitou.
 */
export function setVariables(snapshot: Snapshot, values: Readonly<Record<string, string | null>>, source: 'you' | 'connect'): Snapshot {
  const { kept, secrets } = keptOf(snapshot);
  for (const [name, value] of Object.entries(values)) {
    if (source === 'connect' && kept[name]?.source === 'you') continue;
    if (value === null) delete kept[name];
    else kept[name] = { value, source };
  }
  return { ...snapshot, variables: variablesOf(kept, secrets) };
}

/** Diz se um segredo está guardado. O valor dele nunca vem para cá. */
export function setSecretPresence(snapshot: Snapshot, name: string, set: boolean): Snapshot {
  const { kept, secrets } = keptOf(snapshot);
  if (set) secrets.add(name);
  else secrets.delete(name);
  return { ...snapshot, variables: variablesOf(kept, secrets) };
}

/* ---------------------------------------------------------------- sistemas */

/** Um id curto, único entre os já usados. */
function freshId(base: string, taken: ReadonlySet<string>): string {
  const root = slugify(base) || 'item';
  if (!taken.has(root)) return root;
  for (let index = 2; ; index++) if (!taken.has(`${root}-${index}`)) return `${root}-${index}`;
}

/**
 * Guarda o que o "Conectar" achou no Azure, e faz um sistema de cada projeto em
 * que a pessoa disse que trabalha. Um projeto que já é um sistema fica como a
 * pessoa o configurou.
 */
export function chooseProjects(
  snapshot: Snapshot,
  discovery: AzureDiscovery,
  chosen: readonly string[],
  /** Os repositórios marcados de cada projeto novo, pelo nome. Um projeto que não está aqui usa todos. */
  repositoriesOf: Readonly<Record<string, readonly string[]>> = {},
): Snapshot {
  const inUse = projectsInUse(snapshot);
  // O projeto que só guarda cards nunca vira sistema, e os repositórios dele não interessam.
  const cardsProject = cardsProjectOf(snapshot);

  // Todo repositório de um projeto escolhido fica conhecido, com o endereço para onde os clones dele apontam.
  const repositories: RepositoryDef[] = [...snapshot.repositories];
  const taken = new Set(repositories.map((repository) => repository.id));
  const idOf = new Map<string, string>();
  for (const found of discovery.repositories) {
    if (found.project === cardsProject) continue;
    if (!chosen.includes(found.project) && !inUse.has(found.project)) continue;
    const known = repositories.find(
      (repository) => (repository.remoteUrl && sameRepository(repository.remoteUrl, found.remoteUrl)) ||
        (repository.azureProject === found.project && repository.name === found.name),
    );
    if (known) {
      const index = repositories.indexOf(known);
      repositories[index] = { ...known, remoteUrl: found.remoteUrl };
      idOf.set(found.id, known.id);
      continue;
    }
    const id = freshId(found.name, taken);
    taken.add(id);
    idOf.set(found.id, id);
    repositories.push({
      id,
      name: found.name,
      azureProject: found.project,
      localPath: '',
      remoteUrl: found.remoteUrl,
      baseBranch: found.defaultBranch ?? 'main',
      environmentBranches: { dev: '', hml: '', prod: '' },
    });
  }

  const systems: SystemDef[] = [...snapshot.systems];
  const systemIds = new Set(systems.map((system) => system.id));
  for (const name of chosen) {
    if (inUse.has(name) || name === cardsProject) continue;
    const project = discovery.projects.find((candidate) => candidate.name === name);
    if (!project) continue;
    const id = freshId(name, systemIds);
    systemIds.add(id);
    systems.push({
      id,
      name,
      cards: cardsProject
        ? { azureProject: cardsProject, board: boardFor(name, cardsProject, discovery.projects.find((each) => each.name === cardsProject)?.boards ?? []) }
        : { azureProject: name, board: project.boards[0] ?? '' },
      code: { azureProject: name },
      pipelines: { azureProject: name },
      repositoryIds: discovery.repositories
        .filter((found) => found.project === name && (repositoriesOf[name]?.includes(found.name) ?? true))
        .flatMap((found) => idOf.get(found.id) ?? []),
      pipelineIds: [],
      aiAllowed: false,
    });
  }

  return { ...snapshot, azureProjects: discovery.projects, repositories, systems };
}

/**
 * Os projetos que já são sistemas: o do código de cada um e, quando cada
 * projeto guarda os seus cards, também o dos cards. O projeto que só guarda
 * cards não conta: ele não é sistema de ninguém.
 */
export function projectsInUse(snapshot: Pick<Snapshot, 'systems' | 'settings'>): Set<string> {
  const cardsProject = cardsProjectOf(snapshot);
  return new Set(
    snapshot.systems.flatMap((system) => [system.code.azureProject, ...(system.cards.azureProject === cardsProject ? [] : [system.cards.azureProject])]).filter(Boolean),
  );
}

export function removeSystem(snapshot: Snapshot, systemId: string): Snapshot {
  // Tarefas, notas e repositórios ficam: são da pessoa, e o sistema pode voltar.
  return { ...snapshot, systems: snapshot.systems.filter((system) => system.id !== systemId) };
}

/**
 * Anota onde cada repositório está clonado neste computador. Um repositório cujo
 * clone sumiu perde a pasta; nada mais muda.
 */
export function linkClones(snapshot: Snapshot, found: readonly FoundRepository[]): Changed<number> {
  let linked = 0;
  const repositories = snapshot.repositories.map((repository): RepositoryDef => {
    const clone = repository.remoteUrl ? found.find((candidate) => sameRepository(candidate.remoteUrl, repository.remoteUrl!)) : undefined;
    if (!clone) return repository.localPath ? { ...repository, localPath: '', localBranch: undefined, fetchedAt: undefined } : repository;
    linked++;
    return { ...repository, localPath: clone.path, localBranch: clone.branch, fetchedAt: clone.fetchedAt };
  });
  return { snapshot: { ...snapshot, repositories }, result: linked };
}

/** Um repositório acabou de ser clonado: ele passa a apontar para o clone. */
export function linkClone(snapshot: Snapshot, repositoryId: string, clone: FoundRepository): Snapshot {
  return {
    ...snapshot,
    repositories: snapshot.repositories.map((repository) =>
      repository.id === repositoryId ? { ...repository, localPath: clone.path, localBranch: clone.branch, fetchedAt: clone.fetchedAt } : repository,
    ),
  };
}

/* ----------------------------------------------------------- pré-validação */

export function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  if (!snapshot.tasks.some((task) => task.id === taskId)) return snapshot;
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** Muda a pré-validação da tarefa, só enquanto ela ainda é a execução indicada. */
function changeRun(snapshot: Snapshot, taskId: string, runId: string, change: (run: Prevalidation, task: Task) => Task): Snapshot {
  return changeTask(snapshot, taskId, (task) => (task.prevalidation?.runId === runId ? change(task.prevalidation, task) : task));
}

export function startPrevalidation(
  snapshot: Snapshot,
  taskId: string,
  run: Pick<Prevalidation, 'runId' | 'startedAt' | 'codeRead' | 'automatic'>,
): Snapshot {
  return changeTask(snapshot, taskId, (task) => ({
    ...task,
    prevalidation: { ...run, status: 'running', findings: [], usedNoteIds: [], progress: t.prevalidation.starting },
  }));
}

export function prevalidationProgress(snapshot: Snapshot, taskId: string, runId: string, progress: string): Snapshot {
  return changeRun(snapshot, taskId, runId, (run, task) => (run.status === 'running' ? { ...task, prevalidation: { ...run, progress } } : task));
}

/**
 * Põe a resposta da IA na tarefa, se a execução ainda for a mais recente dela.
 * `stale` quando o pedido mudou enquanto era lido.
 */
export function finishPrevalidation(
  snapshot: Snapshot,
  taskId: string,
  runId: string,
  answer: PrevalidationAnswer,
  stale: boolean,
  context: ChangeContext,
  /** As tarefas terminadas parecidas com esta que foram junto com o pedido. */
  similarTaskIds: readonly string[] = [],
  /** O resumo do que foi lido, para não pagar de novo pelo mesmo. */
  key?: string,
): Snapshot {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (task?.prevalidation?.runId !== runId || task.prevalidation.status !== 'running') return snapshot;
  const known = new Set(snapshot.brain.map((note) => note.id));
  const used = answer.usedNoteIds.filter((id) => known.has(id));
  const findings: Finding[] = answer.findings.map((finding, index) => ({ ...finding, id: `${runId}-${index + 1}` }));

  const next = changeRun(snapshot, taskId, runId, (run, current) => ({
    ...current,
    history: [{ at: context.now, text: t.prevalidation.history.done }, ...current.history],
    prevalidation: {
      ...run,
      status: stale ? 'stale' : 'done',
      progress: undefined,
      finishedAt: context.now,
      understanding: answer.understanding,
      size: answer.size,
      sizeWhy: answer.sizeWhy,
      confidence: answer.confidence,
      findings,
      usedNoteIds: used,
      ...(similarTaskIds.length > 0 ? { similarTaskIds: [...similarTaskIds] } : {}),
      ...((answer.acceptance?.length ?? 0) > 0 || (answer.testSteps?.length ?? 0) > 0
        ? { cardDraft: { acceptance: [...(answer.acceptance ?? [])], testSteps: [...(answer.testSteps ?? [])] } }
        : {}),
      credits: answer.credits,
      model: answer.model,
      ...(key && !stale ? { key } : {}),
    },
  }));
  const spent = { ...next.aiUsage, used: next.aiUsage.used + Math.ceil(answer.credits) };
  return {
    ...next,
    // Um uso conta como bom para uma nota que ainda não tem confiança, até alguém dizer "Não é isso" nesta execução.
    brain: next.brain.map((note) =>
      used.includes(note.id)
        ? { ...note, uses: note.uses + 1, lastUsedAt: context.now, ...(note.trust === 'high' ? {} : { goodUses: (note.goodUses ?? 0) + 1 }) }
        : note,
    ),
    // O que o Automático gasta também conta no limite do dia dele.
    aiUsage: task.prevalidation.automatic ? withAutomaticCredits(spent, answer.credits, new Date(context.now)) : spent,
  };
}

/**
 * Nada mudou desde a última leitura (o card, o código, o modelo, as notas): a
 * resposta anterior volta inteira e nenhum crédito é gasto (ideia 5).
 */
export function keepPrevalidation(snapshot: Snapshot, taskId: string, runId: string, previous: Prevalidation, context: ChangeContext): Snapshot {
  return changeRun(snapshot, taskId, runId, (run, task) =>
    run.status === 'running'
      ? { ...task, history: [{ at: context.now, text: t.prevalidation.history.kept }, ...task.history], prevalidation: { ...previous, keptAt: context.now } }
      : task,
  );
}

/** Uma execução que terminou sem resposta: falhou, foi cancelada, ou o app fechou. */
export function endPrevalidation(
  snapshot: Snapshot,
  taskId: string,
  runId: string,
  status: 'failed' | 'cancelled' | 'interrupted',
  context: ChangeContext,
  problem?: PrevalidationProblem,
): Snapshot {
  return changeRun(snapshot, taskId, runId, (run, task) =>
    run.status === 'running' ? { ...task, prevalidation: { ...run, status, problem, progress: undefined, finishedAt: context.now } } : task,
  );
}

/** Uma execução que só esperava na fila do Automático, cancelada antes de começar: ela nunca rodou, então nada dela fica. */
export function endQueuedPrevalidation(snapshot: Snapshot, taskId: string): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    if (task.prevalidation?.status !== 'queued') return task;
    const { prevalidation: _never, ...rest } = task;
    return rest;
  });
}

/** Uma tarefa espera na fila do Automático para ter o código lido: nenhum crédito é gasto até ela começar. */
export function queuePrevalidation(snapshot: Snapshot, taskId: string, run: Pick<Prevalidation, 'runId' | 'startedAt'>): Snapshot {
  return changeTask(snapshot, taskId, (task) => ({
    ...task,
    prevalidation: { ...run, status: 'queued', automatic: true, findings: [], usedNoteIds: [], codeRead: [] },
  }));
}

/**
 * Toda execução ainda marcada como em andamento vira "interrupted": nada está
 * rodando quando o app começa. Vale para todo trabalho de agente que fica
 * guardado (pré-validação, "Validar com IA", "Pode iniciar" e a revisão dele,
 * o roteiro de teste, o CloudFormation, a análise no banco) e para o fluxo, que
 * para no passo em que estava e pode ser retomado (`domain/ai/resume`).
 */
export function interruptAll(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const running = (task: Task): boolean =>
    task.prevalidation?.status === 'running' ||
    task.reproduction?.status === 'running' ||
    task.fix?.status === 'running' ||
    task.fix?.review?.status === 'running' ||
    task.testPlan?.status === 'running' ||
    task.cloudCheck?.status === 'running' ||
    task.dataAnalysis?.status === 'running' ||
    task.flowRun?.status === 'running';
  if (!snapshot.tasks.some(running)) return snapshot;
  const stop = <T extends { status: string; progress?: string; finishedAt?: string }>(run: T | undefined): T | undefined =>
    run?.status === 'running' ? { ...run, status: 'interrupted', progress: undefined, finishedAt: context.now } : run;
  const stopFix = (fix: Task['fix']): Task['fix'] => {
    const stopped = stop(fix);
    // A revisão do pull request que ficou no meio: a correção em si já terminou, só a revisão falhou.
    return stopped?.review?.status === 'running' ? { ...stopped, review: { ...stopped.review, status: 'failed' } } : stopped;
  };
  const stopFlow = (run: FlowRun | undefined): FlowRun | undefined =>
    run?.status === 'running'
      ? {
          ...run,
          status: 'failed',
          interruptedAt: context.now,
          steps: run.steps.map((step) => (step.status === 'running' ? { ...step, status: 'failed', finishedAt: context.now } : step)),
        }
      : run;
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) =>
      running(task)
        ? compactTask({
            ...task,
            prevalidation: stop(task.prevalidation),
            reproduction: stop(task.reproduction),
            fix: stopFix(task.fix),
            testPlan: stop(task.testPlan),
            cloudCheck: stop(task.cloudCheck),
            dataAnalysis: stop(task.dataAnalysis),
            flowRun: stopFlow(task.flowRun),
          })
        : task,
    ),
  };
}

/** Sem chaves vazias: uma tarefa que nunca teve um agente continua sem o campo. */
function compactTask(task: Task): Task {
  const next = { ...task };
  for (const key of ['prevalidation', 'reproduction', 'fix', 'testPlan', 'cloudCheck', 'dataAnalysis', 'flowRun'] as const) {
    if (!next[key]) delete next[key];
  }
  return next;
}

/* ------------------------------------------------------------------- cards */

/** A pessoa viu um card que acabou de chegar. */
export function seenCard(snapshot: Snapshot, taskId: string): Snapshot {
  return changeTask(snapshot, taskId, (task) => (task.card?.arrivedAt ? { ...task, card: { ...task.card, arrivedAt: undefined } } : task));
}
