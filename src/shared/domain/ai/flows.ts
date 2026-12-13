import type { Settings, Task } from '../model';
import type { AgentFlow, FlowAgentId, FlowRun, FlowRunStep, FlowStep, WorkKind } from './model';
import { looksLikeBug } from './autopilot';

/**
 * Os fluxos de agentes: em vez de um agente só, uma sequência deles para cada
 * tipo de trabalho. Um bug é lido, reproduzido, corrigido, revisado e ganha o
 * roteiro de teste; uma feature é lida, espera o "Pode seguir" da pessoa, é
 * feita, revisada e ganha o roteiro.
 *
 * Aqui ficam as regras puras: qual fluxo vale para um card, o que cada passo
 * deixou na tarefa e quando o fluxo para para a pessoa olhar. Quem roda os
 * agentes é `application/ai/flows`.
 */

/** Os agentes que um fluxo pode ter, na ordem em que costumam trabalhar. */
export const FLOW_AGENTS: readonly FlowAgentId[] = ['prevalidator', 'reproducer', 'fixer', 'code-reviewer', 'cloudformation', 'tester'];

export const WORK_KINDS: readonly WorkKind[] = ['bug', 'feature', 'other'];

/** No máximo isto de passos num fluxo: cada agente uma vez, e um pouco de folga para repetir. */
export const MAX_FLOW_STEPS = 8;
const MAX_FLOWS = 12;
const MAX_NAME = 60;

const step = (agent: FlowAgentId, waitForMe = false): FlowStep => (waitForMe ? { agent, waitForMe } : { agent });

/** Os fluxos de fábrica: um para bug, um para feature, um para o resto. */
export const DEFAULT_FLOWS: readonly AgentFlow[] = [
  { id: 'bug', name: 'Fluxo de bug', kind: 'bug', steps: [step('prevalidator'), step('reproducer'), step('fixer'), step('code-reviewer'), step('tester')] },
  { id: 'feature', name: 'Fluxo de feature', kind: 'feature', steps: [step('prevalidator'), step('fixer', true), step('code-reviewer'), step('tester')] },
  { id: 'other', name: 'Ajuste rápido', kind: 'other', steps: [step('prevalidator'), step('fixer'), step('code-reviewer')] },
];

/** Os fluxos que valem agora: os da pessoa, ou os de fábrica. */
export function flowsOf(settings: Pick<Settings, 'agentFlows'> | undefined): readonly AgentFlow[] {
  const mine = settings?.agentFlows;
  return mine && mine.length > 0 ? mine : DEFAULT_FLOWS;
}

const FEATURE_TYPES = /\b(feature|user story|story|hist[óo]ria|product backlog item|pbi|requirement|requisito|melhoria|enhancement|epic|[ée]pico)\b/i;
const FEATURE_WORDS = /\b(criar|crie|adicionar|adicione|incluir|inclua|nov[oa]s?|permitir|implementar|implemente|desenvolver|tela de|cadastro de|relat[óo]rio)\b/i;

/** De que tipo é o trabalho: um bug, uma feature ou outra coisa (um ajuste, uma dúvida, uma tarefa técnica). */
export function workKindOf(task: Pick<Task, 'title' | 'summary' | 'card'>): WorkKind {
  if (looksLikeBug(task)) return 'bug';
  if (task.card?.type && FEATURE_TYPES.test(task.card.type)) return 'feature';
  if (FEATURE_WORDS.test(`${task.title}\n${task.summary}`)) return 'feature';
  return 'other';
}

/** O fluxo de um card: o primeiro do tipo dele; sem nenhum do tipo, o primeiro que houver. */
export function flowFor(settings: Pick<Settings, 'agentFlows'> | undefined, task: Pick<Task, 'title' | 'summary' | 'card'>): AgentFlow {
  const flows = flowsOf(settings);
  const kind = workKindOf(task);
  return flows.find((flow) => flow.kind === kind) ?? flows[0] ?? DEFAULT_FLOWS[0]!;
}

/** Um fluxo rodando: todos os passos esperando a vez. */
export function newFlowRun(flow: AgentFlow, runId: string, now: string): FlowRun {
  return {
    runId,
    flowId: flow.id,
    name: flow.name,
    kind: flow.kind,
    status: 'running',
    startedAt: now,
    steps: flow.steps.map((each): FlowRunStep => ({ agent: each.agent, status: 'pending', ...(each.waitForMe ? { waitForMe: true } : {}) })),
  };
}

