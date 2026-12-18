import { boardParents } from '../../domain/tasks/board-cards';
import { scopeToMyBoards } from '../../domain/connections/my-boards';
import { learnHabits, pickOf, withHabits } from '../../domain/tasks/pilot';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { cardFieldsOf } from '../../domain/tasks/cards';
import { boardFieldsOf, parentsForAi, storyHtml } from '../../domain/tasks/board-pattern';
import type { BoardPattern } from '../../domain/tasks/board-pattern';
import { HOURS_DEFAULT, cleanSpokenCards, inboxTextOf, parentOptions, plainSpokenCards, readSpokenAnswer, rulesPeople, tasksHours, teamTasksFor, withBoardParents } from '../../domain/tasks/spoken-cards';
import type { SpokenCard, SpokenCreated, SpokenDraft } from '../../domain/tasks/spoken-cards';
import { askAuthorHtml } from '../../domain/tasks/card-writing';
import { FILES_MAX, FILE_BYTES_MAX, cleanFileName } from '../../domain/tasks/attachments';
import { candidatesFor } from '../../domain/tasks/estimate';
import { hoursHint } from '../../domain/tasks/card-research';
import type { FinishedWork } from '../../domain/model';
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
  /** As entregas terminadas: quanto as parecidas levaram vira pista para as horas (ideia 10). */
  history?: () => Promise<FinishedWork[]>;
}

export interface SpokenCardsActions extends Pick<MaestroApi, 'understandSpokenCards' | 'createSpokenCards' | 'searchSpokenParents' | 'saveAttachment'> {
  /** O rascunho guardado no "Para aprovar", com os tipos, os pais e o padrão do board lidos de novo, para o modal. */
  hydrateDraft(draft: SpokenDraft): Promise<SpokenDraft>;
}

/** O campo de prazo dos processos do Azure ("Due Date"). */
const DUE_FIELD = 'Microsoft.VSTS.Scheduling.DueDate';

/** Quanto a IA pode levar: a pessoa está esperando com o modal aberto. */
const AI_TIMEOUT_MS = 45_000;
/** Quanto a leitura do padrão do board pode levar: sem ele, o card sai só com a sprint de agora. */
const PATTERN_TIMEOUT_MS = 10_000;
/** Quanto o histórico pode levar: sem ele, a IA estima sem a pista. */
const HISTORY_TIMEOUT_MS = 5_000;
/** Os prints que vão para a IA e para o card, no máximo (cada um até 4 MB). */
const IMAGES_MAX = 3;
const IMAGE_BYTES_MAX = 4 * 1024 * 1024;

