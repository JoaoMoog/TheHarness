import type { Task } from '../model';
import type { AgentId, FlowAgentId, FlowRun, FlowStepStatus, WorkKind } from './model';
import { FLOW_AGENTS, currentStep, flowActive, progressOf, stepsDone, workRunning } from './flows';

/**
 * Os mascotes (18/12, pedido do João): cada agente vira um personagem com nome
 * e cara próprios, e o Maestro é o maestro da equipe. Quando os agentes
 * trabalham num card, eles aparecem embaixo do próprio card: o da vez se mexe
 * e diz, num balão, o que está fazendo agora.
 *
 * Aqui ficam as regras puras: quem é cada mascote, com que humor ele aparece e
 * qual equipe mostrar embaixo de um card. O desenho fica em `components/mascot`.
 */

/** Um mascote: um dos agentes, ou o próprio Maestro (a conversa). */
export type MascotId = AgentId | 'maestro';

/** Como o mascote está: o humor muda a cara e o movimento. */
export type MascotMood = 'idle' | 'working' | 'waiting' | 'done' | 'failed' | 'queued';

/** O humor de um passo do fluxo. */
export function moodOfStep(status: FlowStepStatus): MascotMood {
  switch (status) {
    case 'running':
      return 'working';
    case 'waiting':
      return 'waiting';
    case 'done':
      return 'done';
    case 'failed':
      return 'failed';
    case 'pending':
    case 'skipped':
      return 'queued';
  }
}

/** Um membro da equipe embaixo do card. */
export interface CrewMember {
  agent: FlowAgentId;
  mood: MascotMood;
  /** Um passo que espera o "Pode seguir" da pessoa. */
  waitForMe?: boolean;
}

/** A equipe que aparece embaixo de um card. */
export interface Crew {
  /** `flow`: um fluxo de agentes; `alone`: um agente sozinho (pelo botão, ou o Automático). */
  kind: 'flow' | 'alone';
  workKind: WorkKind;
  members: CrewMember[];
  /** Quem fala agora (o da vez), pelo índice em `members`. */
  speaker: number;
  /** O que o da vez está fazendo, como o agente contou. Sem isso, a fala padrão do humor dele. */
  saying?: string;
  /** Como o fluxo está, quando há fluxo. */
  status?: FlowRun['status'];
  /** Passo da vez e total, para "2 de 5". */
  step?: { at: number; of: number };
}

/** Por quanto tempo a equipe fica embaixo do card depois de terminar: dá tempo de ver o "Pronto". */
export const CREW_LINGER_MS = 30 * 60_000;

const lastFinish = (run: FlowRun): number => {
  const times = [run.finishedAt, ...run.steps.map((step) => step.finishedAt)].filter((at): at is string => Boolean(at)).map((at) => Date.parse(at));
  return times.length > 0 ? Math.max(...times) : Date.parse(run.startedAt);
};

/**
 * A equipe de um card, ou nada. Um fluxo rodando, esperando ou com falha
 * aparece sempre; um fluxo que terminou fica um pouco (meia hora); parado pela
 * pessoa some. Sem fluxo, um agente trabalhando sozinho aparece sozinho.
 */
export function crewOf(task: Task, now: Date): Crew | null {
  const run = task.flowRun;
  const recent = run && (run.status === 'done' ? now.getTime() - lastFinish(run) < CREW_LINGER_MS : run.status === 'failed');
  if (run && (flowActive(run) || recent)) {
    const members = run.steps.map((step): CrewMember => {
      // A revisão do pull request começa dentro do trabalho de quem corrige: ela aparece trabalhando antes da vez dela.
      const reviewing = step.agent === 'code-reviewer' && step.status === 'pending' && run.status === 'running' && workRunning(task, 'code-reviewer');
      return { agent: step.agent, mood: moodOfStep(reviewing ? 'running' : step.status), ...(step.waitForMe ? { waitForMe: true } : {}) };
    });
    const index = currentStep(run);
    const reviewer = members.findIndex((member) => member.agent === 'code-reviewer' && member.mood === 'working');
    // Terminou: fala o último. Falhou: fala quem falhou.
    const failed = run.steps.findIndex((step) => step.status === 'failed');
    const speaker = reviewer >= 0 ? reviewer : failed >= 0 ? failed : index >= 0 ? index : members.length - 1;
    const speaking = members[speaker];
    const said = speaking && speaking.mood === 'working' ? progressOf(task, speaking.agent) : undefined;
    const note = run.status === 'waiting' || run.status === 'failed' ? run.note : undefined;
    const saying = said ?? note;
    return {
      kind: 'flow',
      workKind: run.kind,
      members,
      speaker: Math.max(0, speaker),
      ...(saying ? { saying } : {}),
      status: run.status,
      step: { at: Math.min(stepsDone(run) + (flowActive(run) ? 1 : 0), run.steps.length), of: run.steps.length },
    };
  }
  const alone = FLOW_AGENTS.filter((agent) => workRunning(task, agent));
  if (alone.length === 0) return null;
  const members = alone.map((agent): CrewMember => ({ agent, mood: 'working' }));
  const said = progressOf(task, alone[0]!);
  return { kind: 'alone', workKind: 'other', members, speaker: 0, ...(said ? { saying: said } : {}) };
}
