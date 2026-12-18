import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest, RequestBatch } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { variableValue } from '../../domain/connections/variables';
import { jsonIn } from '../../domain/checkin/answers';
import { bigWithoutCard, systemOfSession } from '../../domain/vscode/sessions';
import { storableDraft } from '../../domain/tasks/spoken-cards';
import type { DraftSource, SpokenDraft } from '../../domain/tasks/spoken-cards';
import { withStoryUpdate } from '../../domain/tasks/board-pattern';
import { buildTrail } from '../../domain/tasks/trail';
import { storyFromTrail, storyKey } from '../../domain/tasks/card-story';
import { projectOfCard } from '../../domain/tasks/cards';
import { redactSecrets } from '../../kernel/redact';
import { sessionCard } from '../../presentation/textos-sessoes';
import { t } from '../../presentation/textos';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { aiOf } from '../ai/ai';
import type { SpokenCardsActions } from './spoken-cards';
import type { Services } from '../ports';

/**
 * Cards que chegam prontos (ideias 1, 2 e 12, 17/12). O Maestro prepara
 * sozinho o rascunho dos cards (de um pedido do Teams, de uma sessão grande
 * do VS Code, de uma reunião com transcrição) e põe em "Para aprovar"; e,
 * quando o caminho de uma tarefa anda, propõe "O que foi feito" e "Como está"
 * novos na descrição do card. Nada vai para o Azure sem o "Aprovar".
 */

export interface CardsAheadHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  spoken: SpokenCardsActions;
  /** Liga a sessão do VS Code ao card que nasceu dela. */
  linkSession?(sessionId: string, cardId: number): Promise<void>;
}

export interface CardsAheadActions extends Pick<MaestroApi, 'draftOfRequest'> {
  /** Na conferida: rascunhos novos e cards para pôr em dia. */
  tick(): Promise<void>;
  /** Aprovado em "Para aprovar": os cards do rascunho vão para o Azure. */
  approveDraft(request: { draft: SpokenDraft; source: DraftSource; sourceId: string; id?: string }): Promise<{ created: unknown[]; problem?: string }>;
  /** Aprovado em "Para aprovar": "O que foi feito" e "Como está" novos no card. */
  updateStory(request: { taskId: string; cardId: number; done: string; next: string; progress: number }): Promise<void>;
}

/** Quantos rascunhos por conferida, e por dia: a IA custa, e a fila não pode encher. */
const DRAFTS_PER_TICK = 2;
const DRAFTS_PER_DAY = 10;
/** Pedidos e sessões mais velhos que isso não viram rascunho: já ficaram para trás. */
const FRESH_MS = 3 * 86_400_000;
/** A reunião precisa ter acabado há um tempo (a transcrição demora a sair), e não há muito. */
const MEETING_AFTER_MS = 15 * 60_000;
const MEETING_UNTIL_MS = 24 * 3_600_000;
/** Os cards de uma reunião, no máximo. */
const MEETING_CARDS_MAX = 4;
const TRANSCRIPT_MAX = 24_000;
const AI_TIMEOUT_MS = 60_000;
const SOURCES_KEPT = 300;

/** Um pedido novo, de qualquer tipo, sem o que a fila põe. */
type NewRequest = ChatRequest extends infer R ? (R extends ChatRequest ? Omit<R, 'id' | 'at' | 'status'> : never) : never;
const STORY_KEPT = 200;