/** O fluxo segue: está rodando ou esperando a pessoa. */
export const flowActive = (run: FlowRun | undefined): run is FlowRun => run?.status === 'running' || run?.status === 'waiting';

/** O passo da vez: o que está rodando ou esperando, senão o primeiro que ainda não foi. */
export function currentStep(run: FlowRun): number {
  const busy = run.steps.findIndex((each) => each.status === 'running' || each.status === 'waiting');
  if (busy >= 0) return busy;
  return run.steps.findIndex((each) => each.status === 'pending');
}

/** Quantos passos já terminaram (feitos ou pulados). */
export const stepsDone = (run: FlowRun): number => run.steps.filter((each) => each.status === 'done' || each.status === 'skipped').length;

/** O trabalho deste agente já está na tarefa e pode ser aproveitado em vez de feito de novo. */
export function alreadyDone(task: Task, agent: FlowAgentId): boolean {
  switch (agent) {
    case 'prevalidator':
      return task.prevalidation?.status === 'done';
    case 'reproducer':
      return task.reproduction?.status === 'done';
    case 'fixer':
      return task.fix?.status === 'done' && task.fix.branches.some((branch) => branch.pullRequest);
    case 'code-reviewer':
      return task.fix?.review?.status === 'done';
    case 'cloudformation':
      return task.cloudCheck?.status === 'done';
    case 'tester':
      return task.testPlan?.status === 'done';
  }
}

/** O trabalho deste agente está rodando agora na tarefa (pelo fluxo, pelo botão ou sozinho). */
export function workRunning(task: Task, agent: FlowAgentId): boolean {
  switch (agent) {
    case 'prevalidator':
      return task.prevalidation?.status === 'running';
    case 'reproducer':
      return task.reproduction?.status === 'running';
    case 'fixer':
      return task.fix?.status === 'running';
    case 'code-reviewer':
      return task.fix?.review?.status === 'running';
    case 'cloudformation':
      return task.cloudCheck?.status === 'running';
    case 'tester':
      return task.testPlan?.status === 'running';
  }
}

/** O que o agente está fazendo agora, nas palavras do trabalho dele. */
export function progressOf(task: Task, agent: FlowAgentId): string | undefined {
  switch (agent) {
    case 'prevalidator':
      return task.prevalidation?.progress;
    case 'reproducer':
      return task.reproduction?.progress;
    case 'fixer':
      return task.fix?.progress;
    case 'code-reviewer':
      return undefined;
    case 'cloudformation':
      return task.cloudCheck?.progress;
    case 'tester':
      return task.testPlan?.progress;
  }
}

/**
 * Como terminou um passo, lido do que o agente deixou na tarefa:
 * - `ok`: segue para o próximo;
 * - `hold`: terminou, mas o que achou pede a pessoa olhar antes de seguir;
 * - `skipped`: não havia o que fazer (o próximo segue);
 * - `failed`: não terminou; o fluxo para e pode ser tentado de novo.
 */
export type StepOutcome = { kind: 'ok' | 'hold' | 'skipped' | 'failed'; note: string };

export function outcomeOf(task: Task, agent: FlowAgentId, says: FlowTexts): StepOutcome {
  switch (agent) {
    case 'prevalidator': {
      const run = task.prevalidation;
      if (run?.status === 'done' || run?.status === 'stale') return { kind: 'ok', note: run.understanding ?? says.read };
      return { kind: 'failed', note: says.notRead };
    }
    case 'reproducer': {
      const run = task.reproduction;
      if (run?.status !== 'done' || !run.verdict) return { kind: 'failed', note: says.notReproduced };
      if (run.verdict === 'reproduced') return { kind: 'ok', note: run.explanation ?? says.reproduced };
      if (run.verdict === 'not-reproduced') return { kind: 'hold', note: says.didNotHappen };
      return { kind: 'hold', note: says.unclear };
    }
    case 'fixer': {
      const run = task.fix;
      if (run?.status !== 'done') return { kind: 'failed', note: says.notFixed };
      const pullRequests = run.branches.filter((branch) => branch.pullRequest).length;
      if (pullRequests === 0) return { kind: 'hold', note: run.summary ?? says.noChange };
      return { kind: 'ok', note: says.fixed(pullRequests) };
    }
    case 'code-reviewer': {
      const review = task.fix?.review;
      if (!task.fix || task.fix.status !== 'done') return { kind: 'skipped', note: says.nothingToReview };
      if (!review) return { kind: 'skipped', note: says.reviewOff };
      if (review.status !== 'done' || !review.verdict) return { kind: 'failed', note: says.notReviewed };
      if (review.verdict === 'approve') return { kind: 'ok', note: review.summary ?? says.approved };
      return { kind: 'hold', note: review.summary ?? says.changes };
    }
    case 'cloudformation': {
      const answer = task.cloudCheck?.status === 'done' ? task.cloudCheck.answer : undefined;
      if (!answer) return { kind: 'failed', note: says.notCloudChecked };
      // Só "vai funcionar" segue sozinho: o resto pede a pessoa olhar antes de testar.
      return { kind: answer.verdict === 'will-work' ? 'ok' : 'hold', note: answer.summary };
    }
    case 'tester': {
      const plan = task.testPlan;
      if (plan?.status !== 'done' || !plan.cases?.length) return { kind: 'failed', note: says.noPlan };
      return { kind: 'ok', note: says.plan(plan.cases.length) };
    }
  }
}

