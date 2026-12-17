import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { FinishedWork, TaskEstimate } from '../../domain/model';
import { CANDIDATES_FOR_AI, candidatesFor, estimateByHistory, estimateWithAi, finishedHere, readEstimateAnswer, subjectOf, wantsEstimate } from '../../domain/tasks/estimate';
import { cardProjects } from '../../domain/tasks/cards';
import { canAfford } from '../../domain/tasks/auto';
import { withAutomaticCredits } from '../../domain/tasks/usage';
import { withTaskSpend } from '../../domain/tasks/cost';
import { basicModel } from '../../domain/tasks/teams';
import { aiTarget } from '../../domain/ai/ai-provider';
import { variableValue } from '../../domain/connections/variables';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { ORGANIZE_TIMEOUT_MS } from '../connections/connected';
import type { Services } from '../ports';
import { aiOf } from '../ai/ai';

/**
 * A estimativa pelo histórico: o app compara cada tarefa aberta com as que a
 * pessoa já terminou (os cards dela fechados no Azure no último ano, e as
 * tarefas feitas só aqui) e diz quanto as parecidas levaram.
 *
 * Sozinho, pelas regras (sem gastar nada), para toda tarefa aberta sem
 * estimativa; com a IA, que escolhe as de fato parecidas, nas tarefas que a
 * pessoa está pegando (a fazer e em andamento), dentro do limite do dia, ou
 * quando ela pede.
 */

export interface EstimatesHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type EstimateActions = Pick<MaestroApi, 'estimateTask'> & {
  /** As entregas terminadas (cards fechados no Azure e tarefas daqui): "Horas com prova" no rascunho do card. */
  history(): Promise<FinishedWork[]>;
  /** `ai: false`: só pelas regras, sem a IA entrar sozinha. */
  tick(options?: { ai?: boolean }): Promise<void>;
};

/** O histórico do Azure é lido de novo depois disso. */
const HISTORY_EVERY_MS = 6 * 3_600_000;
/** Quanto uma escolha da IA custa, no máximo, para caber no limite do dia. */
const ESTIMATE_CREDITS = 5;
/** Quantas tarefas a IA refaz sozinha por volta: o resto fica para a próxima. */
const AI_PER_TICK = 2;
const RULES_PER_TICK = 20;