export function cardsAheadActions(host: CardsAheadHost): CardsAheadActions {
  const { read, write, services, spoken } = host;
  const now = (): string => host.context().now;
  const newId = (): string => globalThis.crypto.randomUUID();
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  let ticking: Promise<void> | null = null;
  let warnedTranscript = false;

  function queue(request: NewRequest): void {
    const latest = read();
    const made = { ...request, id: newId(), at: now(), status: 'waiting' } as ChatRequest;
    write({ ...latest, chatRequests: keptChatRequests([made, ...(latest.chatRequests ?? [])]) });
  }

  function remember(key: string): void {
    const latest = read();
    write({ ...latest, settings: { ...latest.settings, draftedSources: [key, ...(latest.settings.draftedSources ?? []).filter((each) => each !== key)].slice(0, SOURCES_KEPT) } });
  }

  const draftedToday = (): number => (read().chatRequests ?? []).filter((request) => request.kind === 'card-draft' && request.at.slice(0, 10) === now().slice(0, 10)).length;

  /** Um rascunho pronto em "Para aprovar". Só quando o card iria para o Azure. */
  function offer(draft: SpokenDraft, source: DraftSource, sourceId: string, asked: string): boolean {
    if (draft.goes !== 'azure' || draft.cards.length === 0) return false;
    const batch: RequestBatch = { id: `rascunhos-${now().slice(0, 10)}`, name: t.cardsAhead.batch };
    queue({ kind: 'card-draft', title: draft.cards[0]!.title, source, sourceId, draft: storableDraft({ ...draft, from: source }), asked: asked.slice(0, 600), origin: 'card-drafts', batch });
    return true;
  }

  /** Os candidatos da vez: pedidos do Teams já lidos, sessões grandes sem card e reuniões que acabaram. */
  function candidates(): Array<{ key: string; source: DraftSource; run: () => Promise<number> }> {
    const snapshot = read();
    const done = new Set(snapshot.settings.draftedSources ?? []);
    const waiting = new Set((snapshot.chatRequests ?? []).flatMap((request) => (request.kind === 'card-draft' ? [`${request.source}:${request.sourceId}`] : [])));
    const at = Date.parse(now());
    const list: Array<{ key: string; source: DraftSource; run: () => Promise<number> }> = [];
    const fresh = (key: string): boolean => !done.has(key) && !waiting.has(key);

    for (const item of snapshot.inbox) {
      const key = `teams:${item.id}`;
      if ((item.source !== 'teams' && item.source !== 'email') || !item.suggestion || item.auto || !fresh(key) || at - Date.parse(item.receivedAt) > FRESH_MS) continue;
      const draft = item.suggestion;
      list.push({
        key,
        source: 'teams',
        run: async () => {
          const result = await spoken.understandSpokenCards({
            text: item.text,
            ...((item.systemId ?? draft.systemId) ? { systemId: (item.systemId ?? draft.systemId)! } : {}),
            ready: { title: draft.title, summary: draft.summary, acceptance: draft.acceptance, ...(draft.cardType ? { type: draft.cardType } : {}), facts: [`Pedido de ${item.from ?? 'alguém'} ${item.source === 'email' ? 'por e-mail' : 'no Teams'}${item.chat?.name ? ` (${item.chat.name})` : ''}`] },
            inboxId: item.id,
          });
          return offer({ ...result, inboxId: item.id }, 'teams', item.id, t.cardsAhead.asked.teams(item.from ?? '')) ? 1 : 0;
        },
      });
    }

    for (const session of bigWithoutCard(snapshot.codeSessions)) {
      const key = `vscode:${session.id}`;
      if (!fresh(key) || at - Date.parse(session.lastAt) > FRESH_MS) continue;
      list.push({
        key,
        source: 'vscode',
        run: async () => {
          const card = sessionCard(session);
          const found = systemOfSession(session, read().systems, read().repositories, read().tasks);
          const result = await spoken.understandSpokenCards({
            text: [card.title, card.summary].join('\n'),
            ...(found ? { systemId: found.systemId } : {}),
            ready: card,
            ...(session.maybeRequest ? { inboxId: session.maybeRequest.inboxId } : {}),
          });
          return offer({ ...result, ...(session.maybeRequest ? { inboxId: session.maybeRequest.inboxId } : {}) }, 'vscode', session.id, t.cardsAhead.asked.vscode) ? 1 : 0;
        },
      });
    }

    if (services.calendar?.transcriptOf) {
      for (const meeting of snapshot.meetings?.items ?? []) {
        const key = `meeting:${meeting.id}`;
        const ended = at - Date.parse(meeting.end);
        if (!meeting.joinUrl || meeting.cancelled || meeting.declined || meeting.allDay || ended < MEETING_AFTER_MS || ended > MEETING_UNTIL_MS || !fresh(key)) continue;
        list.push({ key, source: 'meeting', run: () => fromMeeting(meeting.id, meeting.subject, meeting.joinUrl!) });
      }
    }
    return list;
  }

  /** A reunião vira cards (ideia 2): a transcrição, lida pela IA, vira um rascunho por combinado. */
  async function fromMeeting(meetingId: string, subject: string, joinUrl: string): Promise<number> {
    const got = await services.calendar!.transcriptOf!({ joinUrl, signal: AbortSignal.timeout(AI_TIMEOUT_MS) });
    if ('none' in got) {
      if (got.none === 'permission' && !warnedTranscript) {
        warnedTranscript = true;
        const latest = read();
        const calendar = latest.connections.find((connection) => connection.id === 'calendar');
        if (calendar && !calendar.detail?.includes('OnlineMeetingTranscript')) {
          write({ ...latest, connections: latest.connections.map((connection) => (connection.id === 'calendar' ? { ...connection, detail: t.cardsAhead.noTranscript } : connection)) });
        }
      }
      return 0;
    }
    const snapshot = read();
    const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
    const month = monthAllowance(snapshot, new Date(now()));
    if (!ai?.service.assist || month?.over) return 0;
    const me = snapshot.connections.find((connection) => connection.id === 'calendar' || connection.id === 'teams')?.account ?? '';
    const answer = await ai.service.assist(
      { kind: 'meeting-cards', subject: redactSecrets(subject), me, transcript: redactSecrets(got.text.slice(0, TRANSCRIPT_MAX)), today: now().slice(0, 10), model: basicModel(snapshot) },
      AbortSignal.timeout(AI_TIMEOUT_MS),
    );
    if (answer.credits > 0) {
      const latest = read();
      write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'organize', answer.credits, now()));
    }
    const items = readMeetingItems(typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer);
    let made = 0;
    for (const [index, item] of items.slice(0, MEETING_CARDS_MAX).entries()) {
      const result = await spoken.understandSpokenCards({
        text: `${item.title}\n${item.summary}`,
        ready: { title: item.title, summary: item.summary, acceptance: [], facts: [`Combinado na reunião "${subject}"`, ...(item.requester ? [`Quem pediu: ${item.requester}`] : []), ...(item.due ? [`Prazo: ${item.due}`] : []), ...(item.quote ? [`Dito: "${item.quote}"`] : [])] },
      });
      if (offer(result, 'meeting', `${meetingId}#${index}`, t.cardsAhead.asked.meeting(subject))) made++;
    }
    return made;
  }

  /** Rascunhos novos, poucos por vez. */
  async function draftAhead(): Promise<void> {
    const snapshot = read();
    if (snapshot.settings.cardDraftsAhead === false || !orgOf() || !services.azure || !snapshot.features.cardsCreate) return;
    let room = Math.min(DRAFTS_PER_TICK, DRAFTS_PER_DAY - draftedToday());
    for (const candidate of candidates()) {
      if (room <= 0) break;
      // Lembrado antes de tentar: o que falhou não é tentado de novo a cada conferida.
      remember(candidate.key);
      const made = await candidate.run().catch(() => 0);
      room -= Math.max(made, 1);
    }
  }

  /** O card em dia (ideia 12): o caminho andou, "O que foi feito" e "Como está" novos vão para aprovar. */
  function proposeStories(): void {
    const snapshot = read();
    if (!orgOf() || !services.azure?.cardDescription) return;
    const proposed = new Set(snapshot.settings.storyProposed ?? []);
    const at = new Date(now());
    const fresh: string[] = [];
    for (const task of snapshot.tasks) {
      if (task.archivedAt || !task.cardId || !task.card || !projectOfCard(task.card.url)) continue;
      const story = storyFromTrail(buildTrail(task, snapshot, at), t.cardsAhead.story);
      if (!story) continue;
      const key = storyKey(task.id, story);
      if (proposed.has(key)) continue;
      fresh.push(key);
      // A primeira vez que o Maestro olha a tarefa só guarda o momento: propõe quando o caminho andar daqui em diante.
      if (![...proposed].some((each) => each.startsWith(`${task.id}:`))) continue;
      // O que esperava aprovação para este card fica para trás: o novo diz o de agora.
      const latest = read();
      const chatRequests = (latest.chatRequests ?? []).map((request) =>
        request.kind === 'card-story' && request.status === 'waiting' && request.taskId === task.id ? { ...request, status: 'refused' as const, decidedAt: now() } : request,
      );
      write({ ...latest, chatRequests });
      queue({
        kind: 'card-story',
        taskId: task.id,
        cardId: task.cardId,
        title: task.title,
        done: story.done.join(' '),
        next: story.next,
        progress: story.progress,
        asked: t.cardsAhead.storyAsked,
        origin: 'card-story',
        batch: { id: `em-dia-${now().slice(0, 10)}`, name: t.cardsAhead.storyBatch },
      });
    }
    if (fresh.length === 0) return;
    const latest = read();
    write({ ...latest, settings: { ...latest.settings, storyProposed: [...fresh, ...(latest.settings.storyProposed ?? [])].slice(0, STORY_KEPT) } });
  }

  return {
    async tick() {
      if (ticking) return ticking;
      ticking = (async () => {
        proposeStories();
        await draftAhead();
      })().finally(() => {
        ticking = null;
      });
      return ticking;
    },

    async approveDraft(request) {
      const result = await spoken.createSpokenCards({ ...(await spoken.hydrateDraft(request.draft)), ...(request.id ? { requestId: request.id } : {}) });
      const first = result.created.find((each) => each.cardId !== undefined && !each.child);
      if (request.source === 'vscode' && first?.cardId !== undefined) await host.linkSession?.(request.sourceId, first.cardId).catch(() => undefined);
      return result;
    },

    async updateStory(request) {
      const azure = services.azure;
      const org = orgOf();
      if (!azure?.cardDescription || !org) throw new Error(t.spoken.noAzure);
      const now = await azure.cardDescription(org, request.cardId);
      const html = withStoryUpdate(now.html, request);
      if (html) {
        await azure.changeCard(org, request.cardId, [{ op: 'add', path: `/fields/${now.field}`, value: html }], now.rev);
        return;
      }
      // A descrição não está no padrão: o andamento vai como comentário, sem mexer no que a pessoa escreveu.
      const card = await azure.card(org, request.cardId);
      await azure.saveComment(org, card.project, request.cardId, t.cardsAhead.storyComment(request.done, request.next, request.progress));
    },

    async draftOfRequest(requestId) {
      const request = (read().chatRequests ?? []).find((each) => each.id === requestId);
      if (!request || request.kind !== 'card-draft' || request.status !== 'waiting') return null;
      return { ...(await spoken.hydrateDraft(request.draft)), requestId };
    },
  };
}

/** Os combinados da reunião, como a IA respondeu: o que não se entende fica de fora. */
export function readMeetingItems(value: unknown): Array<{ title: string; summary: string; requester?: string; due?: string; quote?: string }> {
  if (!value || typeof value !== 'object') return [];
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const text = (raw: unknown, max: number): string | undefined => (typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, max) : undefined);
  return items.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const entry = raw as Record<string, unknown>;
    const title = text(entry['title'], 160);
    if (!title) return [];
    const requester = text(entry['requester'], 120);
    const due = typeof entry['due'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry['due']) ? entry['due'] : undefined;
    const quote = text(entry['quote'], 300);
    return [{ title, summary: text(entry['summary'], 2000) ?? title, ...(requester ? { requester } : {}), ...(due ? { due } : {}), ...(quote ? { quote } : {}) }];
  });
}
