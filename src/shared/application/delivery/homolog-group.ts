import { mayActAlone } from '../../domain/control/consent';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Task } from '../../domain/model';
import type { TeamsMessage } from '../../domain/tasks/teams';
import {
  cardCommentHtml,
  homologCode,
  homologGroupOf,
  noteOfMessage,
  notesForCard,
  postForMessage,
  postHtml,
  postsToWatch,
  sheetResults,
  withNote,
  withReactions,
  withSheet,
} from '../../domain/delivery/homolog-group';
import type { HomologPost } from '../../domain/delivery/homolog-group';
import { testPlanFileName } from '../../domain/ai/test-plan';
import { projectOfCard } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import { changeTask, connectionOf } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { testPlanXlsx } from '../../presentation/test-plan-sheet';
import { t } from '../../presentation/textos';
import { dayAndTime } from '../../presentation/format/dates';
import { ConnectError, NotAvailableError, isAbort } from '../ports';
import type { Services } from '../ports';

/**
 * O grupo de homologação no Teams, de ponta a ponta:
 *
 * 1. a tarefa chega em homologação (ou a pessoa clica em "Postar no grupo"):
 *    o roteiro de teste é escrito, se ainda não há; a planilha vai para o
 *    OneDrive da pessoa com um link que o grupo edita; o post vai para o grupo
 *    com quem pediu, de onde veio o pedido e como responder;
 * 2. a cada leitura do Teams (um minuto), as respostas no grupo viram notas do
 *    post; a cada poucos minutos, os 👍 do post e a planilha também;
 * 3. aprovado: o de acordo do cliente é registrado sozinho, com a evidência
 *    (quem e o que disse), e a tarefa pode entrar numa Subida para produção;
 *    reprovado: a tarefa volta para "Fazendo"; reprovações e ponderações vão
 *    como comentário para o card.
 *
 * Produção já só aceita tarefas com o de acordo (`releaseCandidates`): com o
 * grupo, ele vem de quem testou. Subir sem ele continua possível, registrando
 * o de acordo do dev com o motivo, como antes.
 */

export interface HomologGroupHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Escreve o roteiro de teste da tarefa (o especialista em teste) e espera terminar. */
  writeTestPlan?(taskId: string): Promise<void>;
  /** Registra o de acordo para produção, como o "Registrar de acordo" da tela, com o comentário no card. */
  recordConsent(input: { taskId: string; kind: 'client'; by: string; evidence: string }): Promise<void>;
}

export type HomologGroupActions = Pick<MaestroApi, 'homologGroups' | 'postToHomologGroup'> & {
  /** O grupo escolhido agora, para a leitura do Teams não tratar as respostas do grupo como pedidos. */
  groupChatId(): string | undefined;
  /** Mensagens novas do grupo de homologação: viram notas dos posts. */
  received(messages: readonly TeamsMessage[]): Promise<void>;
  /** Posta o que chegou em homologação (com "fazer") e lê os 👍 e as planilhas de tempos em tempos. */
  tick(): Promise<void>;
  /** As reprovações e ponderações do grupo que ainda não foram para o card vão agora (a pessoa aprovou). */
  sendCardNotes(taskId: string): Promise<void>;
};

/** As reações e a planilha de um post são lidas no máximo a cada tanto: cada leitura é uma ida ao Graph. */
const WATCH_EVERY_MS = 5 * 60_000;
/** Um post que deu erro ao postar sozinho não tenta de novo sozinho antes disto. */
const RETRY_AFTER_MS = 60 * 60_000;

