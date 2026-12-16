import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { escapeHtml, openChildrenIn } from '../../domain/tasks/cards';
import type { CardState, CardStateResult, CardStatus } from '../../domain/tasks/cards';
import { MAX_DETAILS, forget, mergeChanges, noteOf, notMine, readReorgMemory, remember, saysNotMine, parentChoices, plainAnswer, readReorgAnswer, readReorgOverview, reorgCards, reorgCounts, reorgQuestions, signalsOf, thin } from '../../domain/tasks/reorganize';
import type { ReorgAnswer, ReorgCard, ReorgChange, ReorgHints, ReorgMemory, ReorgRemember, ReorgSession } from '../../domain/tasks/reorganize';
import type { SpokenCreated, SpokenDraft } from '../../domain/tasks/spoken-cards';
import type { ChatRequest, ChatRequestDraft } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { variableValue } from '../../domain/connections/variables';
import { jsonIn } from '../../domain/checkin/answers';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { reorgWords } from '../../presentation/textos-reorganizar';
import { aiOf } from '../ai/ai';
import { cardTypesIn } from './card-types';
import { CardRefusedError } from '../ports';
import type { Services } from '../ports';

/**
 * "Reorganizar o board" (`domain/tasks/reorganize`): o Maestro, como um PO,
 * lê os cards da pessoa no Azure, faz o panorama pelo Copilot dela (o modelo
 * básico) ou pelas regras e pergunta o que está desatualizado. As respostas
 * viram mudanças propostas; elas entram como pedidos "Para aprovar" (um lote
 * só), e só o "Aprovar" da pessoa, ali no modal ou no sino, escreve no Azure.
 */

export interface ReorganizeHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** O card no Azure, para onde ele pode ir e os filhos (só leitura). */
  cardStatus(cardId: number): Promise<CardStatus | null>;
  /** Muda o estado de um card, só se ele ainda estiver na revisão lida. */
  setCardState(cardId: number, state: string, rev: number): Promise<CardStateResult>;
  /** Cria cards no Azure, cada um debaixo do pai escolhido (o mesmo de "Criar card falando"). */
  createSpokenCards(draft: SpokenDraft): Promise<{ created: SpokenCreated[]; problem?: string }>;
  /** Lê os cards de novo. */
  refreshCards(): Promise<void>;
}

/** O que um pedido aprovado chama: a conversa com o Maestro e o sino usam os mesmos. */
export interface ReorganizeWriters {
  applyCardState(cardId: number, to: string): Promise<void>;
  applyCardParent(cardId: number, parentId: number): Promise<void>;
  applyCardDetail(cardId: number, summary: string, acceptance: string[]): Promise<void>;
  applyCardNew(draft: Extract<ChatRequestDraft, { kind: 'card-new' }>): Promise<void>;
}

export type ReorganizeActions = Pick<MaestroApi, 'reorganizeStart' | 'reorganizeAnswer' | 'reorganizeSubmit' | 'reorganizeRemember'>;

/** Quanto a IA pode levar: a pessoa está esperando com o modal aberto. */
const AI_TIMEOUT_MS = 60_000;
/** Quantos cards o panorama lê no Azure, no máximo (na prática todos os da pessoa), e quantos ao mesmo tempo. */
const MAX_CARDS = 300;
const AT_ONCE = 6;
/** Quantos cards vão para a IA no panorama: os que têm o que arrumar primeiro. */
const AI_CARDS = 80;

/** Vários pedidos ao Azure, alguns de cada vez. */
async function inTurns<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await work(items[index]!);
      }
    }),
  );
  return out;
}

const html = (text: string): string =>
  `<div>${text
    .split('\n')
    .map((line) => escapeHtml(line))
    .join('<br>')}</div>`;
const listHtml = (lines: readonly string[]): string => `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`;

