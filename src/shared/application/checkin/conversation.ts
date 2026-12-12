import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { ConversationChange } from '../../domain/model';
import { aiPaused } from '../../domain/tasks/auto';
import { conversationInputOf, readConversationAnswer, rulesRead, withoutAi } from '../../domain/checkin/conversation';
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
} from '../../domain/checkin/conversation-state';
import { markReminded, snoozeDayLog } from '../../domain/checkin/day-log';
import type { ChangeContext } from '../../domain/tasks/transitions';
import type { Services } from '../ports';
import { aiOf } from '../ai/ai';

/**
 * A Conversa, do jeito que as telas a usam. A pessoa abre; o app faz uma
 * pergunta por vez; cada resposta é entendida pelas regras ("sim", "não",
 * "nada") e, quando precisa de mais, pela IA. Toda mudança aparece com
 * "Desfazer" enquanto a Conversa está aberta; o que foi dito sobre onde a
 * pessoa parou chega aos cards quando ela termina.
 */

export type ConversationActions = Pick<
  MaestroApi,
  'startConversation' | 'answerConversation' | 'skipQuestion' | 'undoConversationChange' | 'acceptConversationChange' | 'endConversation' | 'dayLogReminded' | 'snoozeDayLog'
> & {
  dispose(): void;
};

export interface ConversationHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** O que espera pelos cards vai agora: uma movimentação para "em andamento", os comentários retidos até o fim. */
  sendToCards(): void;
  /** Um pedido dito na Conversa foi para a Caixa de entrada: o Automático o pega, quando está ligado. */
  received(inboxId: string): void;
  /** Põe de volta na Caixa de entrada um pedido que já virou tarefa (o "Desfazer" do Automático). */
  undoTask(taskId: string): Promise<void>;
  /** Desfaz a movimentação de um card no Azure ("Desfazer" no card). */
  undoCardMove(taskId: string): Promise<void>;
}

/** Quinze minutos sem nada dito: a Conversa termina sozinha. */
const IDLE_MS = 15 * 60_000;
/** "Encerrar" dá este tempo às respostas que ainda estão sendo lidas. */
const LAST_READING_MS = 60_000;
/** Uma resposta lida pela IA, no máximo por este tempo. */
const READING_MS = 90_000;

export function conversationActions(host: ConversationHost): ConversationActions {
  const { read, write, services } = host;
  let idle: ReturnType<typeof setTimeout> | undefined;

  /* ----------------------------------------- a IA lê as respostas abertas */

  /** Respostas esperando a IA, na ordem em que foram dadas: uma é lida por vez. */
  const line: string[] = [];
  let reading: Promise<void> | null = null;
  let stopReading: AbortController | null = null;

  /** A IA em uso está conectada, responde, e o serviço sabe ler uma Conversa. */
  const aiReady = (snapshot: Snapshot): boolean => Boolean(aiOf(services, snapshot)?.service.interpretAnswer) && snapshot.features.organize && !aiPaused(snapshot);

  /** Põe uma resposta na fila da IA; false quando não há IA para lê-la. */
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

  /** Sem a IA, afinal (ela falhou, ou foi parada): as regras ficam com o que conseguem e oferecem o resto. */
  function byRules(snapshot: Snapshot, turnId: string, context: ChangeContext): Snapshot {
    const turn = snapshot.conversation?.turns.find((each) => each.id === turnId);
    if (!turn?.answer) return snapshot;
    const without = withoutAi(turn.question, turn.answer.text, snapshot.focus?.taskId);
    let next = applyUpdates(snapshot, turnId, without.apply, 'rules', context);
    if (without.offer) next = applyUpdates(next, turnId, [without.offer], 'rules', context, { propose: true });
    return setReading(next, turnId, 'failed');
  }

  async function readOne(turnId: string): Promise<void> {
    const before = read();
    const conversation = before.conversation;
    const turn = conversation?.turns.find((each) => each.id === turnId);
    const ai = aiOf(services, before)?.service;
    if (!conversation || conversation.endedAt || !turn?.answer || !ai?.interpretAnswer) return;
    write(setReading(before, turnId, 'reading'));
    // O que as regras já fizeram com esta resposta, para a IA não fazer de novo.
    const done = conversation.changes.filter((change) => change.turnId === turnId && change.state === 'applied').map((change) => JSON.stringify(change.update));
    const controller = new AbortController();
    stopReading = controller;
    try {
      const input = conversationInputOf(read(), turn, new Date(host.context().now), done);
      const answered = await ai.interpretAnswer(input, AbortSignal.any([controller.signal, AbortSignal.timeout(READING_MS)]));
      const context = host.context();
      let latest = read();
      // Os créditos contam no mês e na Conversa, nunca no dia do Automático.
      if (answered.credits > 0) latest = withOutsideSpend(addConversationCredits({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answered.credits) } }, answered.credits), 'checkin', answered.credits, context.now);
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
      // Parado pelo "Encerrar", sem resposta a tempo, ou problema na conexão: as regras ficam com o que conseguem.
      settle(before, byRules(read(), turnId, host.context()));
    } finally {
      if (stopReading === controller) stopReading = null;
    }
  }

  /** "Encerrar" espera as respostas ainda em leitura, no máximo este tempo; depois, o que sobrou é lido pelas regras. */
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

  /** Os pedidos que uma mudança acabou de pôr na Caixa de entrada: o Automático os pega. */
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
    async startConversation(options) {
      const before = read();
      const day = options?.day === true;
      if (before.conversation && !before.conversation.endedAt) {
        // Um check-in já aberto: "Registrar o dia" põe "O que você fez hoje?" logo depois da pergunta da tela.
        if (day) write(openConversation(before, host.context(), { day }));
        touch();
        return;
      }
      write(openConversation(before, host.context(), { day }));
      touch();
      // O modelo de voz carrega antes: a primeira resposta vem mais rápido.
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
        // Com uma IA, ela lê a resposta na vez dela; sem nenhuma, as regras ficam com o que conseguem e oferecem o resto.
        if (readWithAi(turn.id)) {
          settle(before, askNext(read(), host.context()));
          return;
        }
        next = read();
        const without = withoutAi(turn.question, turn.answer?.text ?? text, next.focus?.taskId);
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
      // Um pedido que já virou tarefa volta primeiro para a Caixa de entrada, e depois sai.
      if (undo.kind === 'request') {
        const task = read().tasks.find((each) => each.origin?.request.id === undo.inboxId);
        if (task) await host.undoTask(task.id);
      }
      // Um card já movido no Azure: a movimentação é desfeita lá também.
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

    async dayLogReminded() {
      write(markReminded(read(), new Date(host.context().now)));
    },

    async snoozeDayLog(minutes) {
      write(snoozeDayLog(read(), new Date(host.context().now), minutes));
    },

    dispose() {
      clearTimeout(idle);
      line.length = 0;
      stopReading?.abort();
    },
  };
}
