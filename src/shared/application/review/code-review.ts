import type { MaestroApi, Snapshot } from '../../contracts/api';
import { testCommandOf } from '../../domain/quality/test-command';
import type { RepositoryDef, Task, TaskReview, TaskReviewTests } from '../../domain/model';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { reviewedStatus } from '../../domain/review/code-review';
import { variableValue } from '../../domain/connections/variables';
import { quickTestsOn } from '../../domain/quality/quick-tests';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { NotAvailableError } from '../ports';
import type { ReviewAnswer, ReviewInput, Services } from '../ports';
import { guideText } from '../../domain/ai/agent-guides';
import type { Settings } from '../../domain/model';

/** As regras do revisor de código escritas pela pessoa na tela Agentes, quando há alguma. */
function guided(settings: Settings): { instructions?: string } {
  const instructions = guideText(settings, 'code-reviewer');
  return instructions ? { instructions } : {};
}

/**
 * "Revisar antes do PR": a IA lê o que a branch da tarefa muda sobre a de
 * desenvolvimento (a branch deste computador, ainda sem enviar) e os testes
 * de cada repositório rodam aqui, com a branch aberta. Nada vai para o Azure:
 * o resultado fica na tarefa, e a subida confere que ele está aprovado.
 */

export interface CodeReviewHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  timeoutMs?: number;
  /** A revisão terminou: a mudança pode ser conferida (tamanho e quem é afetado). */
  reviewed?(taskId: string): void;
}

export type CodeReviewActions = Pick<MaestroApi, 'requestReview' | 'suggestTestCommands'>;

const TIMEOUT_MS = 15 * 60_000;
const DEFAULT_CREDITS = 50;

