import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { RepositoryDef, Task } from '../../domain/model';
import { readNextStepAnswer, readTodayPlanAnswer } from '../../domain/ai/assist';
import { freeMinutes } from '../../domain/calendar/calendar';
import { t } from '../../presentation/textos';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { saveStoppedNote } from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import {
  acceptOrderChange,
  addLater,
  chooseToday,
  dropLater,
  finishStep,
  keepOrder,
  readTodayAnswer,
  rulesToday,
  skipToday,
  todayCandidates,
  stepOf,
  stillOn,
  switchThread,
  unpark,
  withStep,
} from '../../domain/control/thread';
import { redactSecrets } from '../../kernel/redact';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';

/**
 * "O fio" (`domain/control/thread`) como ações: guardar onde a pessoa parou e o
 * próximo passo ao trocar de tarefa, voltar para a que ficou, anotar para
 * depois, escolher as tarefas de hoje e decidir quando a ordem muda. A IA
 * (o Copilot da pessoa, o modelo básico) só sugere o texto: a pessoa confere
 * antes de valer, e sem ela nada é inventado. Nada daqui escreve fora do app.
 */

export interface ThreadHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** O "onde parei" foi guardado: o comentário do dia vai para o card, como sempre. */
  sendToCards?(): void;
}

export type ThreadActions = Pick<
  MaestroApi,
  | 'draftThread'
  | 'switchThread'
  | 'setNextStep'
  | 'suggestNextStep'
  | 'finishNextStep'
  | 'unparkTask'
  | 'addLater'
  | 'dropLater'
  | 'suggestTodayPlan'
  | 'chooseToday'
  | 'skipToday'
  | 'acceptOrderChange'
  | 'keepOrder'
  | 'stillOnTask'
>;

/** A pessoa está esperando com o modal aberto. */
const AI_TIMEOUT_MS = 30_000;