/** As frases que `outcomeOf` usa (vêm de `presentation/textos-flows`, para o domínio não depender das telas). */
export interface FlowTexts {
  read: string;
  notRead: string;
  reproduced: string;
  notReproduced: string;
  didNotHappen: string;
  unclear: string;
  notFixed: string;
  noChange: string;
  fixed: (pullRequests: number) => string;
  nothingToReview: string;
  reviewOff: string;
  notReviewed: string;
  approved: string;
  changes: string;
  noPlan: string;
  plan: (cases: number) => string;
  notCloudChecked: string;
}

/** Muda um passo do fluxo, se o fluxo ainda for este. */
export function withStep(run: FlowRun, index: number, change: (step: FlowRunStep) => FlowRunStep): FlowRun {
  return { ...run, steps: run.steps.map((each, at) => (at === index ? change(each) : each)) };
}

/** "Pode seguir": o passo que esperava a pessoa, ou o que falhou, volta para a fila. */
export function resumeRun(run: FlowRun): FlowRun {
  const { note: _note, ...rest } = run;
  return {
    ...rest,
    status: 'running',
    steps: run.steps.map((each) =>
      each.status === 'waiting' ? { ...each, status: 'pending', approved: true } : each.status === 'failed' ? { agent: each.agent, status: 'pending', ...(each.waitForMe ? { waitForMe: true, approved: true } : {}) } : each,
    ),
  };
}

/* ------------------------------------------------------- editar os fluxos */

const isAgent = (value: unknown): value is FlowAgentId => FLOW_AGENTS.includes(value as FlowAgentId);
const isKind = (value: unknown): value is WorkKind => WORK_KINDS.includes(value as WorkKind);

/** Lê os fluxos de um arquivo de dados: o que não é um fluxo com passos conhecidos fica de fora. */
export function readAgentFlows(value: unknown): AgentFlow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const flows = value.flatMap((entry): AgentFlow[] => {
    if (!entry || typeof entry !== 'object') return [];
    const raw = entry as Record<string, unknown>;
    if (typeof raw['id'] !== 'string' || !raw['id'] || seen.has(raw['id']) || !isKind(raw['kind']) || !Array.isArray(raw['steps'])) return [];
    const steps = raw['steps']
      .flatMap((each): FlowStep[] => (each && typeof each === 'object' && isAgent((each as FlowStep).agent) ? [step((each as FlowStep).agent, (each as FlowStep).waitForMe === true)] : []))
      .slice(0, MAX_FLOW_STEPS);
    if (steps.length === 0) return [];
    seen.add(raw['id']);
    const name = typeof raw['name'] === 'string' && raw['name'].trim() ? raw['name'].trim().slice(0, MAX_NAME) : raw['id'];
    return [{ id: raw['id'].slice(0, 40), name, kind: raw['kind'], steps }];
  });
  return flows.length > 0 ? flows.slice(0, MAX_FLOWS) : undefined;
}

/** Um fluxo pronto para guardar: nome sem espaços sobrando, passos conhecidos, ao menos um. */
export function cleanFlow(flow: AgentFlow): AgentFlow | null {
  return readAgentFlows([flow])?.[0] ?? null;
}

/**
 * "Fazer agora" pergunta se a pessoa quer deixar os agentes fazerem: só com
 * uma IA conectada, numa tarefa aberta que ainda não teve um fluxo, e se a
 * pessoa não desligou a pergunta.
 */
export function shouldAskFlow(settings: Pick<Settings, 'askFlowOnFocus'>, aiConnected: boolean, task: Pick<Task, 'stage' | 'flowRun'> | undefined): boolean {
  return settings.askFlowOnFocus !== false && aiConnected && task !== undefined && task.stage !== 'done' && !task.flowRun;
}