export function reorganizeWriters(host: ReorganizeHost): ReorganizeWriters {
  const { read, write, services } = host;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const r = t.reorganize;

  async function statusOf(cardId: number): Promise<CardStatus> {
    const status = await host.cardStatus(cardId);
    if (!status) throw new Error(r.noAzure);
    return status;
  }

  return {
    async applyCardState(cardId, to) {
      const status = await statusOf(cardId);
      if (status.state === to) return;
      if (!status.moves.some((move) => move.name === to)) throw new Error(r.stateGone(to));
      const result = await host.setCardState(cardId, to, status.rev);
      if (result.ok) return;
      throw new Error(result.why === 'changed' ? r.changed : result.why === 'refused' ? redactSecrets(result.said ?? '') || r.changed : r.noAzure);
    },

    async applyCardParent(cardId, parentId) {
      const azure = services.azure;
      const org = orgOf();
      if (!azure || !org) throw new Error(r.noAzure);
      if (!azure.setCardParent) throw new Error(r.noParentLink);
      const status = await statusOf(cardId);
      if (status.parentId === parentId) return;
      try {
        await azure.setCardParent(org, cardId, parentId, status.rev);
      } catch (error) {
        if (error instanceof CardRefusedError) throw new Error(redactSecrets(error.reason));
        throw error;
      }
      void host.refreshCards().catch(() => undefined);
    },

    async applyCardDetail(cardId, summary, acceptance) {
      const azure = services.azure;
      const org = orgOf();
      if (!azure || !org) throw new Error(r.noAzure);
      const status = await statusOf(cardId);
      const known = (await cardTypesIn(read(), services, status.project)).find((type) => type.name.toLowerCase() === status.type.toLowerCase());
      const has = (field: string): boolean => !known || known.fields.includes(field);
      const criteria = acceptance.map((line) => line.trim()).filter(Boolean);
      // Sem o campo de critérios (um Bug), eles vão no fim da descrição.
      const acceptanceField = criteria.length > 0 && has('Microsoft.VSTS.Common.AcceptanceCriteria');
      const body = acceptanceField || criteria.length === 0 ? html(summary) : `${html(summary)}${listHtml(criteria)}`;
      const changes = [
        ...(has('System.Description') ? [{ op: 'add' as const, path: '/fields/System.Description', value: body }] : []),
        ...(known?.fields.includes('Microsoft.VSTS.TCM.ReproSteps') ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.TCM.ReproSteps', value: body }] : []),
        ...(acceptanceField ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value: listHtml(criteria) }] : []),
      ];
      try {
        await azure.changeCard(org, cardId, changes, status.rev);
      } catch (error) {
        if (error instanceof CardRefusedError) throw new Error(redactSecrets(error.reason));
        throw error;
      }
      // A tarefa do card já mostra o texto novo, sem esperar a próxima leitura.
      const snapshot = read();
      write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.cardId === cardId ? { ...task, summary, acceptance: criteria } : task)) });
    },

    async applyCardNew(draft) {
      const parents = draft.parentId !== undefined ? [{ id: draft.parentId, type: '', title: draft.parentTitle ?? '' }] : [];
      const result = await host.createSpokenCards({
        said: draft.title,
        ...(draft.systemId ? { systemId: draft.systemId } : {}),
        cards: [{ id: 'c1', title: draft.title, summary: draft.summary, acceptance: draft.acceptance, type: draft.type, ...(draft.parentId !== undefined ? { parent: { kind: 'card' as const, id: draft.parentId } } : {}) }],
        by: 'kept',
        goes: 'azure',
        types: [],
        parents,
      });
      if (result.created.length === 0) throw new Error(result.problem ?? r.noAzure);
    },
  };
}

