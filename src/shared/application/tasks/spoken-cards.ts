import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { cardFieldsOf } from '../../domain/tasks/cards';
import { boardFieldsOf, storyHtml } from '../../domain/tasks/board-pattern';
import type { BoardPattern } from '../../domain/tasks/board-pattern';
import { HOURS_DEFAULT, cleanSpokenCards, inboxTextOf, parentOptions, plainSpokenCards, readSpokenAnswer, withBoardParents } from '../../domain/tasks/spoken-cards';
import type { SpokenCreated, SpokenDraft } from '../../domain/tasks/spoken-cards';
import { variableValue } from '../../domain/connections/variables';
import * as connected from '../../domain/connections/connected-state';
import { jsonIn } from '../../domain/checkin/answers';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { discardInboxItem } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { cardTypesIn } from './card-types';
import { CardRefusedError, ConnectError } from '../ports';
import type { Services } from '../ports';

/**
 * "Criar card falando" (`domain/tasks/spoken-cards`): o texto do que a pessoa
 * disse vira o rascunho dos cards, pelo Copilot dela (o modelo básico) ou
 * pelas regras; e, depois de ela conferir e clicar em "Criar", os cards entram
 * no board do Azure, cada um debaixo do pai que ficou no rascunho. Sem o Azure
 * ligado, eles vão para "Minhas tarefas" como pedidos.
 */

export interface SpokenCardsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Guarda um pedido em "Minhas tarefas" (quando o Azure não está ligado). */
  addRequest(text: string, systemId: string | undefined): Promise<{ id: string }>;
  /** Lê os cards de novo, para os recém-criados aparecerem como tarefas. */
  refreshCards(): Promise<void>;
  /** Liga um card que acabou de ser criado a uma tarefa que só existia no Maestro. */
  linkCard(taskId: string, cardId: number): Promise<void>;
}

export type SpokenCardsActions = Pick<MaestroApi, 'understandSpokenCards' | 'createSpokenCards'>;

/** Quanto a IA pode levar: a pessoa está esperando com o modal aberto. */
const AI_TIMEOUT_MS = 45_000;
/** Quanto a leitura do padrão do board pode levar: sem ele, o card sai só com a sprint de agora. */
const PATTERN_TIMEOUT_MS = 10_000;

/** O que o Azure (ou a rede) disse, em palavras simples. */
function saidOf(error: unknown): string {
  if (error instanceof CardRefusedError) return redactSecrets(error.reason);
  if (error instanceof ConnectError) return error.detail?.replace(/^\d{3}\s*/, '') || t.spoken.offline;
  return error instanceof Error ? error.message : String(error);
}

