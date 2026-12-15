import type { Snapshot } from '../snapshot';
import type { PipelineRun } from '../delivery/model';
import { daySentence } from './day-sentence';
import type { DayTone } from './day-sentence';
import { forApproval } from './room';
import { focusModeOn } from './focus-mode';

/**
 * O Maestro na barra de tarefas do Windows (0.49.0): o ícone vira um painel de
 * instrumentos, para saber como está o dia sem abrir o app.
 *
 * - a bolinha no canto do ícone tem a cor da frase do dia: verde tudo certo,
 *   amarela algo espera a pessoa, vermelha algo está mal (erro em produção ou
 *   pipeline que falhou hoje);
 * - a própria barra do ícone enche enquanto uma pipeline roda, como um
 *   download, e fica vermelha quando a última que rodou falhou há pouco;
 * - a miniatura diz tudo isso numa frase e tem três botões: Aprovar (abre a
 *   lista, nunca aprova nada sozinho), Novo pedido e Foco.
 *
 * Tudo por regra, sem IA. Aqui só se decide o que mostrar; desenhar no Windows
 * é com `main/platform/taskbar`.
 */

export interface TaskbarProgress {
  /** De 0 a 1. */
  value: number;
  /** O nome da pipeline que está rodando. */
  name: string;
  /** Quantas etapas já terminaram e quantas vão rodar. */
  done: number;
  total: number;
}

export interface TaskbarState {
  tone: DayTone;
  /** Erros em produção ativos e pipelines que falharam hoje (o vermelho). */
  production: number;
  failed: number;
  /** Tudo o que espera a pessoa (o amarelo). */
  waiting: number;
  /** Só o que está em "Para aprovar": o número do botão Aprovar. */
  approvals: number;
  /** A pipeline rodando agora, quando há uma. */
  progress: TaskbarProgress | null;
  /** O modo foco está valendo: o botão Foco termina, em vez de começar. */
  focus: boolean;
}

/** Quanto de uma execução já rodou: as etapas terminadas sobre as que vão rodar (até a última pedida). */
export function runProgress(run: Pick<PipelineRun, 'stages' | 'upToStageId'>, stageIds: readonly string[]): { done: number; total: number } {
  const last = stageIds.indexOf(run.upToStageId);
  const ids = last >= 0 ? stageIds.slice(0, last + 1) : stageIds.length > 0 ? stageIds : Object.keys(run.stages);
  const runs = ids.filter((id) => run.stages[id] !== 'skipped');
  const done = runs.filter((id) => run.stages[id] === 'done').length;
  return { done, total: Math.max(1, runs.length) };
}

/** A pipeline rodando que a barra acompanha: a que começou primeiro, porque é a que termina antes. */
function runningNow(snapshot: Snapshot, systemId: string | null): TaskbarProgress | null {
  const pipelines = new Map(snapshot.pipelines.map((pipeline) => [pipeline.id, pipeline]));
  const running = snapshot.runs
    .filter((run) => run.status === 'running')
    .filter((run) => systemId === null || pipelines.get(run.pipelineId)?.systemId === systemId)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const run = running[0];
  if (!run) return null;
  const pipeline = pipelines.get(run.pipelineId);
  const { done, total } = runProgress(run, pipeline?.stages.map((stage) => stage.id) ?? []);
  // Nunca 0 nem 1 enquanto roda: a barra vazia parece parada, e cheia parece pronta.
  const value = Math.min(0.95, Math.max(0.05, done / total));
  return { value, name: pipeline?.name ?? run.pipelineId, done, total };
}

/** O estado do ícone na barra de tarefas, agora. */
export function taskbarState(snapshot: Snapshot, now: Date, systemId: string | null = null): TaskbarState {
  const sentence = daySentence(snapshot, now, systemId);
  const count = (kind: 'production' | 'failed' | 'waiting'): number => {
    const part = sentence.parts.find((each) => each.kind === kind);
    return part && 'count' in part ? part.count : 0;
  };
  return {
    tone: sentence.tone,
    production: count('production'),
    failed: count('failed'),
    waiting: count('waiting'),
    approvals: forApproval(snapshot, now, systemId).length,
    progress: runningNow(snapshot, systemId),
    focus: focusModeOn(snapshot, now),
  };
}

/** Duas leituras iguais não pedem para desenhar de novo: o Windows pisca a cada troca de ícone. */
export function sameTaskbar(a: TaskbarState | null, b: TaskbarState): boolean {
  if (!a) return false;
  return (
    a.tone === b.tone &&
    a.production === b.production &&
    a.failed === b.failed &&
    a.waiting === b.waiting &&
    a.approvals === b.approvals &&
    a.focus === b.focus &&
    (a.progress === null) === (b.progress === null) &&
    (a.progress === null || (b.progress !== null && a.progress.done === b.progress.done && a.progress.total === b.progress.total && a.progress.name === b.progress.name))
  );
}