/** Os bytes em base64, sem depender do Buffer (o motor roda também no navegador, no exemplo). */
function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** O base64 de volta em bytes (o anexo que a janela manda). */
function bytesOf(data: string): Uint8Array {
  const binary = atob(data.replace(/^data:[^,]*,/, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Um nome de arquivo para o anexo do print: "print-1.png". */
const printName = (index: number, type: string): string => `print-${index + 1}.${type.includes('jpeg') || type.includes('jpg') ? 'jpg' : type.includes('gif') ? 'gif' : type.includes('webp') ? 'webp' : 'png'}`;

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
    // Sem sistema dito, o primeiro dos boards da pessoa ("Meus boards").
    const system = snapshot.systems.find((each) => each.id === systemId) ?? (systemId ? undefined : scopeToMyBoards(snapshot).systems[0]);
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
    async searchSpokenParents({ systemId, text }) {
      const clean = text.replace(/\s+/g, ' ').trim().slice(0, 120);
      const where = whereOf(systemId);
      if (!clean || !where || !services.azure?.searchParents) return [];
      const found = await services.azure.searchParents(where.org, where.project, clean, AbortSignal.timeout(PATTERN_TIMEOUT_MS)).catch(() => []);
      return found.map((each) => ({ id: each.id, type: each.type, title: each.title, ...(each.parentId !== undefined ? { parentId: each.parentId } : {}), ...(each.closed ? { closed: true as const } : {}) }));
    },

    async saveAttachment({ name, type, data }) {
      const store = services.images;
      if (!store) return null;
      let bytes: Uint8Array;
      try {
        bytes = bytesOf(data);
      } catch {
        return null;
      }
      if (bytes.length === 0 || bytes.length > FILE_BYTES_MAX) return null;
      // Um print que a IA consegue ler fica como print; o resto (ou um print grande demais) vira anexo com o nome.
      if (/^image\/(png|jpeg|gif|webp)$/.test(type) && bytes.length <= IMAGE_BYTES_MAX) {
        const image = await store.save({ bytes, type }).catch(() => null);
        if (image) return { image };
      }
      const file = store.saveFile ? await store.saveFile({ bytes, type, name: cleanFileName(name) }).catch(() => null) : null;
      return file ? { file } : null;
    },

    async understandSpokenCards({ text, systemId, ready, inboxId, taskId, images: given, files: givenFiles }) {
      const said = text.replace(/\s+/g, ' ').trim().slice(0, 2000);
      const snapshot = read();
      // Do pedido (ou da tarefa) vêm quem pediu, o prazo, a prioridade e os prints: o card não perde o que já se sabia.
      const request = inboxId ? snapshot.inbox.find((item) => item.id === inboxId) : undefined;
      const task = taskId ? snapshot.tasks.find((each) => each.id === taskId) : undefined;
      const people = {
        ...((request?.from ?? task?.origin?.request.from ?? task?.requestedBy) ? { requester: (request?.from ?? task?.origin?.request.from ?? task?.requestedBy)! } : {}),
        ...((request?.suggestion?.dueOn ?? task?.dueOn) ? { due: (request?.suggestion?.dueOn ?? task?.dueOn)! } : {}),
        ...((request?.suggestion?.priority ?? task?.priority) ? { priority: (request?.suggestion?.priority ?? task?.priority)! } : {}),
      };
      // O que a pessoa anexou agora vale mais que os anexos do pedido guardado.
      const images = (given ?? request?.images ?? task?.origin?.request.images ?? []).slice(0, IMAGES_MAX);
      const files = (givenFiles ?? request?.files ?? task?.origin?.request.files ?? []).slice(0, FILES_MAX);
      // Sem sistema dito, e com um board só escolhido (ou um sistema só), é dele.
      const mine = scopeToMyBoards(snapshot).systems;
      const system = snapshot.systems.find((each) => each.id === systemId) ?? (systemId ? undefined : mine.length === 1 ? mine[0] : undefined);
      const where = whereOf(system?.id);
      const types = where ? (await cardTypesIn(snapshot, services, where.project)).map((type) => type.name) : [];
      const board = where ? await patternOf(where) : undefined;
      // Os cards de cima do board escolhido vêm antes: é lá que o card novo mora.
      const parents = withBoardParents(parentOptions(snapshot.tasks, system?.id), [...(board?.containers ?? []), ...boardParents(snapshot.boardCards, snapshot.systems, system?.id ?? where?.systemId)]);
      const chosen = system?.id ?? where?.systemId;
      const base = {
        said,
        ...(chosen ? { systemId: chosen } : {}),
        goes: where ? ('azure' as const) : ('inbox' as const),
        types,
        parents,
        ...(board ? { board, ...(where ? { boardOf: where.systemId } : {}) } : {}),
        ...(ready?.title.trim() ? { known: true as const } : {}),
        ...(images.length > 0 ? { images } : {}),
        ...(files.length > 0 ? { files } : {}),
      };
      // O que as regras do time completam em todo card: quem pediu, o prazo, a prioridade, os scripts H/N e o SRE.
      const today = new Date(now());
      const complete = (card: SpokenCard): SpokenCard => {
        const withPeople = rulesPeople(card, said, today, people);
        const tasks = teamTasksFor(withPeople, said);
        if (tasks.length === 0) return withPeople;
        // Com tarefas de dentro, as horas do card são a soma delas (e nunca menos do que a IA estimou).
        const sum = tasksHours(tasks);
        return { ...withPeople, tasks, hours: Math.max(withPeople.hours ?? 0, sum) };
      };
      // Os costumes da pessoa (ideia 8 do piloto): o tipo e o card de cima que ela sempre escolhe nesses cards.
      // O que ficou escolhido antes de ela mexer vai junto, para o "Criar" ver o que ela corrigiu.
      const completed = (draft: SpokenDraft): SpokenDraft => {
        const cards = withHabits(draft.cards.map(complete), read().settings.pilot === false ? [] : read().settings.draftHabits, draft);
        return { ...draft, cards, picked: pickOf(cards) };
      };
      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      const month = monthAllowance(snapshot, new Date(now()));
      const rules = (noAi: NonNullable<SpokenDraft['noAi']>): SpokenDraft => completed({ ...base, cards: plainSpokenCards(said, types), by: 'rules', noAi });
      const known = ready?.title.trim() ? ready : undefined;
      // Já escrito e sem a IA: vai como está. O tipo só fica quando o projeto o tem; senão, o padrão do time.
      const kept = (): SpokenDraft => {
        const type = known?.type && types.includes(known.type) ? known.type : '';
        return completed({ ...base, cards: [{ id: 'c1', title: known!.title.trim(), summary: known!.summary.trim(), acceptance: known!.acceptance.filter((line) => line.trim()), type, hours: HOURS_DEFAULT }], by: 'kept' });
      };
      if (!said && !known) return { ...base, cards: [], by: 'rules' };
      if (!ai?.service.assist || month?.over) return known ? kept() : rules(month?.over && ai?.service.assist ? 'budget' : 'no-ai');
      // "Horas com prova": quanto as entregas parecidas levaram vai como pista para a IA.
      const hint = host.history
        ? await Promise.race([
            host
              .history()
              .then((items) => hoursHint(candidatesFor({ title: known?.title || said, summary: known?.summary ?? '', ...(system ? { systemId: system.id, project: system.cards.azureProject } : {}) }, items, 5)))
              .catch(() => undefined),
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), HISTORY_TIMEOUT_MS)),
          ])
        : undefined;
      const taskType = types.find((type) => /^(task|tarefa)$/i.test(type.trim()));
      // Os prints vão como anexo, só quando o pedido trouxe algum e o app consegue lê-los.
      const sentImages: Array<{ data: string; mimeType: string }> = [];
      if (services.images && images.length > 0) {
        for (const image of images) {
          const file = await services.images.read(image.src).catch(() => null);
          if (file && file.bytes.length <= IMAGE_BYTES_MAX) sentImages.push({ data: base64Of(file.bytes), mimeType: file.type });
        }
      }
      try {
        const answer = await ai.service.assist(
          {
            kind: 'spoken-cards',
            said: redactSecrets(said),
            today: now().slice(0, 10),
            ...(system ? { system: system.name } : {}),
            types,
            // O board todo pode ter centenas de cards de cima: vão os que combinam com o pedido, as Iniciativas e os Épicos.
            parents: parentsForAi(parents, `${said} ${known?.title ?? ''} ${known?.summary.slice(0, 500) ?? ''}`).map((parent) => ({ id: parent.id, type: parent.type, title: redactSecrets(parent.title), ...(parent.parentId !== undefined ? { parentId: parent.parentId } : {}) })),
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
            ...(people.requester ? { requester: redactSecrets(people.requester) } : {}),
            ...(people.due ? { due: people.due } : {}),
            ...(hint ? { history: { low: hint.low, high: hint.high, titles: hint.titles.map((title) => redactSecrets(title)) } } : {}),
            ...(taskType ? { taskType } : {}),
            ...(sentImages.length > 0 ? { images: sentImages } : {}),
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
        return completed({ ...base, cards: parsed.cards, by: 'ai', credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) });
      } catch {
        return known ? kept() : rules('failed');
      }
    },

    async createSpokenCards(draft) {
      const cards = cleanSpokenCards(draft.cards);
      if (cards.length === 0) throw new Error(t.spoken.nothing);
      // O que a pessoa corrigiu no rascunho (o tipo, o card de cima) vira costume para a próxima vez.
      if (draft.picked && read().settings.pilot !== false) {
        const latest = read();
        const habits = learnHabits(draft, draft.cards, latest.settings.draftHabits ?? [], now(), () => globalThis.crypto.randomUUID());
        if (JSON.stringify(habits) !== JSON.stringify(latest.settings.draftHabits ?? [])) write({ ...latest, settings: { ...latest.settings, draftHabits: habits } });
      }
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
      // As tarefas técnicas de dentro vão como o tipo de tarefa do processo ("Task"), quando ele existe.
      const taskType = known.find((each) => /^(task|tarefa)$/i.test(each.name.trim()));
      /** Os campos de um card do rascunho (ou de uma tarefa de dentro), no padrão do board. */
      const fieldsOf = (card: SpokenCard, type: { fields?: string[] | undefined }) => {
        const answers = (card.questions ?? []).filter((question) => question.answer?.trim()).map((question) => ({ question: question.text, answer: question.answer!.trim() }));
        const more = {
          ...(card.requester ? { requester: card.requester } : {}),
          ...(card.due ? { due: card.due } : {}),
          ...(answers.length > 0 ? { answers } : {}),
          ...(card.found?.length ? { found: card.found } : {}),
        };
        // Com quem pediu, prazo, respostas ou o que o agente achou, a descrição vai no padrão mesmo sem as três partes escritas.
        const story = card.story ?? (Object.keys(more).length > 0 ? { asked: '', done: '', next: '', progress: 0 } : undefined);
        const base = cardFieldsOf(
          { title: card.title, summary: card.summary || card.title, acceptance: card.acceptance, priority: card.priority ?? 2, ...(story ? { descriptionHtml: storyHtml(card.summary, story, more) } : {}) },
          target,
          account,
          type.fields,
        );
        // O prazo do pedido vai no "Due Date" quando o tipo tem; sem ele, vira o fim previsto (se o card não tem um).
        const dueField = card.due && type.fields?.includes(DUE_FIELD) ? [{ op: 'add' as const, path: `/fields/${DUE_FIELD}`, value: `${card.due}T00:00:00Z` }] : [];
        const extras = { ...card, ...(card.story ? { progress: card.story.progress } : {}), ...(card.due && !card.target && dueField.length === 0 ? { target: card.due } : {}) };
        // O padrão do board: tags, sprint, datas, esforço e os campos que o time sempre preenche.
        return [...base, ...dueField, ...boardFieldsOf(extras, board, type.fields, [...base, ...dueField])];
      };
      for (const card of cards) {
        const type = known.find((each) => each.name.toLowerCase() === card.type.toLowerCase()) ??
          known.find((each) => each.name === target.type) ?? { name: target.type, fields: undefined };
        const fields = fieldsOf(card, type);
        const parentId =
          card.parent?.kind === 'card' ? card.parent.id : card.parent?.kind === 'draft' ? created.find((made) => made.draftId === card.parent?.id)?.cardId : undefined;
        try {
          const made = await azure.createCard(where.org, where.project, type.name, fields, parentId !== undefined ? { links: [{ kind: 'parent', id: parentId }] } : {});
          created.push({ draftId: card.id, title: card.title, cardId: made.id, url: made.url });
          // As tarefas técnicas de dentro (ideia 8): cada uma um card de tarefa, filho deste, na mesma sprint.
          if (taskType && card.tasks?.length && !card.proposed) {
            for (const [index, task] of card.tasks.entries()) {
              const child: SpokenCard = {
                id: `${card.id}.t${index + 1}`,
                title: task.title,
                summary: task.note ?? task.title,
                acceptance: [],
                type: taskType.name,
                hours: task.hours,
                ...(card.iteration ? { iteration: card.iteration } : {}),
                ...(card.tags ? { tags: card.tags } : {}),
                ...(card.priority ? { priority: card.priority } : {}),
              };
              const childMade = await azure.createCard(where.org, where.project, taskType.name, fieldsOf(child, taskType), { links: [{ kind: 'parent', id: made.id }] });
              created.push({ draftId: child.id, title: child.title, cardId: childMade.id, url: childMade.url, child: true });
            }
          }
          // O que faltou e ninguém respondeu vira uma pergunta para quem pediu, no próprio card (ideia 11).
          const open = (card.questions ?? []).filter((question) => !question.answer?.trim()).map((question) => question.text);
          if (open.length > 0) await azure.saveComment(where.org, where.project, made.id, askAuthorHtml(open, card.requester, t.cardWriting.askIntro)).catch(() => undefined);
        } catch (error) {
          // Um card recusado para os seguintes: a pessoa vê o que entrou e o que o Azure disse.
          problem = saidOf(error);
          break;
        }
      }
      // Os prints do pedido vão anexados ao primeiro card (ideia 3): quem abre o card vê o que a pessoa viu.
      const first = created.find((made) => made.cardId !== undefined && !made.child);
      if (first?.cardId !== undefined && draft.images?.length && services.images && azure.attachFile) {
        for (const [index, image] of draft.images.slice(0, IMAGES_MAX).entries()) {
          const file = await services.images.read(image.src).catch(() => null);
          if (!file) continue;
          await azure
            .attachFile(where.org, where.project, first.cardId, { name: printName(index, file.type), data: file.bytes, comment: t.spoken.printComment })
            .catch(() => undefined);
        }
      }
      // Os outros anexos (17/12) vão com o nome que tinham; os que só têm link (não deu para baixar do Teams) viram um comentário.
      if (first?.cardId !== undefined && draft.files?.length) {
        const links: Array<{ name: string; url: string }> = [];
        for (const attached of draft.files.slice(0, FILES_MAX)) {
          const file = attached.src && services.images && azure.attachFile ? await services.images.read(attached.src).catch(() => null) : null;
          if (file && azure.attachFile) {
            const sent = await azure
              .attachFile(where.org, where.project, first.cardId, { name: cleanFileName(attached.name), data: file.bytes, comment: t.attachments.cardComment })
              .then(() => true)
              .catch(() => false);
            if (sent) continue;
          }
          if (attached.url) links.push({ name: attached.name, url: attached.url });
        }
        if (links.length > 0) {
          const html = `<p>${escapeHtml(t.attachments.cardLinks)}</p><ul>${links.map((link) => `<li><a href="${escapeHtml(link.url)}">${escapeHtml(link.name)}</a></li>`).join('')}</ul>`;
          await azure.saveComment(where.org, where.project, first.cardId, html).catch(() => undefined);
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
      // Os pedidos repetidos que a pessoa juntou a este também saem: agora eles vivem no mesmo card.
      if (!problem && created.length > 0) for (const joined of draft.joined ?? []) if (read().inbox.some((item) => item.id === joined)) write(discardInboxItem(read(), joined));
      // Os cards novos são da pessoa: a próxima leitura os traz como tarefas, debaixo do pai na árvore.
      if (created.length > 0) void host.refreshCards().catch(() => undefined);
      // Era um rascunho pronto do "Para aprovar" (ideia 1), aberto no modal: criado, o pedido de lá fica resolvido.
      if (draft.requestId && !problem && created.length > 0) {
        const latest = read();
        write({ ...latest, chatRequests: (latest.chatRequests ?? []).map((request) => (request.id === draft.requestId && request.status === 'waiting' ? { ...request, status: 'done' as const, decidedAt: now() } : request)) });
      }
      return { created, ...(problem ? { problem } : {}) };
    },

    async hydrateDraft(draft) {
      // O rascunho guardado vai sem as listas grandes: tipos, pais e o padrão do board são lidos de novo.
      const snapshot = read();
      const where = whereOf(draft.systemId);
      const types = where ? (await cardTypesIn(snapshot, services, where.project)).map((type) => type.name) : [];
      const board = where ? await patternOf(where) : undefined;
      const parents = withBoardParents(parentOptions(snapshot.tasks, draft.systemId), [...(board?.containers ?? []), ...boardParents(snapshot.boardCards, snapshot.systems, draft.systemId ?? where?.systemId)]);
      return { ...draft, goes: where ? 'azure' : 'inbox', types, parents, ...(board && where ? { board, boardOf: where.systemId } : {}) };
    },
  };
}