export function threadActions(host: ThreadHost): ThreadActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;

  /** Os repositórios da tarefa neste computador, com a branch dela e a de desenvolvimento. */
  function placesOf(snapshot: Snapshot, task: Task): Array<{ repository: RepositoryDef; branch: string; base: string }> {
    return task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId && candidate.localPath);
      const base = repository ? repository.environmentBranches.dev || repository.baseBranch : '';
      return repository && base && entry.branch && entry.branch !== base ? [{ repository, branch: entry.branch, base }] : [];
    });
  }

  /** O que a branch muda, cortado: os arquivos e o diff. Sem cópia neste computador, nada. */
  async function changesOf(snapshot: Snapshot, task: Task): Promise<{ files: string[]; diff: string }> {
    const read = services.repos?.workingChanges?.bind(services.repos);
    if (!read) return { files: [], diff: '' };
    const files: string[] = [];
    let diff = '';
    for (const { repository, branch, base } of placesOf(snapshot, task)) {
      const found = await read({ path: repository.localPath!, branch, base, signal: AbortSignal.timeout(10_000) }).catch(() => ({ files: [], diff: '' }));
      files.push(...found.files.map((file) => `${repository.name}/${file}`));
      diff += found.diff ? `${diff ? '\n' : ''}${found.diff}` : '';
    }
    return { files: files.slice(0, 60), diff: diff.slice(0, 20_000) };
  }

  /** O próximo passo (e onde parou) pela IA; null sem IA, sem orçamento ou se ela não respondeu direito. */
  async function askAi(taskId: string, done?: string): Promise<{ step: string; note?: string } | null> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task || !snapshot.features.ai) return null;
    const ai = aiOf(services, snapshot);
    if (!ai?.service.assist || monthAllowance(snapshot, new Date(now()))?.over) return null;
    const { files, diff } = await changesOf(snapshot, task);
    try {
      const answer = await ai.service.assist(
        {
          kind: 'next-step',
          task: { title: redactSecrets(task.title), summary: redactSecrets(task.summary), acceptance: task.acceptance.map((line) => redactSecrets(line)).slice(0, 12) },
          ...(task.stoppedAt?.note ? { stopped: redactSecrets(task.stoppedAt.note) } : {}),
          ...(done ? { done: redactSecrets(done) } : {}),
          files,
          diff: redactSecrets(diff),
          model: basicModel(snapshot),
        },
        AbortSignal.timeout(AI_TIMEOUT_MS),
      );
      if (answer.credits > 0) {
        const latest = read();
        write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'organize', answer.credits, now()));
      }
      return readNextStepAnswer(answer.answer);
    } catch {
      return null;
    }
  }

  /** Conta o gasto da IA no livro do mês. */
  function spend(credits: number): void {
    if (credits <= 0) return;
    const latest = read();
    write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(credits) } }, 'organize', credits, now()));
  }

  const changeNow = (change: (snapshot: Snapshot, at: Date) => Snapshot): void => write(change(read(), new Date(now())));

  return {
    async draftThread(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      const kept = stepOf(snapshot, taskId)?.text;
      const ai = await askAi(taskId);
      // O que a pessoa já escreveu fica na frente do que a IA sugere.
      const note = ai?.note ?? task?.stoppedAt?.note;
      const step = kept ?? ai?.step;
      return { ...(note ? { note } : {}), ...(step ? { step } : {}), by: ai ? 'ai' : 'rules' };
    },

    async switchThread(input) {
      let next = read();
      const note = input.note?.trim();
      if (note && next.tasks.some((task) => task.id === input.from)) next = saveStoppedNote(next, input.from, note, host.context());
      write(switchThread(next, input, now()));
      if (note) host.sendToCards?.();
    },

    async setNextStep(taskId, text) {
      write(withStep(read(), taskId, text, 'me', now()));
    },

    async suggestNextStep(taskId) {
      const ai = await askAi(taskId);
      if (!ai) return null;
      // A pessoa pode ter escrito um passo enquanto a IA pensava: o dela fica.
      if (stepOf(read(), taskId)?.by === 'me') return stepOf(read(), taskId)?.text ?? null;
      write(withStep(read(), taskId, ai.step, 'ai', now()));
      return ai.step;
    },

    async finishNextStep(taskId) {
      const done = stepOf(read(), taskId)?.text;
      write(finishStep(read(), taskId, now()));
      const ai = await askAi(taskId, done);
      if (!ai || stepOf(read(), taskId)) return null;
      write(withStep(read(), taskId, ai.step, 'ai', now()));
      return ai.step;
    },

    async unparkTask(taskId) {
      write(unpark(read(), taskId));
    },
    async addLater(text, taskId) {
      write(addLater(read(), text, now(), taskId));
    },
    async dropLater(id) {
      write(dropLater(read(), id));
    },
    async suggestTodayPlan() {
      const snapshot = read();
      const at = new Date(now());
      const rules = rulesToday(snapshot, at, (reason) => t.foco.today.reason[reason]);
      const candidates = todayCandidates(snapshot, at);
      if (candidates.length === 0 || !snapshot.features.ai) return rules;
      const ai = aiOf(services, snapshot);
      if (!ai?.service.assist || monthAllowance(snapshot, at)?.over) return rules;
      const free = freeMinutes(snapshot, at);
      const safe = candidates.map((candidate) => ({
        ...candidate,
        title: redactSecrets(candidate.title),
        ...(candidate.stopped ? { stopped: redactSecrets(candidate.stopped) } : {}),
        sessions: candidate.sessions.map((session) => ({
          ...session,
          title: redactSecrets(session.title),
          prompts: session.prompts.map((prompt) => redactSecrets(prompt)),
          commits: session.commits.map((commit) => redactSecrets(commit)),
        })),
      }));
      try {
        const answer = await ai.service.assist(
          {
            kind: 'today-plan',
            candidates: safe,
            today: at.toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
            ...(free !== undefined ? { freeMinutes: free } : {}),
            model: basicModel(snapshot),
          },
          AbortSignal.timeout(AI_TIMEOUT_MS),
        );
        spend(answer.credits);
        return readTodayAnswer(readTodayPlanAnswer(answer.answer), candidates) ?? rules;
      } catch {
        return rules;
      }
    },
    async chooseToday(taskIds, minimal, said) {
      changeNow((snapshot, at) => chooseToday(snapshot, taskIds, minimal, at, said));
    },
    async skipToday() {
      changeNow((snapshot, at) => skipToday(snapshot, at));
    },
    async acceptOrderChange(taskId) {
      changeNow((snapshot, at) => acceptOrderChange(snapshot, taskId, at));
    },
    async keepOrder(taskId) {
      changeNow((snapshot, at) => keepOrder(snapshot, taskId, at));
    },
    async stillOnTask(taskId) {
      write(stillOn(read(), taskId, now()));
    },
  };
}
