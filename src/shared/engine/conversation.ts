import type { HarnessApi, Snapshot } from '../api';
import type { ConversationChange } from '../domain';
import { aiPaused } from '../rules/auto';
import { conversationInputOf, readConversationAnswer, rulesRead, withoutAi } from '../rules/conversation';
import {
  acceptChange,
  addConversationCredits,
  answerCurrent,
  applyUpdates,
  askNext,
  canUndoChange,
  closeConversation,
  followUp,
  openConversation,
  setReading,
  skipCurrent,
  undoChange,
} from '../state/conversation';
import type { ChangeContext } from '../state/transitions';
import type { Services } from './services';

/**
 * The Conversa, as the screens use it. The person opens it; the app asks one
 * question at a time; each answer is understood by the rules ("sim", "não",
 * "nada") and, when it takes more, by the AI. Every change shows with
 * "Desfazer" while the Conversa is open; what was said about where the person
 * stopped reaches the cards when it ends.
 */

export type ConversationActions = Pick<
  HarnessApi,
  'startConversation' | 'answerConversation' | 'skipQuestion' | 'undoConversationChange' | 'acceptConversationChange' | 'endConversation'
> & {
  dispose(): void;
};

export interface ConversationHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Whatever waits for the cards goes now: a move to "em andamento", the comments held until the end. */
  sendToCards(): void;
  /** A request said in the Conversa went to the inbox: Automático takes it, when it is on. */
  received(inboxId: string): void;
  /** Puts back in the inbox a request that already became a task (Automático's "Desfazer"). */
  undoTask(taskId: string): Promise<void>;
  /** Takes back a card's move in Azure ("Desfazer" on the card). */
  undoCardMove(taskId: string): Promise<void>;
}

/** Fifteen minutes with nothing said: the Conversa ends by itself. */
const IDLE_MS = 15 * 60_000;
/** "Encerrar" gives the answers still being read this long. */
const LAST_READING_MS = 60_000;
/** One answer read by the AI, at most this long. */
const READING_MS = 90_000;

