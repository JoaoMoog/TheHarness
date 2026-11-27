import type { HarnessApi, Snapshot } from '../api';
import type { ConversationChange, Turn } from '../domain';
import { rulesRead, withoutAi } from '../rules/conversation';
import {
  acceptChange,
  answerCurrent,
  applyUpdates,
  askNext,
  canUndoChange,
  closeConversation,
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

/** Reads one answer with the AI (B5): what the person said, as changes. Absent while there is no AI to read it. */
export type AnswerReader = (turn: Turn, snapshot: Snapshot) => Promise<void>;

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
  /** The AI's reading of an answer, when there is an AI; it waits its turn and then applies what it understood. */
  readWithAi?: (turnId: string) => boolean;
  /** Waits for the answers still being read, at most this long. */
  readingsDone?: (ms: number) => Promise<void>;
}

/** Fifteen minutes with nothing said: the Conversa ends by itself. */
const IDLE_MS = 15 * 60_000;
/** "Encerrar" gives the answers still being read this long. */
const LAST_READING_MS = 60_000;

export function conversationActions(host: ConversationHost): ConversationActions {
  const { read, write } = host;
  let idle: ReturnType<typeof setTimeout> | undefined;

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
    await host.readingsDone?.(LAST_READING_MS).catch(() => undefined);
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
        if (host.readWithAi?.(turn.id)) {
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
    },
  };
}