export function homologGroupActions(host: HomologGroupHost): HomologGroupActions {
  const { read, write, services } = host;
  const posting = new Map<string, Promise<void>>();
  const watchedAt = new Map<string, number>();
  const failedAt = new Map<string, number>();

  const group = () => homologGroupOf(read().variables);
  const teamsReady = (): boolean => connectionOf(read(), 'teams')?.status === 'connected';

  function setPost(taskId: string, change: (post: HomologPost | undefined, task: Task) => HomologPost, history?: string): void {
    const now = host.context().now;
    write(
      changeTask(read(), taskId, (task) => ({
        ...task,
        homologPost: change(task.homologPost, task),
        ...(history ? { history: [{ at: now, text: history }, ...task.history] } : {}),
      })),
    );
  }

  /* ------------------------------------------------------------- postar */

  async function post(taskId: string): Promise<void> {
    const teams = services.teams;
    const chosen = group();
    if (!chosen) throw new Error(t.homologGroup.task.noGroup);
    if (!teams?.postToChat || !teamsReady()) throw new NotAvailableError('postToHomologGroup');
    let task = read().tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const code = homologCode(task);
    setPost(taskId, () => ({ status: 'posting', chatId: chosen.chatId, chatName: chosen.chatName, code, notes: [] }));

    try {
      // O roteiro primeiro: sem ele (sem IA, por exemplo), o post vai sem a planilha.
      if (task.testPlan?.status !== 'done' && host.writeTestPlan) {
        await host.writeTestPlan(taskId).catch(() => undefined);
        task = read().tasks.find((candidate) => candidate.id === taskId) ?? task;
      }
      const snapshot = read();
      const system = snapshot.systems.find((candidate) => candidate.id === task!.systemId);
      const plan = task.testPlan;
      let file: HomologPost['file'];
      if (plan?.status === 'done' && plan.cases?.length && teams.shareFile) {
        const bytes = testPlanXlsx({ task, plan, ...(system ? { system: system.name } : {}) });
        const shared = await teams.shareFile({ name: testPlanFileName(task), bytes });
        file = { itemId: shared.itemId, name: shared.name, url: shared.url };
      }
      const attachmentId = file ? globalThis.crypto.randomUUID() : undefined;
      const receivedAt = task.origin?.request.receivedAt;
      const html = postHtml(
        {
          task,
          code,
          ...(system ? { systemName: system.name } : {}),
          ...(receivedAt ? { requestedAt: dayAndTime(receivedAt, new Date(host.context().now)).toLowerCase() } : {}),
          ...(attachmentId ? { attachmentId } : {}),
        },
        t.homologGroup.post,
      );
      const sent = await teams.postToChat({ chatId: chosen.chatId, html, ...(file && attachmentId ? { file: { id: attachmentId, url: file.url, name: file.name } } : {}) });
      const now = host.context().now;
      setPost(taskId, () => ({ status: 'waiting', chatId: chosen.chatId, chatName: chosen.chatName, code, messageId: sent.messageId, postedAt: now, ...(file ? { file } : {}), notes: [] }), t.homologGroup.history.posted(chosen.chatName));
      // A tarefa espera quem testa, como quando o roteiro é enviado ao cliente.
      write(
        changeTask(read(), taskId, (current) => ({
          ...current,
          clientValidation: current.clientValidation === 'approved' && current.consent ? current.clientValidation : 'waiting',
          clientValidationSince: now,
        })),
      );
      failedAt.delete(taskId);
    } catch (error) {
      if (isAbort(error)) throw error;
      failedAt.set(taskId, Date.now());
      const problem = error instanceof ConnectError ? (t.connections.problem[error.kind]?.[0] ?? error.message) : error instanceof Error ? error.message : String(error);
      setPost(taskId, () => ({ status: 'failed', chatId: chosen.chatId, chatName: chosen.chatName, code, notes: [], problem }), t.homologGroup.history.failed);
      // A permissão que falta aparece na conexão, para a pessoa saber o que pedir à TI.
      if (error instanceof ConnectError && error.kind === 'teams-no-send') {
        const current = connectionOf(read(), 'teams');
        if (current) write({ ...read(), connections: read().connections.map((each) => (each.id === 'teams' ? { ...each, problem: { kind: error.kind, detail: error.detail } } : each)) });
      }
      throw error;
    }
  }

  /** Posta uma vez só por vez para a mesma tarefa. */
  function postOnce(taskId: string): Promise<void> {
    const running = posting.get(taskId);
    if (running) return running;
    const next = post(taskId).finally(() => posting.delete(taskId));
    posting.set(taskId, next);
    return next;
  }

  /** Com "fazer": as tarefas que acabaram de chegar em homologação e ainda não foram para o grupo. */
  async function postArrived(): Promise<void> {
    const chosen = group();
    if (!chosen || chosen.mode !== 'fazer' || !teamsReady() || !services.teams?.postToChat) return;
    const now = Date.now();
    const arrived = read().tasks.filter(
      (task) =>
        task.promotions.hml.status === 'live' &&
        task.promotions.prod.status !== 'live' &&
        !task.consent &&
        task.clientValidation !== 'approved' &&
        (!task.homologPost || (task.homologPost.status === 'failed' && now - (failedAt.get(task.id) ?? 0) > RETRY_AFTER_MS)) &&
        !posting.has(task.id),
    );
    for (const task of arrived) await postOnce(task.id).catch(() => undefined);
  }

  /* ------------------------------------------------------- o que voltou */

  /** O post mudou: o resultado vai para a tarefa (o de acordo, ou de volta para "Fazendo") e as ponderações para o card. */
  async function settle(taskId: string, before: HomologPost | undefined): Promise<void> {
    const task = read().tasks.find((candidate) => candidate.id === taskId);
    const after = task?.homologPost;
    if (!task || !after) return;
    const now = host.context().now;

    if (after.status !== before?.status || after.decidedBy !== before?.decidedBy) {
      if (after.status === 'approved' && after.decidedBy) {
        const last = [...after.notes].reverse().find((note) => note.verdict === 'approved');
        await host
          .recordConsent({ taskId, kind: 'client', by: after.decidedBy, evidence: t.homologGroup.evidence(after.chatName, after.code, last?.text ?? '') })
          .catch(() => undefined);
        write(changeTask(read(), taskId, (current) => ({ ...current, history: [{ at: now, text: t.homologGroup.history.approved(after.decidedBy!) }, ...current.history] })));
      } else if (after.status === 'rejected') {
        write(
          changeTask(read(), taskId, (current) => {
            // O de acordo que veio do grupo deixa de valer; o que alguém registrou à mão fica.
            const fromGroup = current.consent?.kind === 'client' && current.consent.evidence.includes(after.code);
            const { consent: _consent, ...rest } = current;
            return {
              ...(fromGroup ? rest : current),
              clientValidation: 'rejected',
              clientValidationSince: now,
              stage: current.stage === 'homologation' || current.stage === 'ready' ? 'doing' : current.stage,
              history: [{ at: now, text: t.homologGroup.history.rejected(after.decidedBy ?? t.homologGroup.someone) }, ...current.history],
            };
          }),
        );
      } else if (after.status === 'waiting' && before && before.status !== 'waiting') {
        write(changeTask(read(), taskId, (current) => ({ ...current, clientValidation: 'waiting', clientValidationSince: now })));
      }
    }

    // Reprovações e ponderações vão para o card, uma vez cada: sozinhas só com os cards liberados; senão, esperam o ok em "Para aprovar".
    if (mayActAlone(read().settings, 'cards')) await sendCardNotes(taskId);
  }

  /** As reprovações e ponderações do grupo que ainda não foram para o card. */
  async function sendCardNotes(taskId: string): Promise<void> {
    const task = read().tasks.find((candidate) => candidate.id === taskId);
    const after = task?.homologPost;
    if (!task || !after) return;
    const pending = notesForCard(after);
    const azure = services.azure;
    const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
    const project = task.card ? projectOfCard(task.card.url) : undefined;
    if (pending.length === 0 || !azure || !org || !project || task.cardId === undefined) return;
    try {
      await azure.saveComment(org, project, task.cardId, cardCommentHtml(after, pending, { title: t.homologGroup.cardComment, verdict: t.homologGroup.verdict }));
      const ids = pending.map((note) => note.id);
      setPost(taskId, (current) => ({ ...(current ?? after), sentToCard: [...(current?.sentToCard ?? []), ...ids] }));
    } catch {
      // Fica para a próxima: a nota segue sem ter ido.
    }
  }

  async function received(messages: readonly TeamsMessage[]): Promise<void> {
    const chosen = group();
    if (!chosen) return;
    for (const message of [...messages].sort((a, b) => a.at.localeCompare(b.at))) {
      if (message.chatId !== chosen.chatId) continue;
      const task = postForMessage(message, read().tasks);
      if (!task?.homologPost) continue;
      const before = task.homologPost;
      if (before.notes.some((note) => note.id === message.id)) continue;
      setPost(task.id, (current) => withNote(current ?? before, noteOfMessage(message, before.code)));
      await settle(task.id, before);
    }
  }

  /** Os 👍 e a planilha de cada post em aberto, de tempos em tempos. */
  async function watch(): Promise<void> {
    const teams = services.teams;
    if (!teams || !teamsReady()) return;
    const now = Date.now();
    for (const task of postsToWatch(read().tasks)) {
      const post = task.homologPost!;
      if (now - (watchedAt.get(task.id) ?? 0) < WATCH_EVERY_MS) continue;
      watchedAt.set(task.id, now);
      let next = post;
      try {
        if (teams.reactionsOf && post.messageId) {
          const reactions = await teams.reactionsOf({ chatId: post.chatId, messageId: post.messageId });
          next = withReactions(next, reactions, { liked: t.homologGroup.liked, someone: t.homologGroup.someone });
        }
        if (teams.readSheet && post.file) {
          const sheet = await teams.readSheet({ itemId: post.file.itemId });
          if (sheet) {
            next = withSheet(next, sheetResults(sheet.rows), { readAt: host.context().now, ...(sheet.modifiedAt ? { modifiedAt: sheet.modifiedAt } : {}), ...(sheet.modifiedBy ? { modifiedBy: sheet.modifiedBy } : {}) }, {
              failedCase: t.homologGroup.failedCase,
              allPassed: t.homologGroup.allPassed,
              someone: t.homologGroup.someone,
            });
          }
        }
      } catch (error) {
        if (isAbort(error)) return;
        continue;
      }
      if (JSON.stringify(next) === JSON.stringify(post)) continue;
      setPost(task.id, () => next);
      await settle(task.id, post);
    }
  }

  return {
    sendCardNotes,
    async homologGroups() {
      const teams = services.teams;
      if (!teams?.groupChats || !teamsReady()) throw new NotAvailableError('homologGroups');
      return teams.groupChats();
    },
    postToHomologGroup: postOnce,
    groupChatId: () => group()?.chatId,
    received,
    async tick() {
      await postArrived();
      await watch();
    },
  };
}