export function estimateActions(host: EstimatesHost): EstimateActions {
  const { read, write, services } = host;
  let azureHistory: { at: number; items: FinishedWork[] } | undefined;
  let loading: Promise<FinishedWork[]> | null = null;
  /** As tarefas que a IA já tentou nesta sessão, sozinha: uma falha não vira uma tentativa por minuto. */
  const aiTried = new Set<string>();

  async function fromAzure(force = false): Promise<FinishedWork[]> {
    if (!force && azureHistory && Date.now() - azureHistory.at < HISTORY_EVERY_MS) return azureHistory.items;
    const snapshot = read();
    const azure = services.azure;
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const projects = cardProjects(snapshot);
    if (!azure?.finishedCards || !org || !snapshot.features.cards || projects.length === 0) return azureHistory?.items ?? [];
    loading ??= azure
      .finishedCards(org, projects)
      .then((items) => {
        azureHistory = { at: Date.now(), items };
        return items;
      })
      .catch(() => azureHistory?.items ?? [])
      .finally(() => {
        loading = null;
      });
    return loading;
  }

  /** Os cards fechados no Azure, ligados ao sistema pelo projeto, e as tarefas terminadas aqui. */
  async function history(force = false): Promise<FinishedWork[]> {
    const snapshot = read();
    const azure = (await fromAzure(force)).map((work) => {
      const system = snapshot.systems.find((each) => each.cards.azureProject === work.project);
      return system && !work.systemId ? { ...work, systemId: system.id } : work;
    });
    // Um card ainda aberto aqui não é histórico, mesmo que tenha sido fechado no Azure há pouco.
    const open = new Set(snapshot.tasks.filter((task) => task.stage !== 'done' && task.cardId !== undefined).map((task) => task.cardId));
    return [...azure.filter((work) => work.cardId === undefined || !open.has(work.cardId)), ...finishedHere(snapshot.tasks, snapshot.systems)];
  }

  const setEstimate = (taskId: string, estimate: TaskEstimate): void => write(changeTask(read(), taskId, (task) => ({ ...task, estimate })));

  function byRules(taskId: string, items: readonly FinishedWork[]): TaskEstimate | undefined {
    const snapshot = read();
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task) return undefined;
    const estimate = estimateByHistory(subjectOf(task, snapshot.systems), items.filter((work) => work.id !== task.id && work.cardId !== task.cardId), host.context().now);
    setEstimate(taskId, estimate);
    return estimate;
  }

  /** A IA escolhe entre as candidatas. `auto`: conta no limite do dia do que o app faz sozinho. */
  async function withAi(taskId: string, items: readonly FinishedWork[], auto: boolean): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((each) => each.id === taskId);
    const ai = aiOf(services, snapshot);
    if (!task || !ai?.service.assist) return;
    const pool = items.filter((work) => work.id !== task.id && work.cardId !== task.cardId);
    const subject = subjectOf(task, snapshot.systems);
    const candidates = candidatesFor(subject, pool, CANDIDATES_FOR_AI);
    if (candidates.length === 0) return;
    const before = task.estimate;
    setEstimate(taskId, { ...(before ?? { similar: [], by: 'history', compared: pool.length }), at: host.context().now, status: 'running' });
    try {
      const answer = await ai.service.assist(
        {
          kind: 'estimate',
          task: { title: task.title, summary: task.summary, ...(subject.type ? { type: subject.type } : {}) },
          candidates: candidates.map((each) => ({ id: each.id, title: each.title, ...(each.type ? { type: each.type } : {}), hours: each.hours })),
          model: basicModel(read()),
        },
        AbortSignal.timeout(ORGANIZE_TIMEOUT_MS),
      );
      const now = host.context().now;
      const credits = answer.credits;
      let latest = read();
      latest = { ...latest, aiUsage: auto ? withAutomaticCredits({ ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(credits) }, credits, new Date(now)) : { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(credits) } };
      latest = withTaskSpend(latest, taskId, { provider: aiTarget(latest), kind: 'assist', credits, at: now });
      write(latest);
      const chosen = readEstimateAnswer(answer.answer, candidates.map((each) => each.id));
      if (!chosen) throw new Error('resposta fora do combinado');
      setEstimate(taskId, estimateWithAi(candidates, chosen, pool.length, now, { credits, ...(answer.model ? { model: answer.model } : {}) }));
    } catch (error) {
      const fallback = before?.status === 'done' ? before : estimateByHistory(subject, pool, host.context().now);
      setEstimate(taskId, { ...fallback, problem: String((error as Error)?.message ?? error).slice(0, 200) });
    }
  }

  return {
    history: () => history(),
    async tick({ ai = true } = {}) {
      const now = new Date(host.context().now);
      const wanted = read().tasks.filter((task) => wantsEstimate(task, now)).slice(0, RULES_PER_TICK);
      const items = wanted.length > 0 || read().tasks.some((task) => task.estimate?.by === 'history' && !aiTried.has(task.id)) ? await history() : [];
      for (const task of wanted) byRules(task.id, items);

      // A IA, sozinha, só nas que a pessoa está pegando e que têm candidatas: o limite do dia vale.
      const snapshot = read();
      if (!ai || !aiOf(services, snapshot)?.service.assist || !snapshot.features.organize) return;
      const forAi = snapshot.tasks
        .filter((task) => (task.stage === 'todo' || task.stage === 'doing') && task.estimate?.status === 'done' && task.estimate.by === 'history' && task.estimate.similar.length > 0 && !aiTried.has(task.id))
        .sort((a, b) => (a.stage === 'doing' ? -1 : 0) - (b.stage === 'doing' ? -1 : 0))
        .slice(0, AI_PER_TICK);
      for (const task of forAi) {
        if (!canAfford(read(), ESTIMATE_CREDITS, now)) return;
        aiTried.add(task.id);
        await withAi(task.id, items, true);
      }
    },

    async estimateTask(taskId, ai = false) {
      const items = await history(true);
      const estimate = byRules(taskId, items);
      if (ai && estimate) await withAi(taskId, items, false);
    },
  };
}