export function spokenCardsActions(host: SpokenCardsHost): SpokenCardsActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;

  /** Para onde os cards vão: o projeto e o quadro do sistema, quando o Azure está ligado e pode criar. */
  function whereOf(systemId: string | undefined): { org: string; project: string; board: string; systemId: string } | null {
    const snapshot = read();
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const system = snapshot.systems.find((each) => each.id === systemId) ?? (systemId ? undefined : snapshot.systems[0]);
    if (!services.azure || !org || !system?.cards.azureProject || !snapshot.features.cardsCreate) return null;
    return { org, project: system.cards.azureProject, board: system.cards.board, systemId: system.id };
  }

  /** Como o time preenche os cards do board: sem o Azure responder a tempo, nada (o card sai sem o padrão). */
  async function patternOf(where: { org: string; project: string; board: string }): Promise<BoardPattern | undefined> {
    if (!services.azure?.boardPattern) return undefined;
    const signal = AbortSignal.timeout(PATTERN_TIMEOUT_MS);
    return Promise.race([
      services.azure.boardPattern(where.org, where.project, where.board, signal),
      new Promise<undefined>((resolve) => signal.addEventListener('abort', () => resolve(undefined), { once: true })),
    ]).catch(() => undefined);
  }

  return {
    async understandSpokenCards({ text, systemId, ready }) {
      const said = text.replace(/\s+/g, ' ').trim().slice(0, 2000);
      const snapshot = read();
      const system = snapshot.systems.find((each) => each.id === systemId) ?? (systemId ? undefined : snapshot.systems.length === 1 ? snapshot.systems[0] : undefined);
      const where = whereOf(system?.id);
      const types = where ? (await cardTypesIn(snapshot, services, where.project)).map((type) => type.name) : [];
      const board = where ? await patternOf(where) : undefined;
      // Os cards de cima do board escolhido vêm antes: é lá que o card novo mora.
      const parents = withBoardParents(parentOptions(snapshot.tasks, system?.id), board?.containers);
      const chosen = system?.id ?? where?.systemId;
      const base = {
        said,
        ...(chosen ? { systemId: chosen } : {}),
        goes: where ? ('azure' as const) : ('inbox' as const),
        types,
        parents,
        ...(board ? { board, ...(where ? { boardOf: where.systemId } : {}) } : {}),
        ...(ready?.title.trim() ? { known: true as const } : {}),
      };

      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      const month = monthAllowance(snapshot, new Date(now()));
      const rules = (noAi: NonNullable<SpokenDraft['noAi']>): SpokenDraft => ({ ...base, cards: plainSpokenCards(said, types), by: 'rules', noAi });
      const known = ready?.title.trim() ? ready : undefined;
      // Já escrito e sem a IA: vai como está. O tipo só fica quando o projeto o tem; senão, o padrão do time.
      const kept = (): SpokenDraft => {
        const type = known?.type && types.includes(known.type) ? known.type : '';
        return { ...base, cards: [{ id: 'c1', title: known!.title.trim(), summary: known!.summary.trim(), acceptance: known!.acceptance.filter((line) => line.trim()), type, hours: HOURS_DEFAULT }], by: 'kept' };
      };
      if (!said && !known) return { ...base, cards: [], by: 'rules' };
      if (!ai?.service.assist || month?.over) return known ? kept() : rules(month?.over && ai?.service.assist ? 'budget' : 'no-ai');
      try {
        const answer = await ai.service.assist(
          {
            kind: 'spoken-cards',
            said: redactSecrets(said),
            today: now().slice(0, 10),
            ...(system ? { system: system.name } : {}),
            types,
            parents: parents.map((parent) => ({ id: parent.id, type: parent.type, title: redactSecrets(parent.title), ...(parent.parentId !== undefined ? { parentId: parent.parentId } : {}) })),
            ...(known
              ? {
                  known: {
                    title: redactSecrets(known.title),
                    summary: redactSecrets(known.summary.slice(0, 3000)),
                    acceptance: known.acceptance.map((line) => redactSecrets(line)),
                    ...(known.type ? { type: known.type } : {}),
                    facts: (known.facts ?? []).slice(0, 30).map((fact) => redactSecrets(fact.slice(0, 300))),
                  },
                }
              : {}),
            ...(board
              ? {
                  board: {
                    tags: board.tags,
                    iterations: board.iterations,
                    dates: board.dates,
                    ...(board.effort ? { effort: { label: board.effort.label, typical: board.effort.typical } } : {}),
                    titles: board.titles.map((title) => redactSecrets(title)),
                  },
                }
              : {}),
            model: basicModel(snapshot),
          },
          AbortSignal.timeout(AI_TIMEOUT_MS),
        );
        if (answer.credits > 0) {
          const latest = read();
          write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'organize', answer.credits, now()));
        }
        const parsed = readSpokenAnswer(typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer, types, parents, board);
        if (!parsed) return known ? kept() : rules('failed');
        return { ...base, cards: parsed.cards, by: 'ai', credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) };
      } catch {
        return known ? kept() : rules('failed');
      }
    },

    async createSpokenCards(draft) {
      const cards = cleanSpokenCards(draft.cards);
      if (cards.length === 0) throw new Error(t.spoken.nothing);
      const where = draft.goes === 'azure' ? whereOf(draft.systemId) : null;
      if (draft.goes === 'azure' && !where) throw new Error(t.spoken.noAzure);
      const parentTitle = (card: (typeof cards)[number]): string | undefined =>
        card.parent?.kind === 'card'
          ? draft.parents.find((parent) => parent.id === card.parent?.id)?.title
          : card.parent?.kind === 'draft'
            ? cards.find((other) => other.id === card.parent?.id)?.title
            : undefined;

      const created: SpokenCreated[] = [];
      if (!where) {
        for (const card of cards) {
          const item = await host.addRequest(inboxTextOf(card, parentTitle(card)), draft.systemId);
          created.push({ draftId: card.id, title: card.title, inboxId: item.id });
        }
        return { created };
      }

      const azure = services.azure!;
      const snapshot = read();
      const target = await azure.cardTarget(where.org, where.project, where.board);
      const known = await cardTypesIn(snapshot, services, where.project);
      // O padrão lido é do board do sistema de quando o rascunho foi montado; trocado o sistema, é lido de novo.
      const board = draft.board && draft.boardOf === where.systemId ? draft.board : await patternOf(where);
      const account = connected.connectionOf(snapshot, 'azure')?.account;
      let problem: string | undefined;
      for (const card of cards) {
        const type = known.find((each) => each.name.toLowerCase() === card.type.toLowerCase()) ??
          known.find((each) => each.name === target.type) ?? { name: target.type, fields: undefined };
        const base = cardFieldsOf(
          { title: card.title, summary: card.summary || card.title, acceptance: card.acceptance, priority: 2, ...(card.story ? { descriptionHtml: storyHtml(card.summary, card.story) } : {}) },
          target,
          account,
          type.fields,
        );
        // O padrão do board: tags, sprint, datas, esforço e os campos que o time sempre preenche.
        const fields = [...base, ...boardFieldsOf({ ...card, ...(card.story ? { progress: card.story.progress } : {}) }, board, type.fields, base)];
        const parentId =
          card.parent?.kind === 'card' ? card.parent.id : card.parent?.kind === 'draft' ? created.find((made) => made.draftId === card.parent?.id)?.cardId : undefined;
        try {
          const made = await azure.createCard(where.org, where.project, type.name, fields, parentId !== undefined ? { links: [{ kind: 'parent', id: parentId }] } : {});
          created.push({ draftId: card.id, title: card.title, cardId: made.id, url: made.url });
        } catch (error) {
          // Um card recusado para os seguintes: a pessoa vê o que entrou e o que o Azure disse.
          problem = saidOf(error);
          break;
        }
      }
      // A tarefa que só existia no Maestro fica com o primeiro card criado: ela não vira duas.
      const forTask = draft.taskId && read().tasks.some((task) => task.id === draft.taskId && task.cardId === undefined) ? created.find((made) => made.cardId !== undefined) : undefined;
      if (forTask?.cardId !== undefined && draft.taskId) {
        try {
          await host.linkCard(draft.taskId, forTask.cardId);
        } catch {
          // O card existe no Azure; a próxima leitura o traz. A tarefa continua mostrando que falta o card.
        }
      }
      // O pedido virou card: ele sai de "Minhas tarefas" (só quando tudo entrou; senão fica, para a pessoa ver o que faltou).
      if (draft.inboxId && !problem && created.length > 0) write(discardInboxItem(read(), draft.inboxId));
      // Os cards novos são da pessoa: a próxima leitura os traz como tarefas, debaixo do pai na árvore.
      if (created.length > 0) void host.refreshCards().catch(() => undefined);
      return { created, ...(problem ? { problem } : {}) };
    },
  };
}