export function conversationActions(host: ConversationHost): ConversationActions {
  const { read, write, services } = host;
  let idle: ReturnType<typeof setTimeout> | undefined;

  /* -------------------------------------------- the AI reads open answers */

  /** Answers waiting for the AI, in the order they were given: one is read at a time. */
  const line: string[] = [];
  let reading: Promise<void> | null = null;
  let stopReading: AbortController | null = null;

  /** The GitHub Copilot is connected, answers, and the service can read a Conversa. */
  const aiReady = (snapshot: Snapshot): boolean => Boolean(services.ai?.interpretAnswer) && snapshot.features.organize && !aiPaused(snapshot);

  /** Puts an answer in line for the AI; false when there is no AI to read it. */
  function readWithAi(turnId: string): boolean {
    if (!aiReady(read())) return false;
    line.push(turnId);
    reading ??= (async () => {
      while (line.length > 0) await readOne(line.shift() as string);
    })().finally(() => {
      reading = null;
    });
    return true;
  }

  /** Without the AI after all (it failed, or it was stopped): the rules keep what they can and offer the rest. */
  function byRules(snapshot: Snapshot, turnId: string, context: ChangeContext): Snapshot {
    const turn = snapshot.conversation?.turns.find((each) => each.id === turnId);
    if (!turn?.answer) return snapshot;
    const without = withoutAi(turn.question, turn.answer.text);
    let next = applyUpdates(snapshot, turnId, without.apply, 'rules', context);
    if (without.offer) next = applyUpdates(next, turnId, [without.offer], 'rules', context, { propose: true });
    return setReading(next, turnId, 'failed');
  }

  async function readOne(turnId: string): Promise<void> {
    const before = read();
    const conversation = before.conversation;
    const turn = conversation?.turns.find((each) => each.id === turnId);
    if (!conversation || conversation.endedAt || !turn?.answer || !services.ai?.interpretAnswer) return;
    write(setReading(before, turnId, 'reading'));
    // What the rules already did with this answer, so the AI does not do it twice.
    const done = conversation.changes.filter((change) => change.turnId === turnId && change.state === 'applied').map((change) => JSON.stringify(change.update));
    const controller = new AbortController();
    stopReading = controller;
    try {
      const input = conversationInputOf(read(), turn, new Date(host.context().now), done);
      const answered = await services.ai.interpretAnswer(input, AbortSignal.any([controller.signal, AbortSignal.timeout(READING_MS)]));
      const context = host.context();
      let latest = read();
      // The credits count in the month and in the Conversa, never in Automático's day.
      if (answered.credits > 0) latest = addConversationCredits({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answered.credits) } }, answered.credits);
      const open = latest.tasks.filter((task) => task.stage !== 'done');
      const understood = readConversationAnswer(answered.answer, {
        taskIds: new Set(open.map((task) => task.id)),
        pendingIds: new Set(latest.pending.filter((item) => !item.doneAt).map((item) => item.id)),
        systemIds: new Set(latest.systems.map((system) => system.id)),
      });
      let next = applyUpdates(latest, turnId, understood.updates, 'ai', context);
      next = setReading(next, turnId, 'done', understood.heard || undefined);
      if (understood.ask) next = followUp(next, turnId, understood.ask, context);
      settle(before, askNext(next, context));
    } catch {
      // Stopped by "Encerrar", no answer in time, or the connection's trouble: the rules keep what they can.
      settle(before, byRules(read(), turnId, host.context()));
    } finally {
      if (stopReading === controller) stopReading = null;
    }
  }

  /** "Encerrar" waits for the answers still being read, at most this long; then what is left is read by the rules. */
  async function readingsDone(ms: number): Promise<void> {
    if (!reading) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([reading, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
    clearTimeout(timer);
    const left = [...line];
    line.length = 0;
    stopReading?.abort();
    await reading?.catch(() => undefined);
    let next = read();
    for (const turnId of left) next = byRules(next, turnId, host.context());
    write(next);
  }

  function touch(): void {
    clearTimeout(idle);
    idle = setTimeout(() => void end(), IDLE_MS);
    (idle as { unref?: () => void }).unref?.();
  }

  /** The requests a change just put in the inbox: Automático takes them. */
  function newRequests(before: readonly ConversationChange[], after: Snapshot): string[] {
    const known = new Set(before.filter((change) => change.state === 'applied' || change.state === 'accepted').map((change) => change.id));
    return (after.conversation?.changes ?? [])
      .filter((change) => !known.has(change.id) && (change.state === 'applied' || change.state === 'accepted') && change.undo?.kind === 'request')
      .flatMap((change) => (change.undo?.kind === 'request' ? [change.undo.inboxId] : []));
  }

  function settle(before: Snapshot, after: Snapshot): void {
    write(after);
    for (const inboxId of newRequests(before.conversation?.changes ?? [], after)) host.received(inboxId);
    host.sendToCards();
  }

  async function end(): Promise<void> {
    clearTimeout(idle);
    const open = read().conversation;
    if (!open || open.endedAt) return;
    await readingsDone(LAST_READING_MS).catch(() => undefined);
    const closed = closeConversation(read(), host.context());
    write(closed);
    host.sendToCards();
    host.services.voice?.release();
  }

  return {
    async startConversation() {
      const before = read();
      if (before.conversation && !before.conversation.endedAt) {
        touch();
        return;
      }
      write(openConversation(before, host.context()));
      touch();
      // The voice's model loads ahead: the first answer comes faster.
      void host.services.voice?.warm(new AbortController().signal).catch(() => undefined);
    },

    async answerConversation(text, by) {
      const before = read();
      const context = host.context();
      const answered = answerCurrent(before, text, by, context);
      const turn = answered.turn;
      if (!turn) return;
      touch();
      const rules = rulesRead(turn.question, turn.answer?.text ?? text);
      let next = applyUpdates(answered.snapshot, turn.id, rules.updates, 'rules', context);
      if (!rules.ai) {
        next = setReading(next, turn.id, 'rules');
      } else {
        next = setReading(next, turn.id, 'waiting');
        write(next);
        // With an AI, it reads the answer in its turn; without one, the rules keep what they can and offer the rest.
        if (readWithAi(turn.id)) {
          settle(before, askNext(read(), host.context()));
          return;
        }
        next = read();
        const without = withoutAi(turn.question, turn.answer?.text ?? text);
        next = applyUpdates(next, turn.id, without.apply, 'rules', context);
        if (without.offer) next = applyUpdates(next, turn.id, [without.offer], 'rules', context, { propose: true });
        next = setReading(next, turn.id, 'no-ai');
      }
      settle(before, askNext(next, host.context()));
    },

    async skipQuestion() {
      write(skipCurrent(read(), host.context()));
      touch();
    },

    async undoConversationChange(changeId) {
      const change = read().conversation?.changes.find((each) => each.id === changeId);
      if (!change?.undo || !canUndoChange(read(), changeId)) return;
      touch();
      const undo = change.undo;
      // A request that already became a task goes back to the inbox first, then away.
      if (undo.kind === 'request') {
        const task = read().tasks.find((each) => each.origin?.request.id === undo.inboxId);
        if (task) await host.undoTask(task.id);
      }
      // A card already moved in Azure: its move is taken back there too.
      const movedInAzure = undo.kind === 'focus' && undo.cardMoved ? read().tasks.find((each) => each.id === undo.taskId)?.board?.moved : undefined;
      write(undoChange(read(), changeId, host.context()));
      if (movedInAzure && undo.kind === 'focus') await host.undoCardMove(undo.taskId);
      host.sendToCards();
    },

    async acceptConversationChange(changeId) {
      const before = read();
      touch();
      settle(before, acceptChange(before, changeId, host.context()));
    },

    endConversation: end,

    dispose() {
      clearTimeout(idle);
      line.length = 0;
      stopReading?.abort();
    },
  };
}