export function codeReviewActions(host: CodeReviewHost): CodeReviewActions {
  const { read, write, services } = host;
  const busy = new Set<string>();

  const placesOf = (snapshot: Snapshot, task: Task): Array<{ repository: RepositoryDef; branch: string }> =>
    task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId && candidate.localPath);
      return repository && entry.branch ? [{ repository, branch: entry.branch }] : [];
    });

  /** A revisão em andamento, para a tela dizer em que parte está (e os testes que já responderam). */
  function running(taskId: string, phase: NonNullable<TaskReview['running']>, tests?: TaskReviewTests[]): void {
    write(changeTask(read(), taskId, (task) => ({ ...task, review: { ...task.review, running: phase, ...(tests ? { tests } : {}) } })));
  }

  function save(taskId: string, review: TaskReview, history: string): void {
    const at = host.context().now;
    write(changeTask(read(), taskId, (task) => ({ ...task, review, history: [{ at, text: history }, ...task.history] })));
  }

  /** No mês e na conta da tarefa. */
  function spend(credits: number, taskId: string, snapshot: Snapshot): void {
    if (credits <= 0) return;
    const now = read();
    const counted = { ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(credits) } };
    write(withTaskSpend(counted, taskId, { provider: aiTarget(snapshot), kind: 'review', credits, at: host.context().now }));
  }

  return {
    async suggestTestCommands(repositoryId) {
      const repository = read().repositories.find((candidate) => candidate.id === repositoryId);
      if (!repository?.localPath || !services.repos?.suggestTestCommands) return [];
      return services.repos.suggestTestCommands({ path: repository.localPath }).catch(() => []);
    },

    async requestReview(taskId) {
      const repos = services.repos;
      if (!repos?.reviewCheckout) throw new NotAvailableError('requestReview');
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      const ai = aiOf(services, snapshot)?.service;
      const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
      const places = placesOf(snapshot, task);
      if (places.length === 0) throw new NotAvailableError('requestReview');
      if (busy.has(taskId)) return;
      busy.add(taskId);
      const signal = AbortSignal.timeout(host.timeoutMs ?? TIMEOUT_MS);
      try {
        // Os testes primeiro, no clone da pessoa; depois a IA, numa pasta à parte.
        const tests: TaskReviewTests[] = [];
        // "Primeiro os testes do que mudou": só os ligados aos arquivos mudados, respondendo em minutos; a suíte inteira vem depois.
        const quickOn = quickTestsOn(variableValue(snapshot.variables, 'TESTES_DO_QUE_MUDOU'));
        const quickCommand = variableValue(snapshot.variables, 'TESTES_RAPIDOS_COMANDO');
        const quick = new Map<string, NonNullable<TaskReviewTests['quick']>>();
        if (quickOn && repos.runQuickTests) {
          running(taskId, 'quick');
          for (const { repository, branch } of places) {
            const target = repository.environmentBranches.dev || repository.baseBranch;
            const changed = repos.workingChanges ? (await repos.workingChanges({ path: repository.localPath, branch, base: target, signal }).catch(() => ({ files: [] as string[] }))).files : [];
            if (changed.length === 0) continue;
            const ran = await repos.runQuickTests({ path: repository.localPath, branch, changed, ...(quickCommand ? { quick: quickCommand } : {}), signal });
            quick.set(repository.name, {
              status: ran.status,
              ...(ran.command ? { command: ran.command } : {}),
              ...(ran.targets !== undefined ? { targets: ran.targets } : {}),
              ...(ran.seconds !== undefined ? { seconds: ran.seconds } : {}),
              ...(ran.output && ran.status !== 'passed' ? { output: ran.output } : {}),
              ...(ran.reason ? { reason: ran.reason === 'no-command' ? ('no-related' as const) : ran.reason } : {}),
            });
          }
          // A resposta rápida aparece já, antes da suíte inteira.
          if (quick.size > 0) running(taskId, 'full', [...quick.entries()].map(([repository, each]) => ({ repository, status: 'not-run' as const, quick: each })));
        }
        if (quick.size === 0) running(taskId, 'full');
        for (const { repository, branch } of places) {
          if (!repos.runTests) break;
          const startedAt = Date.now();
          const command = testCommandOf(snapshot, repository);
          const ran = await repos.runTests({ path: repository.localPath, branch, ...(command ? { command } : {}), signal });
          const quickRun = quick.get(repository.name);
          tests.push({ repository: repository.name, ...ran, ...(ran.seconds === undefined && ran.status !== 'not-run' ? { seconds: Math.round((Date.now() - startedAt) / 1000) } : {}), ...(quickRun ? { quick: quickRun } : {}) });
        }
        running(taskId, 'ai', tests);

        let answer: ReviewAnswer | null = null;
        // O código só vai para a IA num sistema em que a pessoa deixou.
        if (ai?.reviewChanges && system?.aiAllowed) {
          const inputs: ReviewInput['repositories'] = [];
          for (const { repository, branch } of places) {
            const target = repository.environmentBranches.dev || repository.baseBranch;
            const checkout = await repos.reviewCheckout({ path: repository.localPath, source: branch, target, signal, local: true });
            inputs.push({ name: repository.name, path: checkout.worktree, branch, target, files: checkout.files, diff: checkout.diff, truncated: checkout.truncated });
          }
          if (inputs.some((each) => each.files.length > 0)) {
            const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
            const summaryNotes = systemSummary(snapshot.brain, system.id);
            const inSummary = new Set(summaryNotes.map((note) => note.id));
            const matching = pickNotes(snapshot.brain, {
              systemId: system.id, systemName: system.name,
              repositoryIds: places.map(({ repository }) => repository.id),
              text: [task.title, task.summary, ...task.acceptance, ...followUps].join('\n'),
              exclude: inSummary,
            });
            answer = await ai.reviewChanges(
              {
                task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
                systemName: system.name,
                environment: t.environment.dev,
                repositories: inputs,
                notes: [...summaryNotes, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
                model: modelFor(snapshot, 'code-reviewer'),
                maxCredits: Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS,
                ...guided(snapshot.settings),
              },
              () => undefined,
              signal,
            );
            spend(answer.credits, taskId, snapshot);
          }
        }

        const status = reviewedStatus(answer?.verdict, tests);
        const failed = tests.filter((each) => each.status === 'failed').map((each) => each.repository);
        const summary = [answer?.summary, failed.length > 0 ? t.codeReview.testsFailed(failed) : tests.some((each) => each.status === 'passed') ? t.codeReview.testsPassed : '']
          .filter(Boolean)
          .join(' ');
        save(
          taskId,
          {
            status,
            at: host.context().now,
            summary: summary || t.codeReview.nothingToRead,
            findings: answer?.findings ?? [],
            tests,
            ...(answer ? { credits: answer.credits, model: answer.model } : {}),
          },
          status === 'approved' ? t.codeReview.history.approved : t.codeReview.history.changes,
        );
      } catch (error) {
        // Parou no meio: a tela deixa de dizer que está rodando.
        write(changeTask(read(), taskId, (task) => ({ ...task, review: { ...task.review, running: undefined } })));
        throw error;
      } finally {
        busy.delete(taskId);
      }
      host.reviewed?.(taskId);
    },
  };
}