/** Uma mudança proposta, como pedido "Para aprovar". */
export function draftOfChange(change: ReorgChange): ChatRequestDraft {
  switch (change.kind) {
    case 'state':
      return { kind: 'card-state', cardId: change.cardId, title: change.title, from: change.from, to: change.to };
    case 'parent':
      return { kind: 'card-parent', cardId: change.cardId, title: change.title, parentId: change.parentId, parentTitle: change.parentTitle };
    case 'detail':
      return { kind: 'card-detail', cardId: change.cardId, title: change.title, summary: change.summary, acceptance: change.acceptance };
    case 'comment':
      return { kind: 'card-comment', taskId: change.taskId, text: change.text };
    case 'new':
      return {
        kind: 'card-new',
        title: change.title,
        type: change.type,
        summary: change.summary,
        acceptance: change.acceptance,
        ...(change.parentId !== undefined ? { parentId: change.parentId } : {}),
        ...(change.parentTitle ? { parentTitle: change.parentTitle } : {}),
        ...(change.systemId ? { systemId: change.systemId } : {}),
      };
  }
}

/** A ordem em que as mudanças vão: primeiro onde cada card fica, depois o texto, os cards novos por último. */
const ORDER: Readonly<Record<ReorgChange['kind'], number>> = { state: 0, parent: 1, detail: 2, comment: 3, new: 4 };

