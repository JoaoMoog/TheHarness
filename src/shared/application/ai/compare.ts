import type { MaestroApi, ModelComparison, ModelComparisonSide, Snapshot } from '../../contracts/api';
import type { AgentId } from '../../domain/model';
import { modelFor } from '../../domain/ai/ai-provider';
import { monthAllowance } from '../../domain/costs/budget';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { variableValue } from '../../domain/connections/variables';
import { basicModel } from '../../domain/tasks/teams';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { isAbort } from '../ports';
import type { PrevalidationAnswer, Services } from '../ports';
import { aiOf } from './ai';

/**
 * "Comparar com outro modelo" (ideia 2 de dezembro, como o "Compare Models" do
 * VS Code): os dois modelos leem o mesmo card, só lendo, e dizem o que fariam.
 * Volta o que cada um disse, quanto custou, quanto demorou e a nota do juiz da
 * prova dos agentes (com os critérios do card como o que uma boa resposta tem).
 * Nada é escrito no código nem no Azure; trocar o modelo do agente é um clique
 * da pessoa, depois.
 */

export interface CompareHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type CompareActions = Pick<MaestroApi, 'compareModels'>;

/** Quanto cada lado pode levar. */
const SIDE_TIMEOUT_MS = 6 * 60_000;
/** Créditos de cada lado: uma leitura, não uma correção. */
const SIDE_CREDITS = 20;

/** O que o agente diria, numa linha: o entendimento e quantos pontos achou. */
function saidOf(answer: PrevalidationAnswer): { said: string; findings: number; files: number } {
  const files = new Set(answer.findings.flatMap((each) => (each.path ? [`${each.repository ?? ''}/${each.path}`] : []))).size;
  return { said: answer.understanding.slice(0, 600), findings: answer.findings.length, files };
}

/** A resposta como o juiz lê: o entendimento e cada ponto. */
const answerText = (answer: PrevalidationAnswer): string =>
  [answer.understanding, ...answer.findings.map((each) => `- ${each.section}: ${each.text}${each.path ? ` (${each.path})` : ''}`)].join('\n').slice(0, 6000);

export function compareActions(host: CompareHost): CompareActions {
  const { read, write, services } = host;

  function spend(credits: number): void {
    if (credits <= 0) return;
    const latest = read();
    write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(credits) } }, 'assist', credits, host.context().now));
  }

  return {
    async compareModels({ agent, taskId, other }): Promise<ModelComparison> {
      const snapshot = read();
      const ai = aiOf(services, snapshot);
      if (!ai) throw new Error(t.dezembro.compare.noAi);
      if (monthAllowance(snapshot, new Date(host.context().now))?.over) throw new Error(t.dezembro.compare.budget);
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task) throw new Error(t.dezembro.compare.noCards);
      const system = snapshot.systems.find((each) => each.id === task.systemId);
      if (!system?.aiAllowed) throw new Error(t.dezembro.compare.notAllowed);
      const repositories = snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath && task.repositories.some((entry) => entry.repositoryId === repository.id));
      const readable = repositories.length > 0 ? repositories : snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath);
      if (readable.length === 0) throw new Error(t.dezembro.compare.noCards);
      const current = modelFor(snapshot, agent as AgentId);
      if (current === other) throw new Error(t.dezembro.compare.sameModel);

      const text = [task.title, task.summary, ...task.acceptance].join('\n');
      const summary = systemSummary(snapshot.brain, system.id);
      const inSummary = new Set(summary.map((note) => note.id));
      const notes = [...summary, ...pickNotes(snapshot.brain, { systemId: system.id, systemName: system.name, repositoryIds: readable.map((each) => each.id), text, exclude: inSummary })];
      const maxCredits = Math.min(SIDE_CREDITS, Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || SIDE_CREDITS);

      async function side(model: string): Promise<ModelComparisonSide> {
        const started = Date.now();
        try {
          const answer = await ai!.service.prevalidate(
            {
              taskId: task!.id,
              task: { title: task!.title, summary: task!.summary, acceptance: task!.acceptance, requestedBy: task!.requestedBy, followUps: [] },
              systemName: system!.name,
              repositories: readable.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
              notes: notes.map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
              // Comparar não ensina nada ao Cérebro.
              remember: false,
              model,
              maxCredits,
            },
            () => undefined,
            AbortSignal.timeout(SIDE_TIMEOUT_MS),
          );
          spend(answer.credits);
          const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
          let judged: { score: number; why: string } | undefined;
          if (ai!.service.judge) {
            try {
              const verdict = await ai!.service.judge(
                {
                  agent: 'prevalidator',
                  title: task!.title,
                  given: `${task!.title}\n${task!.summary}`.slice(0, 3000),
                  expected: task!.acceptance.length > 0 ? task!.acceptance.slice(0, 10).map((line) => `Diz onde mexer para: ${line}`) : [`Diz onde mexer no código para: ${task!.title}`],
                  answer: answerText(answer),
                },
                basicModel(read()),
                AbortSignal.timeout(90_000),
              );
              spend(verdict.credits);
              judged = { score: verdict.score, why: verdict.why };
            } catch {
              judged = undefined;
            }
          }
          return { model, answered: answer.model || model, status: 'done', ...saidOf(answer), credits: answer.credits, seconds, ...(judged ?? {}) };
        } catch (error) {
          if (isAbort(error)) return { model, status: 'failed', credits: 0, seconds: Math.round((Date.now() - started) / 1000), problem: t.dezembro.compare.failed };
          return { model, status: 'failed', credits: 0, seconds: Math.round((Date.now() - started) / 1000), problem: error instanceof Error ? error.message.slice(0, 200) : t.dezembro.compare.failed };
        }
      }

      const [mine, theirs] = await Promise.all([side(current), side(other)]);
      return { agent, taskId, sides: [mine, theirs] };
    },
  };
}
