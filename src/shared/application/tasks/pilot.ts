import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest, ChatRequestDraft, RequestBatch } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { knownChatWith, messageFor } from '../../domain/chat/intent';
import type { Task } from '../../domain/model';
import type { TeamsBatch } from '../../domain/tasks/teams';
import type { HomologFix, ReplyVerdict, TaskPilot } from '../../domain/tasks/pilot';
import {
  DIGEST_EVERY_MS,
  approvalDigest,
  briefingOf,
  digestCode,
  followUpComment,
  newAcceptance,
  pendingNudge,
  readApprovalReply,
  replyVerdict,
  reviewerFor,
  myNameOf,
  stalePullRequests,
  taskToldTo,
  taskWaitingFor,
} from '../../domain/tasks/pilot';
import { taskFiles } from '../../domain/delivery/hotspots';
import { changeTask, connectionOf } from '../../domain/connections/connected-state';
import { addInboxItem } from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { basicModel } from '../../domain/tasks/teams';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';
import { aiOf } from '../ai/ai';

/**
 * O piloto do card (18/12): um agente por card que deixa a próxima etapa pronta.
 * Lê o Teams (respostas da pendência, recados de quem pediu, a resposta ao
 * aviso de que subiu, as respostas ao resumo do "Para aprovar"), prepara o
 * conserto da homologação reprovada, propõe as cobranças e os lembretes, e
 * guarda os costumes do rascunho. Tudo o que sai do Maestro vira pedido em
 * "Para aprovar"; a única exceção é o resumo do "Para aprovar" que a pessoa
 * ligou para a conversa dela mesma no Teams (ideia 10).
 */

export interface PilotHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** O "Aprovar" e o "Recusar" de "Para aprovar", como na tela. */
  approve(requestId: string): Promise<void>;
  refuse(requestId: string): Promise<void>;
  /** Abre o código da tarefa no editor (o VS Code, quando há). */
  openEditor?(taskId: string): Promise<'vscode' | 'folder' | 'none'>;
  /** "Pode começar": o agente parte, quando a pendência era do "Resolver com o agente". */
  startSolve?(taskId: string): Promise<void>;
}

export type PilotApi = Pick<
  MaestroApi,
  'pilotBriefing' | 'pilotUseAnswer' | 'proposeHomologFix' | 'pilotRedo' | 'pilotHandled' | 'pilotDependency' | 'forgetDraftHabit' | 'setTeamsApprovals' | 'sendApprovalsNow'
>;

export interface PilotActions extends PilotApi {
  /** Na conferida: cobranças, lembretes do PR, o conserto da homologação e o resumo do "Para aprovar". */
  tick(): Promise<void>;
  /**
   * Uma mensagem do Teams antes de virar pedido: a resposta da pendência (ideia 4) ou a resposta de quem pediu
   * ao aviso de que subiu (ideia 7). `true`: era isso, e não vira pedido novo.
   */
  teamsReceived(batch: TeamsBatch): Promise<boolean>;
  /** Ideia 3: um recado novo sobre uma tarefa que já tem card vira atualização do card, em "Para aprovar". */
  followUp(taskId: string, batch: Pick<TeamsBatch, 'from' | 'text' | 'messageIds'>): Promise<void>;
}

const AI_TIMEOUT_MS = 30_000;