export function reorganizeActions(host: ReorganizeHost & { approve(requestId: string): Promise<void> }): ReorganizeActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const r = t.reorganize;

  /** O gasto da IA, como os outros pedidos curtos. */
  function spent(credits: number): void {
    if (credits <= 0) return;
    const latest = read();
    write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(credits) } }, 'organize', credits, now()));
  }

  function aiNow(snapshot: Snapshot): { ai: ReturnType<typeof aiOf>; why?: 'no-ai' | 'budget' } {
    const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
    const month = monthAllowance(snapshot, new Date(now()));
    if (!ai?.service.assist) return { ai: null, why: 'no-ai' };
    if (month?.over) return { ai: null, why: 'budget' };
    return { ai };
  }

  /** A memória das respostas, como está guardada. */
  const memoryOf = (snapshot: Snapshot): ReorgMemory[] => readReorgMemory(snapshot.settings.reorgMemory);

  /** Guarda (ou esquece) na memória, só neste computador: nada vai para o Azure. */
  function keep(change: (memory: ReorgMemory[]) => ReorgMemory[]): ReorgMemory[] {
    const latest = read();
    const memory = change(memoryOf(latest));
    write({ ...latest, settings: { ...latest.settings, reorgMemory: memory } });
    return memory;
  }

  /** A resposta, com o que ela deixa guardado para a próxima conversa. */
  function remembering(answer: ReorgAnswer, said: string, question: { cardId: number; title: string }): ReorgAnswer {
    let remembered = answer.remembered;
    // Sem a IA, as regras ainda reconhecem o "não sou responsável"; e o que não virou mudança fica como recado.
    if (!remembered && answer.by === 'rules' && said) {
      remembered = saysNotMine(said)
        ? { cardId: question.cardId, title: question.title, kind: 'not-mine', text: said.slice(0, 600) }
        : answer.changes.length === 0 && said.split(' ').length >= 3
          ? { cardId: question.cardId, title: question.title, kind: 'note', text: said.slice(0, 600) }
          : undefined;
    }
    if (!remembered) return answer;
    keep((memory) => remember(memory, [remembered], now()));
    const m = r.memory;
    if (remembered.kind === 'not-mine') return { ...answer, changes: [], reply: answer.by === 'ai' && answer.reply ? answer.reply : m.notMineNoted, remembered };
    return { ...answer, remembered, reply: answer.changes.length === 0 && (answer.by === 'rules' || !answer.reply) ? m.noteNoted : answer.reply };
  }

  return {
    async reorganizeRemember({ add = [], forget: out = [] }) {
      return keep((memory) => {
        let next = memory;
        for (const each of out) next = forget(next, each.cardId, each.kind);
        return add.length > 0 ? remember(next, add as ReorgRemember[], now()) : next;
      });
    },

    async reorganizeStart({ systemId } = {}) {
      const before = read();
      // Todos os cards da pessoa de uma vez, lidos agora do Azure (os abertos, por mais velhos que sejam), e não só o que já estava na tela.
      if (services.azure && before.features.azure && variableValue(before.variables, 'AZURE_DEVOPS_ORG')) await host.refreshCards().catch(() => undefined);
      const snapshot = read();
      const at = now();
      const memory = memoryOf(snapshot);
      const empty = { summary: '', counts: reorgCounts([]), questions: [], at, by: 'rules' as const, memory };
      if (!services.azure || !snapshot.features.azure || !variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG')) return { ...empty, summary: r.offline, offline: true };
      // O que a pessoa disse que não é dela fica de fora do panorama e das perguntas.
      const outside = notMine(memory);
      const mine = reorgCards(snapshot.tasks, new Date(at), systemId);
      const all = mine.filter((card) => !outside.has(card.cardId)).slice(0, MAX_CARDS);
      const skipped = mine.length - mine.filter((card) => !outside.has(card.cardId)).length;
      if (all.length === 0) return { ...empty, summary: skipped > 0 ? `${r.noCards} ${r.memory.skipped(skipped)}` : r.noCards, ...(skipped > 0 ? { skipped } : {}) };

      // O card como está agora no Azure: para onde pode ir e os filhos (o "tudo dentro fechou" só vale com filhos de verdade).
      const statuses = await inTurns(all, (card) => host.cardStatus(card.cardId).catch(() => null));
      const moves = new Map<number, readonly CardState[]>();
      const withChildren = new Set<number>();
      const cards: ReorgCard[] = all.flatMap((card, index) => {
        const status = statuses[index];
        if (!status) return [card];
        // Fechado no Azure enquanto isso: já está em dia.
        if (status.category === 'completed' || status.category === 'removed') return [];
        moves.set(card.cardId, status.moves);
        if (status.children.length > 0) withChildren.add(card.cardId);
        return [{ ...card, state: status.state, category: status.category, openChildren: openChildrenIn(status.children).length }];
      });
      const counts = reorgCounts(cards);

      let hints: ReorgHints = {};
      let summary = '';
      let by: ReorgSession['by'] = 'rules';
      let noAi: ReorgSession['noAi'];
      let credits: number | undefined;
      let model: string | undefined;
      const { ai, why } = aiNow(snapshot);
      if (!ai) noAi = why;
      else {
        const thinOnes = new Set(cards.filter((card) => thin(card)).slice(0, MAX_DETAILS).map((card) => card.cardId));
        // Com muitos cards, a IA lê primeiro os que têm o que arrumar; as perguntas, pelas regras, saem para todos.
        const toFix = new Set(cards.filter((card) => signalsOf(card, withChildren.has(card.cardId)).length > 0).map((card) => card.cardId));
        const forAi = [...cards.filter((card) => toFix.has(card.cardId)), ...cards.filter((card) => !toFix.has(card.cardId))].slice(0, AI_CARDS);
        try {
          const answer = await ai.service.assist!(
            {
              kind: 'reorganize',
              today: at.slice(0, 10),
              total: cards.length,
              cards: forAi.map((card) => {
                const parents = card.path.length === 0 ? parentChoices(card, cards).slice(0, 8) : [];
                return {
                  id: card.cardId,
                  type: card.type,
                  state: card.state,
                  title: redactSecrets(card.title),
                  summary: redactSecrets(card.summary),
                  acceptance: card.acceptance.map((line) => redactSecrets(line)),
                  path: card.path.map((each) => `${each.type} ${each.id} ${redactSecrets(each.title)}`),
                  idleDays: card.idleDays,
                  live: card.live,
                  thin: thinOnes.has(card.cardId),
                  ...(noteOf(memory, card.cardId)?.text ? { note: redactSecrets(noteOf(memory, card.cardId)!.text!) } : {}),
                  ...(parents.length > 0 ? { parents: parents.map((parent) => ({ ...parent, title: redactSecrets(parent.title) })) } : {}),
                };
              }),
              model: basicModel(snapshot),
            },
            AbortSignal.timeout(AI_TIMEOUT_MS),
          );
          spent(answer.credits);
          credits = answer.credits;
          const parsed = readReorgOverview(typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer, cards);
          if (parsed) {
            by = 'ai';
            summary = parsed.summary;
            hints = { details: parsed.details, parents: parsed.parents };
            if (answer.model) model = answer.model;
          } else noAi = 'failed';
        } catch {
          noAi = 'failed';
        }
      }
      const questions = reorgQuestions(cards, moves, reorgWords, hints, (card) => withChildren.has(card.cardId), memory, new Date(at));
      if (!summary) summary = questions.length === 0 ? `${r.overview(counts)} ${r.allGood}` : r.overview(counts);
      if (skipped > 0) summary = `${summary} ${r.memory.skipped(skipped)}`;
      return {
        summary,
        counts,
        questions,
        at,
        by,
        memory,
        ...(skipped > 0 ? { skipped } : {}),
        ...(noAi ? { noAi } : {}),
        ...(credits !== undefined ? { credits } : {}),
        ...(model ? { model } : {}),
      };
    },

    async reorganizeAnswer({ question, said }) {
      const text = said.replace(/\s+/g, ' ').trim().slice(0, 1500);
      const why = question.why;
      const status = await host.cardStatus(question.cardId).catch(() => null);
      const moves = status?.moves ?? [];
      const rules = (): { reply: string; changes: ReorgChange[]; by: 'rules' } => {
        const changes = plainAnswer(question, text, moves, why);
        return { reply: r.noted(changes.length), changes, by: 'rules' };
      };
      if (!text) return { reply: r.noted(0), changes: [], by: 'rules' };
      const snapshot = read();
      const { ai } = aiNow(snapshot);
      if (!ai) return remembering(rules(), text, question);
      const note = noteOf(memoryOf(snapshot), question.cardId)?.text;
      try {
        const task = snapshot.tasks.find((each) => each.id === question.taskId);
        const answer = await ai.service.assist!(
          {
            kind: 'reorganize-answer',
            question: question.ask,
            card: { id: question.cardId, type: question.type, state: status?.state ?? question.state, title: redactSecrets(question.title), summary: redactSecrets(task?.summary ?? '') },
            ...(note ? { note: redactSecrets(note) } : {}),
            moves: moves.map((move) => ({ name: move.name, category: move.category })),
            said: redactSecrets(text),
            model: basicModel(snapshot),
          },
          AbortSignal.timeout(AI_TIMEOUT_MS),
        );
        spent(answer.credits);
        const parsed = readReorgAnswer(typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer, question, moves, why);
        return remembering(parsed ? { ...parsed, reply: parsed.reply || r.noted(parsed.changes.length) } : rules(), text, question);
      } catch {
        return remembering(rules(), text, question);
      }
    },

    async reorganizeSubmit({ changes, apply }) {
      const chosen = mergeChanges(changes).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
      if (chosen.length === 0) return { results: [] };
      const at = now();
      const batch = { id: `reorganizar-${globalThis.crypto.randomUUID()}`, name: r.batchName };
      const requests: ChatRequest[] = chosen.map((change) => ({
        ...draftOfChange(change),
        id: globalThis.crypto.randomUUID(),
        at,
        asked: change.why,
        status: 'waiting',
        origin: 'reorganize',
        batch,
      }));
      const snapshot = read();
      write({ ...snapshot, chatRequests: keptChatRequests([...requests, ...(snapshot.chatRequests ?? [])]) });
      if (!apply) return { batchId: batch.id, results: chosen.map((change, index) => ({ changeId: change.id, requestId: requests[index]!.id, status: 'waiting' as const })) };
      const results = [];
      for (const [index, change] of chosen.entries()) {
        const requestId = requests[index]!.id;
        try {
          await host.approve(requestId);
          results.push({ changeId: change.id, requestId, status: 'done' as const });
        } catch {
          const problem = (read().chatRequests ?? []).find((each) => each.id === requestId)?.problem;
          results.push({ changeId: change.id, requestId, status: 'failed' as const, ...(problem ? { problem } : {}) });
        }
      }
      return { batchId: batch.id, results };
    },
  };
}