export function pilotActions(host: PilotHost): PilotActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const newId = (): string => globalThis.crypto.randomUUID();
  const on = (): boolean => read().settings.pilot !== false;
  let ticking: Promise<void> | null = null;
  const preparing = new Set<string>();

  function queue(drafts: ChatRequestDraft[], asked: string, batch?: RequestBatch): ChatRequest[] {
    const at = now();
    const made: ChatRequest[] = drafts.map((draft) => ({ ...draft, id: newId(), at, asked: asked.slice(0, 600), status: 'waiting', origin: 'card-pilot', ...(batch ? { batch } : {}) }));
    if (made.length === 0) return made;
    const latest = read();
    write({ ...latest, chatRequests: keptChatRequests([...made, ...(latest.chatRequests ?? [])]) });
    return made;
  }

  function setPilot(taskId: string, change: (pilot: TaskPilot, task: Task) => TaskPilot, history?: string): void {
    write(
      changeTask(read(), taskId, (task) => {
        const next = change(task.pilot ?? {}, task);
        const { pilot: _drop, ...rest } = task;
        return {
          ...(Object.keys(next).length > 0 ? { ...rest, pilot: next } : rest),
          ...(history ? { history: [{ at: now(), text: history }, ...task.history] } : {}),
        } as Task;
      }),
    );
  }

  const nudged = (pilot: TaskPilot, key: string): TaskPilot => ({ ...pilot, nudged: [key, ...(pilot.nudged ?? [])].slice(0, 60) });

  /** Pergunta curta à IA sobre o card e uma mensagem. `null`: sem IA, sem créditos ou sem resposta. */
  async function askAi(task: Task, purpose: 'follow-up' | 'reply' | 'homolog-fix', message: { from: string; text: string }): Promise<{ fits: boolean; verdict: ReplyVerdict; why: string; acceptance: string[]; plan: string[] } | null> {
    const snapshot = read();
    const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
    if (!ai?.service.assist) return null;
    const files = purpose === 'homolog-fix' ? taskFiles(task).slice(0, 10).map((file) => `${file.repository ? `${file.repository}:` : ''}${file.path}`) : [];
    try {
      const answer = await ai.service.assist(
        {
          kind: 'card-pilot',
          purpose,
          task: { title: redactSecrets(task.title), summary: redactSecrets(task.summary.slice(0, 2000)), acceptance: task.acceptance.map((line) => redactSecrets(line)) },
          message: { from: message.from, text: redactSecrets(message.text.slice(0, 3000)) },
          ...(files.length > 0 ? { files } : {}),
          model: basicModel(snapshot),
        },
        AbortSignal.timeout(AI_TIMEOUT_MS),
      );
      if (answer.credits > 0) {
        const latest = read();
        write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'organize', answer.credits, now()));
      }
      const raw = typeof answer.answer === 'string' ? JSON.parse(answer.answer) : answer.answer;
      if (!raw || typeof raw !== 'object') return null;
      const value = raw as Record<string, unknown>;
      const lines = (key: string, max: number): string[] => (Array.isArray(value[key]) ? (value[key] as unknown[]).filter((line): line is string => typeof line === 'string' && line.trim().length > 0).map((line) => line.trim().slice(0, 300)).slice(0, max) : []);
      const verdict = value['verdict'] === 'ok' || value['verdict'] === 'not-ok' ? value['verdict'] : 'unclear';
      return { fits: value['fits'] !== false, verdict, why: typeof value['why'] === 'string' ? value['why'].slice(0, 600) : '', acceptance: lines('acceptance', 5), plan: lines('plan', 6) };
    } catch {
      return null;
    }
  }

  /* ---------------------------------------------- 4 e 6: cobranças e lembretes */

  function proposeNudges(): void {
    const snapshot = read();
    const at = new Date(now());
    for (const task of snapshot.tasks) {
      if (task.archivedAt || task.stage === 'done') continue;
      const pending = pendingNudge(task, at);
      if (pending) {
        const chat = knownChatWith(read(), pending.who);
        // Sem conversa conhecida com a pessoa, nada a propor: a cobrança copiada continua no "Esperando alguém".
        if (chat) {
          const ref = task.cardId !== undefined ? `#${task.cardId}` : task.title;
          queue([{ kind: 'teams-message', to: chat.name, chatId: chat.chatId, text: messageFor(pending.who, t.pilot.nudgePending(ref, pending.what)) }], t.pilot.nudgePendingAsked(pending.who, ref), { id: `piloto-cobrar-${task.id}`, name: t.pilot.batchName(ref) });
        }
        setPilot(task.id, (pilot) => nudged(pilot, pending.key));
      }
      for (const pr of stalePullRequests(task, at)) {
        const reviewer = task.wantedReviewers?.[0] ?? reviewerFor({ ...task, wantedReviewers: [] }, read().hotspots ?? [], myNameOf(read()))?.name;
        const chat = reviewer ? knownChatWith(read(), reviewer) : undefined;
        if (reviewer && chat) {
          const ref = task.cardId !== undefined ? `#${task.cardId}` : task.title;
          queue([{ kind: 'teams-message', to: chat.name, chatId: chat.chatId, text: messageFor(reviewer, t.pilot.nudgeReview(pr.id, pr.repository, ref)) }], t.pilot.nudgeReviewAsked(reviewer, pr.id), { id: `piloto-revisao-${task.id}`, name: t.pilot.batchName(ref) });
        }
        setPilot(task.id, (pilot) => nudged(pilot, pr.key));
      }
    }
  }

  /* ---------------------------------------------- 5: homologação reprovada */

  /** O que quem testou disse na reprovação: as notas do grupo que reprovam, ou o que veio de volta no card. */
  function rejectionOf(task: Task): { of: string; from: string; text: string } | null {
    if (task.clientValidation !== 'rejected' && task.homologPost?.status !== 'rejected') return null;
    const of = task.homologPost?.decidedAt ?? task.clientValidationSince ?? task.lastActivityAt;
    const notes = (task.homologPost?.notes ?? []).filter((note) => note.verdict === 'rejected' || note.verdict === 'note');
    const text = notes.map((note) => note.text).filter(Boolean).join('\n').slice(0, 3000);
    const from = task.homologPost?.decidedBy ?? notes[0]?.from ?? task.requestedBy ?? t.pilot.someone;
    return { of, from, text: text || t.pilot.noNotes };
  }

  async function prepareHomologFix(task: Task): Promise<void> {
    const rejection = rejectionOf(task);
    if (!rejection || task.pilot?.homologFix?.of === rejection.of || preparing.has(task.id)) return;
    preparing.add(task.id);
    try {
      const at = now();
      setPilot(task.id, (pilot) => ({ ...pilot, homologFix: { of: rejection.of, status: 'writing', at, why: '', plan: [], files: [], by: 'rules' } }));
      const answer = await askAi(task, 'homolog-fix', { from: rejection.from, text: rejection.text });
      const files = taskFiles(task).slice(0, 6).map((file) => `${file.repository ? `${file.repository}:` : ''}${file.path}`);
      const fix: HomologFix = answer && answer.plan.length > 0
        ? { of: rejection.of, status: 'ready', at: now(), why: answer.why || t.pilot.fixWhy(rejection.from, rejection.text), plan: answer.plan, files, by: 'ai' }
        : { of: rejection.of, status: 'ready', at: now(), why: t.pilot.fixWhy(rejection.from, rejection.text), plan: t.pilot.fixPlan(files[0]), files, by: 'rules' };
      setPilot(task.id, (pilot) => ({ ...pilot, homologFix: fix }), t.pilot.history.fixReady);
    } finally {
      preparing.delete(task.id);
    }
  }

  /* ---------------------------------------------- 10: aprovar pelo Teams */

  /** Uma linha curta de cada pedido, para o resumo. */
  function labelOf(request: ChatRequest): string {
    const where = 'taskId' in request ? read().tasks.find((task) => task.id === request.taskId) : undefined;
    const ref = 'cardId' in request && typeof request.cardId === 'number' ? `#${request.cardId}` : where?.cardId !== undefined ? `#${where.cardId}` : '';
    const what = t.pilot.digestKind[request.kind];
    const title = 'title' in request && request.title ? request.title : where?.title ?? ('to' in request ? request.to : '');
    return [what, ref, title].filter(Boolean).join(' · ').slice(0, 160);
  }

  async function readApprovalReplies(): Promise<void> {
    const config = read().settings.teamsApprovals;
    const teams = services.teams;
    if (!config?.last || !teams?.myMessagesSince) return;
    const replies = await teams.myMessagesSince({ chatId: config.chatId, since: config.last.at }).catch(() => []);
    const seen = new Set(config.read ?? []);
    for (const reply of replies) {
      if (seen.has(reply.id)) continue;
      seen.add(reply.id);
      const ids = config.last.ids;
      const decided = readApprovalReply(reply.text, ids.length);
      if (!decided) continue;
      for (const number of decided.approve) {
        const id = ids[number - 1];
        if (id) await host.approve(id).catch(() => undefined);
      }
      for (const number of decided.refuse) {
        const id = ids[number - 1];
        if (id) await host.refuse(id).catch(() => undefined);
      }
    }
    const latest = read();
    if (latest.settings.teamsApprovals) write({ ...latest, settings: { ...latest.settings, teamsApprovals: { ...latest.settings.teamsApprovals, read: [...seen].slice(-100) } } });
  }

  async function sendDigest(force: boolean): Promise<boolean> {
    const snapshot = read();
    const config = snapshot.settings.teamsApprovals;
    const teams = services.teams;
    if (!config || !teams?.postToChat || connectionOf(snapshot, 'teams')?.status !== 'connected') return false;
    const waiting = (snapshot.chatRequests ?? []).filter((request) => request.status === 'waiting');
    if (waiting.length === 0) return false;
    const fresh = waiting.some((request) => !config.last?.ids.includes(request.id));
    const due = !config.last || Date.parse(now()) - Date.parse(config.last.at) >= DIGEST_EVERY_MS;
    if (!force && (!fresh || !due)) return false;
    const at = now();
    const code = digestCode(at);
    const shown = waiting.slice(0, 20);
    const text = approvalDigest(shown, (id) => labelOf(shown.find((request) => request.id === id)!), code);
    const html = text
      .split('\n')
      .map((line) => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
      .join('<br>');
    const posted = await teams.postToChat({ chatId: config.chatId, html });
    const latest = read();
    if (latest.settings.teamsApprovals) {
      write({ ...latest, settings: { ...latest.settings, teamsApprovals: { ...latest.settings.teamsApprovals, last: { at, code, ids: shown.map((request) => request.id), ...(posted?.messageId ? { messageId: posted.messageId } : {}) } } } });
    }
    return true;
  }

  async function tickOnce(): Promise<void> {
    if (!on()) return;
    proposeNudges();
    for (const task of read().tasks) {
      if (task.archivedAt) continue;
      await prepareHomologFix(task).catch(() => undefined);
    }
    if (connectionOf(read(), 'teams')?.status === 'connected') {
      await readApprovalReplies().catch(() => undefined);
      await sendDigest(false).catch(() => undefined);
    }
  }

  return {
    tick() {
      ticking ??= tickOnce().finally(() => {
        ticking = null;
      });
      return ticking;
    },

    async teamsReceived(batch) {
      if (!on()) return false;
      const snapshot = read();
      if (snapshot.settings.teamsApprovals?.chatId === batch.chatId) return false;
      const at = new Date(batch.at);
      // Ideia 7: a resposta de quem pediu ao aviso de que subiu.
      const told = taskToldTo(snapshot.tasks, batch.from, at);
      if (told) {
        let verdict = replyVerdict(batch.text);
        if (verdict === 'unclear') verdict = (await askAi(told, 'reply', batch))?.verdict ?? 'unclear';
        if (verdict !== 'unclear') {
          setPilot(told.id, (pilot) => ({ ...pilot, reply: { from: batch.from, text: batch.text.slice(0, 2000), at: batch.at, verdict } }), verdict === 'ok' ? t.pilot.history.replyOk(batch.from) : t.pilot.history.replyNotOk(batch.from));
          return true;
        }
      }
      // Ideia 4: a resposta de quem a tarefa esperava.
      const waiting = taskWaitingFor(read().tasks, batch.from);
      if (waiting) {
        setPilot(waiting.id, (pilot) => ({ ...pilot, answer: { from: batch.from, text: batch.text.slice(0, 2000), at: batch.at } }), t.pilot.history.answered(batch.from));
        return true;
      }
      return false;
    },

    async followUp(taskId, batch) {
      if (!on()) return;
      const task = read().tasks.find((each) => each.id === taskId);
      if (!task || task.cardId === undefined || task.stage === 'done') return;
      if (batch.messageIds.some((id) => task.pilot?.followUps?.includes(id))) return;
      setPilot(taskId, (pilot) => ({ ...pilot, followUps: [...batch.messageIds, ...(pilot.followUps ?? [])].slice(0, 100) }));
      const answer = await askAi(task, 'follow-up', batch);
      if (answer && !answer.fits) return;
      const added = newAcceptance(task.acceptance, answer?.acceptance ?? []);
      const ref = `#${task.cardId}`;
      const drafts: ChatRequestDraft[] = [{ kind: 'card-comment', taskId, text: followUpComment(batch.from, batch.text) }];
      if (added.length > 0) drafts.push({ kind: 'card-detail', cardId: task.cardId, title: task.title, summary: task.summary, acceptance: [...task.acceptance, ...added] });
      queue(drafts, t.pilot.followUpAsked(batch.from, ref, added.length), { id: `piloto-recado-${taskId}-${batch.messageIds[0] ?? now()}`, name: t.pilot.followUpBatch(batch.from, ref) });
    },

    async pilotBriefing(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      const text = briefingOf(task, snapshot);
      const editor = host.openEditor ? await host.openEditor(taskId).catch(() => 'none' as const) : 'none';
      return { text, editor };
    },

    async pilotUseAnswer(taskId, use) {
      const task = read().tasks.find((each) => each.id === taskId);
      const answer = task?.pilot?.answer;
      if (!task || !answer) return { started: false };
      setPilot(taskId, (pilot) => {
        const { answer: _answer, ...rest } = pilot;
        return rest;
      });
      if (!use) return { started: false };
      // A pendência acabou: some o "Esperando alguém" e o que faltava no "Resolver com o agente".
      write(
        changeTask(read(), taskId, (current) => {
          const { waitingOn: _waiting, ...rest } = current;
          const solve = current.solve ? { ...current.solve, pending: undefined } : undefined;
          return { ...rest, ...(solve ? { solve } : {}), history: [{ at: now(), text: t.pilot.history.used(answer.from) }, ...current.history] } as Task;
        }),
      );
      if (task.cardId !== undefined) queue([{ kind: 'card-comment', taskId, text: t.pilot.answerComment(answer.from, answer.text) }], t.pilot.answerAsked(answer.from, `#${task.cardId}`));
      const solving = read().tasks.find((each) => each.id === taskId)?.solve?.status === 'waiting';
      if (solving && host.startSolve) {
        await host.startSolve(taskId);
        return { started: true };
      }
      return { started: false };
    },

    async proposeHomologFix(taskId) {
      const task = read().tasks.find((each) => each.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      if (!task.pilot?.homologFix || task.pilot.homologFix.status !== 'ready') await prepareHomologFix(task);
      const fix = read().tasks.find((each) => each.id === taskId)?.pilot?.homologFix;
      if (!fix || fix.status !== 'ready') return { count: 0 };
      if (fix.proposedAt) return { count: 0, waiting: true };
      const ref = task.cardId !== undefined ? `#${task.cardId}` : task.title;
      const summary = [fix.why, '', ...fix.plan.map((step, index) => `${index + 1}. ${step}`)].join('\n');
      const made = queue(
        [{ kind: 'card-new', title: t.pilot.fixTitle(task.title), type: 'Task', summary, acceptance: [t.pilot.fixAcceptance], ...(task.cardId !== undefined ? { parentId: task.cardId, parentTitle: task.title } : {}), ...(task.systemId ? { systemId: task.systemId } : {}) }],
        t.pilot.fixAsked(ref),
        { id: `piloto-conserto-${taskId}-${fix.of}`, name: t.pilot.batchName(ref) },
      );
      setPilot(taskId, (pilot) => (pilot.homologFix ? { ...pilot, homologFix: { ...pilot.homologFix, proposedAt: now() } } : pilot));
      return { count: made.length };
    },

    async pilotRedo(taskId) {
      const task = read().tasks.find((each) => each.id === taskId);
      const reply = task?.pilot?.reply;
      if (!task || !reply) return;
      const ref = task.cardId !== undefined ? `#${task.cardId}` : task.title;
      const changed = addInboxItem(read(), { text: t.pilot.redoText(ref, task.title, reply.from, reply.text), from: reply.from, source: 'teams', ...(task.systemId ? { systemId: task.systemId } : {}) }, host.context());
      write(changed.snapshot);
      setPilot(taskId, (pilot) => (pilot.reply ? { ...pilot, reply: { ...pilot.reply, handledAt: now() } } : pilot), t.pilot.history.redo);
    },

    async pilotHandled(taskId) {
      setPilot(taskId, (pilot) => (pilot.reply ? { ...pilot, reply: { ...pilot.reply, handledAt: now() } } : pilot));
    },

    async pilotDependency(taskId, systemId, action) {
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      const system = snapshot.systems.find((each) => each.id === systemId);
      if (!task || !system) throw new Error('unknown');
      if (action === 'not') {
        setPilot(taskId, (pilot) => ({ ...pilot, notDependsOn: [...new Set([systemId, ...(pilot.notDependsOn ?? [])])].slice(0, 30) }));
        return { count: 0 };
      }
      if (action === 'wait') {
        write(changeTask(read(), taskId, (current) => ({ ...current, waitingOn: { who: system.name, what: t.pilot.dependsWhat(task.title), since: now() }, history: [{ at: now(), text: t.pilot.history.waits(system.name) }, ...current.history] })));
        return { count: 0 };
      }
      const ref = task.cardId !== undefined ? `#${task.cardId}` : task.title;
      const made = queue(
        [{ kind: 'card-new', title: t.pilot.dependsCardTitle(task.title), type: '', summary: t.pilot.dependsCardSummary(ref, task.title, task.summary), acceptance: task.acceptance.slice(0, 3), systemId }],
        t.pilot.dependsAsked(system.name, ref),
        { id: `piloto-outro-time-${taskId}-${systemId}`, name: t.pilot.batchName(ref) },
      );
      write(changeTask(read(), taskId, (current) => ({ ...current, waitingOn: { who: system.name, what: t.pilot.dependsWhat(task.title), since: now() } })));
      return { count: made.length };
    },

    async forgetDraftHabit(id) {
      const snapshot = read();
      write({ ...snapshot, settings: { ...snapshot.settings, draftHabits: (snapshot.settings.draftHabits ?? []).filter((habit) => habit.id !== id) } });
    },

    async setTeamsApprovals(input) {
      const snapshot = read();
      const { teamsApprovals: _drop, ...rest } = snapshot.settings;
      write({ ...snapshot, settings: input ? { ...rest, teamsApprovals: { chatId: input.chatId, chatName: input.chatName.slice(0, 200) } } : rest });
    },

    async sendApprovalsNow() {
      return { sent: await sendDigest(true) };
    },
  };
}
