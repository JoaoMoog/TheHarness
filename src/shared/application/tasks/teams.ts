import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { AttachedFile, CapturedImage, InboxItem, Task } from '../../domain/model';

/** Quanto um print do Teams pode levar para baixar. */
const IMAGE_TIMEOUT_MS = 20_000;
import { ORGANIZE_CREDITS, canAfford } from '../../domain/tasks/auto';
import { organizeInputOf, readOrganizeAnswer, rulesDraft } from '../../domain/tasks/organize';
import type { Organized } from '../../domain/tasks/organize';
import { TEAMS_FIRST_LOOK_MS, basicModel, batchMessages, inboxInputOf, isSmallTalk, looksLikeRequest, seenMessageIds, withoutChatter } from '../../domain/tasks/teams';
import { acceptedFile, cleanFileName, typeOfFile } from '../../domain/tasks/attachments';
import type { TeamsBatch, TeamsMessage } from '../../domain/tasks/teams';
import { MAIL_FIRST_LOOK_MS, isMailForMe, mailBatchOf } from '../../domain/tasks/email';
import { withAutomaticCredits } from '../../domain/tasks/usage';
import { withDue } from '../../domain/tasks/follow-up';
import { variableValue } from '../../domain/connections/variables';
import * as connected from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import { t } from '../../presentation/textos';
import { ORGANIZE_TIMEOUT_MS } from '../connections/connected';
import { ConnectError, isAbort } from '../ports';
import type { Services } from '../ports';
import { aiOf } from '../ai/ai';
import { isLow, surelyNotARequest, triageNeedsLook, triageQuestions } from '../../domain/ai/decisions';
import type { RequestTriage } from '../../domain/ai/decisions';
import type { TaskDraft } from '../../domain/model';
import { cardTypeNames } from './card-types';

/**
 * O agente do Teams: a cada minuto, o app pergunta ao Teams o que chegou nas
 * conversas da pessoa e um modelo barato lê cada mensagem (ou algumas seguidas
 * da mesma pessoa) e decide:
 *
 * - só conversa ("oi, tudo bem?", "bom dia", "pode falar?", "valeu"): fica de
 *   fora antes da IA (as regras de `domain/tasks/teams` bastam), e nada é guardado;
 * - não é pedido para a IA: fica de fora também. Quando a IA fica em dúvida e
 *   o organizador não responde, as regras simples decidem: na dúvida, conversa
 *   não vira pedido;
 * - é sobre uma tarefa em andamento: vira pendência dela (com o Automático);
 * - é trabalho novo: entra em "Minhas tarefas" já escrito, com o tipo do card
 *   (um dos tipos do processo do projeto) e se é rápido ou demorado. Com o
 *   Automático, vira tarefa sozinho; com TEAMS_CARD em "fazer", o card é criado
 *   no board sozinho também.
 *
 * Sem a IA (ou sem créditos do dia), regras simples deixam passar só o que tem
 * cara de pedido. Nada do que a IA escreve vai para o Teams.
 */

export interface TeamsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Chegou um pedido: o Automático o transforma em tarefa, quando está ligado. */
  received(inboxId: string): void;
  /** Cria o card de uma tarefa no board, com o tipo dela. */
  createCard(taskId: string): Promise<void>;
  /** O grupo de homologação: as mensagens dele são respostas de quem testa, não pedidos. */
  homolog?: { groupChatId(): string | undefined; received(messages: readonly TeamsMessage[]): Promise<void> };
  /**
   * O piloto do card (18/12): antes de virar pedido, a mensagem pode ser a resposta que uma tarefa esperava ou a
   * resposta de quem pediu ao aviso de que subiu (`true`: era, e não vira pedido); um recado sobre uma tarefa com
   * card vira atualização do card, em "Para aprovar".
   */
  pilot?: { received(batch: TeamsBatch): Promise<boolean>; followUp(taskId: string, batch: TeamsBatch): Promise<void> };
}

export type TeamsActions = Pick<MaestroApi, 'refreshTeams'> & { dispose(): void };

/** Uma tarefa que veio do Teams há mais que isso não ganha card sozinha: alguém já a viu. */
const CARD_WINDOW_MS = 24 * 3_600_000;
/** A próxima leitura começa um pouco antes de agora: uma mensagem pode levar um instante para aparecer no Graph. */
const OVERLAP_MS = 2 * 60_000;
/** Quantas mensagens já lidas o app lembra, para não ler de novo uma que não era pedido. */
const MAX_TRIAGED = 500;

/**
 * O rascunho do organizador, completado com o que as perguntas rápidas
 * responderam com certeza: o tipo do card, quando ele não disse, e a urgência.
 */
export function withTriage(draft: TaskDraft, quick: RequestTriage | null): TaskDraft {
  if (!quick) return draft;
  const type = quick.cardType && !isLow(quick.cardType.certainty) && !draft.cardType ? { cardType: quick.cardType.value } : {};
  const urgent = quick.urgent?.value && !isLow(quick.urgent.certainty) && draft.priority === undefined ? { priority: 1 as const } : {};
  return { ...draft, ...type, ...urgent };
}

/**
 * Se um grupo de mensagens vira pedido. O organizador lê a mensagem inteira e
 * decide; sem ele, vale a pergunta rápida quando ela tem certeza; senão (sem
 * IA, ou a IA em dúvida), as regras simples: só o que tem cara de pedido.
 */
export function isRequest(batch: Pick<TeamsBatch, 'text'>, quick: RequestTriage | null, organized: Organized | null): boolean {
  if (surelyNotARequest(quick)) return false;
  // A pergunta rápida e o organizador discordam: na dúvida, conversa fica no Teams (18/12, "puxando muito chat que não é pedido").
  if (organized && quick && !quick.isRequest.value && !looksLikeRequest(batch.text)) return false;
  if (organized) return organized.kind !== 'not-a-request';
  if (quick && !isLow(quick.isRequest.certainty)) return quick.isRequest.value;
  return looksLikeRequest(batch.text);
}

export function teamsActions(host: TeamsHost): TeamsActions {
  const { read, write, services } = host;
  const now = (): Date => new Date(host.context().now);
  let disposed = false;
  let reading: Promise<void> | null = null;
  /** As tarefas cujo card já foi tentado nesta sessão: uma recusa do Azure não vira uma tentativa por minuto. */
  const cardTried = new Set<string>();
  /** As mensagens já lidas nesta sessão, pedido ou não: a sobra de uma leitura para a outra não é lida duas vezes. */
  const triaged = new Set<string>();

  /** Soma o que custou ler uma mensagem: ao mês e ao dia, como tudo o que o app faz sozinho. */
  function spend(credits: number): void {
    if (credits <= 0) return;
    const snapshot = read();
    write(withOutsideSpend({ ...snapshot, aiUsage: withAutomaticCredits({ ...snapshot.aiUsage, used: snapshot.aiUsage.used + Math.ceil(credits) }, credits, now()) }, 'teams', credits, host.context().now));
  }

  /**
   * O que um grupo de mensagens é. `null` quando a IA não foi perguntada (ou
   * não respondeu): aí as regras simples decidem.
   */
  async function triage(item: InboxItem, cardTypes: string[]): Promise<Organized | null> {
    const snapshot = read();
    const ai = aiOf(services, snapshot);
    if (!ai || !snapshot.features.organize || !canAfford(snapshot, ORGANIZE_CREDITS, now())) return null;
    try {
      const input = organizeInputOf(snapshot, item, now(), undefined, { cardTypes, model: basicModel(snapshot) });
      const answered = await ai.service.organize(input, AbortSignal.timeout(ORGANIZE_TIMEOUT_MS));
      spend(answered.credits);
      return readOrganizeAnswer(answered.answer, read(), item, now(), cardTypes);
    } catch {
      return null;
    }
  }

  /**
   * As perguntas rápidas (modelos de decisão do Copilot): vira card? de que
   * tipo? é urgente? de que sistema? Cada resposta com a certeza. `null` quando
   * a conta não tem o recurso (prévia) ou ele falhou: aí só o organizador decide.
   */
  async function quickLook(item: InboxItem, cardTypes: string[]): Promise<RequestTriage | null> {
    const snapshot = read();
    const ai = aiOf(services, snapshot);
    if (!ai?.service.decide || !snapshot.features.organize) return null;
    const asked = triageQuestions(item.text, item.from, cardTypes, snapshot.systems);
    try {
      const result = await ai.service.decide(asked.input, AbortSignal.timeout(ORGANIZE_TIMEOUT_MS));
      if (!result) return null;
      spend(result.credits);
      return asked.read(result);
    } catch {
      return null;
    }
  }

  /** Os prints de um grupo de mensagens, baixados do Teams e guardados na pasta do app. O que falhar fica de fora. */
  async function imagesOf(batch: TeamsBatch): Promise<CapturedImage[]> {
    const teams = services.teams;
    const store = services.images;
    if (!batch.images?.length || !teams?.imageOf || !store) return [];
    const saved: CapturedImage[] = [];
    for (const url of batch.images) {
      const got = await teams.imageOf({ url, signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) }).catch(() => null);
      const image = got ? await store.save(got).catch(() => null) : null;
      if (image) saved.push(image);
    }
    return saved;
  }

  /**
   * Os arquivos anexados às mensagens (17/12), baixados do OneDrive/SharePoint de quem mandou e guardados na pasta
   * do app. O que não der para baixar (sem permissão, tipo que o app não guarda, grande demais) fica só com o link.
   */
  async function filesOf(batch: TeamsBatch): Promise<AttachedFile[]> {
    // O anexo do e-mail vem do Outlook; o da conversa, do OneDrive/SharePoint de quem mandou.
    const from = batch.source === 'email' ? services.mail : services.teams;
    const store = services.images;
    const kept: AttachedFile[] = [];
    for (const file of batch.files ?? []) {
      const name = cleanFileName(file.name);
      const got = acceptedFile(name) && from?.fileOf && store?.saveFile ? await from.fileOf({ url: file.url, signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) }).catch(() => null) : null;
      const saved = got && store?.saveFile ? await store.saveFile({ bytes: got.bytes, type: typeOfFile(name), name }).catch(() => null) : null;
      // O endereço do anexo de e-mail é do Graph (só abre com o login): no card, fica só o arquivo baixado.
      if (batch.source === 'email') {
        if (saved) kept.push(saved);
        continue;
      }
      kept.push(saved ? { ...saved, url: file.url } : { name, type: typeOfFile(name), size: 0, url: file.url });
    }
    return kept;
  }

  /** Um grupo de mensagens: lido, e posto onde deve ficar. `true` quando virou pedido. */
  async function handle(batch: TeamsBatch, cardTypes: string[]): Promise<boolean> {
    const context = host.context();
    // Só conversa ("oi, tudo bem?", "pode falar?"): nem a IA é chamada. O pedido que vier depois é lido sozinho.
    if (isSmallTalk(batch.text)) return false;
    // A resposta que uma tarefa esperava, ou a de quem pediu depois que subiu: vai para a tarefa, não vira pedido.
    // (Só no Teams: a resposta pelo e-mail não é lida como resposta de tarefa.)
    if (batch.source !== 'email' && host.pilot && (await host.pilot.received(batch).catch(() => false))) return false;
    const item: InboxItem = { id: context.newId('in'), ...inboxInputOf(batch) };
    const quick = await quickLook(item, cardTypes);
    // Com certeza não é pedido: nem a conversa do organizador (mais cara) é feita.
    const organized = surelyNotARequest(quick) ? null : await triage(item, cardTypes);
    if (disposed) return false;
    // Lida enquanto outra leitura a registrava: a mesma mensagem nunca entra duas vezes.
    if (batch.messageIds.some((id) => seenMessageIds(read()).has(id))) return false;
    if (!isRequest(batch, quick, organized)) return false;
    if (quick) item.triage = quick;

    const latest = read();
    if (organized?.kind === 'follow-up') {
      // Um ajuste numa tarefa também leva os prints e os arquivos da conversa.
      const [images, files] = [await imagesOf(batch), await filesOf(batch)];
      const fresh = read();
      write({ ...fresh, inbox: [{ ...item, ...(images.length > 0 ? { images } : {}), ...(files.length > 0 ? { files } : {}) }, ...fresh.inbox] });
      // Com o Automático, vira pendência da tarefa, como a pessoa teria feito; sem ele, espera em "Minhas tarefas".
      if (read().settings.automatic && read().tasks.some((task) => task.id === organized.taskId)) {
        write(change.attachRequestToTask(read(), item.id, organized.taskId, host.context()).snapshot);
      }
      // O recado também vai para o card (comentário e critérios novos), esperando o ok em "Para aprovar".
      await host.pilot?.followUp(organized.taskId, batch).catch(() => undefined);
      return true;
    }
    // Um pedido do Teams sempre tem prazo: o que a mensagem disse, ou um que o Maestro dá pelo tamanho (e diz que deu).
    const suggestion = withTriage(withDue(organized?.kind === 'new' ? organized.draft : rulesDraft(item, latest, now()), now()), quick);
    const from = organized?.kind === 'new' && organized.requestedBy ? organized.requestedBy : item.from;
    const systemId = item.systemId ?? (quick?.system && !isLow(quick.system.certainty) ? quick.system.value : undefined);
    // Os prints da conversa vão junto do pedido (ideia 3): a IA lê e o card leva anexado.
    const images = await imagesOf(batch);
    // E os arquivos anexados (17/12): baixados quando dá; senão, o link vai para o card.
    const files = await filesOf(batch);
    const fresh = read();
    write({ ...fresh, inbox: [{ ...item, ...(from ? { from } : {}), ...(systemId ? { systemId } : {}), ...(images.length > 0 ? { images } : {}), ...(files.length > 0 ? { files } : {}), suggestion }, ...fresh.inbox] });
    write(recordDone(read(), { kind: 'request-made', text: t.done.did.requestMade(from ?? ''), undo: { kind: 'discard-request', inboxId: item.id } }, host.context()));
    // Uma resposta com pouca certeza (amarela): o Automático não pega o pedido sozinho; ele espera a pessoa olhar.
    if (!triageNeedsLook(quick)) host.received(item.id);
    return true;
  }

  /** Com TEAMS_CARD em "fazer": as tarefas que vieram do Teams há pouco ganham o card no board, com o tipo que a IA escolheu. */
  function createWantedCards(): void {
    const snapshot = read();
    if (variableValue(snapshot.variables, 'TEAMS_CARD') !== 'fazer' || !snapshot.features.cardsCreate) return;
    const since = now().getTime() - CARD_WINDOW_MS;
    const wanted = snapshot.tasks.filter(
      (task: Task) =>
        (task.origin?.request.source === 'teams' || task.origin?.request.source === 'email') &&
        task.cardId === undefined &&
        !task.cardCreation &&
        task.systemId !== undefined &&
        Date.parse(task.origin.createdAt) >= since &&
        !cardTried.has(task.id),
    );
    for (const task of wanted) {
      cardTried.add(task.id);
      void host.createCard(task.id).catch(() => undefined);
    }
  }

  async function readMessages(): Promise<void> {
    const teams = services.teams;
    const connection = connected.connectionOf(read(), 'teams');
    if (!teams || connection?.status !== 'connected') return;
    const started = now();
    const since = connection.messagesReadAt ?? new Date(started.getTime() - TEAMS_FIRST_LOOK_MS).toISOString();
    let messages;
    try {
      const homologGroup = host.homolog?.groupChatId();
      messages = await teams.messagesSince({ since, ...(homologGroup ? { alsoChats: [homologGroup] } : {}) });
    } catch (error) {
      if (isAbort(error)) return;
      // O que só a pessoa pode consertar (um login vencido, a permissão que falta) aparece na conexão; a rede que vai e volta, não.
      if (error instanceof ConnectError && (error.kind.startsWith('m365-') || error.kind.startsWith('teams-'))) {
        const current = connected.connectionOf(read(), 'teams');
        write(connected.patchConnection(read(), 'teams', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: { kind: error.kind, detail: error.detail } }));
      }
      throw error;
    }

    // As respostas no grupo de homologação vão para os posts de teste, nunca viram pedido.
    // Conversa solta que entrou antes deste filtro ("oi, tudo bem?") sai de "Minhas tarefas" e de "Para aprovar".
    const cleaned = withoutChatter(read());
    if (cleaned !== read()) write(cleaned);

    const homologChat = host.homolog?.groupChatId();
    if (homologChat) {
      const answers = messages.filter((message) => message.chatId === homologChat);
      messages = messages.filter((message) => message.chatId !== homologChat);
      if (answers.length > 0) await host.homolog!.received(answers).catch(() => undefined);
    }

    // Pedido só vem de conversa individual: grupo fica de fora, sempre.
    messages = messages.filter((message) => !message.group);
    const seen = seenMessageIds(read());
    const fresh = messages.filter((message) => !seen.has(message.id) && !triaged.has(message.id));
    for (const message of fresh) triaged.add(message.id);
    // Só as mais recentes ficam lembradas: as antigas já ficaram para trás da próxima leitura.
    for (const old of [...triaged].slice(0, Math.max(0, triaged.size - MAX_TRIAGED))) triaged.delete(old);
    const batches = batchMessages(fresh);
    const cardTypes = batches.length > 0 ? await cardTypeNames(read(), services) : [];
    let requests = 0;
    for (const batch of batches) {
      if (disposed) return;
      if (await handle(batch, cardTypes)) requests++;
    }

    const overlap = new Date(started.getTime() - OVERLAP_MS).toISOString();
    const readAt = overlap > since ? overlap : since;
    const current = connected.connectionOf(read(), 'teams');
    if (current?.status === 'connected') {
      write(
        connected.patchConnection(read(), 'teams', {
          ...current,
          messagesReadAt: readAt,
          checkedAt: host.context().now,
          // A última leitura que trouxe algo fica dita no cartão da conexão.
          detail: fresh.length > 0 ? t.teamsAgent.lastRead(fresh.length, requests) : current.detail,
        }),
      );
    }
    createWantedCards();
  }

  /**
   * Os e-mails do Outlook (18/12): com o login do Microsoft 365 ativo, os que
   * chegaram desde a última leitura e são para a pessoa (marcada com @, ou em
   * "Para" numa lista curta) passam pelo mesmo caminho das mensagens do Teams:
   * conversa solta fica de fora, a IA decide se é pedido, o pedido entra em
   * "Minhas tarefas" com o tipo do card. Só lido: nada vai para o Outlook.
   * Sem a permissão Mail.Read, para de tentar até a pessoa conectar de novo.
   */
  async function readMail(): Promise<void> {
    const mail = services.mail;
    const login = connected.connectionOf(read(), 'calendar');
    const teamsOn = connected.connectionOf(read(), 'teams')?.status === 'connected';
    if (!mail || !login || login.mailBlocked || (login.status !== 'connected' && !teamsOn)) return;
    const started = now();
    const since = login.mailReadAt ?? new Date(started.getTime() - MAIL_FIRST_LOOK_MS).toISOString();
    let messages;
    let me: string | undefined;
    try {
      me = await mail.myAddress?.().catch(() => undefined);
      messages = await mail.messagesSince({ since });
    } catch (error) {
      if (isAbort(error)) return;
      // Sem Mail.Read: o cartão do Microsoft 365 diz o que pedir à TI, e o app para de perguntar.
      if (error instanceof ConnectError && error.kind === 'mail-no-read') write(connected.patchMail(read(), { mailBlocked: true }));
      throw error;
    }
    const seen = seenMessageIds(read());
    const fresh = messages.filter((message) => isMailForMe(message, { ...(me ? { address: me } : {}) })).map(mailBatchOf).filter((batch) => !batch.messageIds.some((id) => seen.has(id) || triaged.has(id)));
    for (const batch of fresh) for (const id of batch.messageIds) triaged.add(id);
    const cardTypes = fresh.length > 0 ? await cardTypeNames(read(), services) : [];
    for (const batch of fresh) {
      if (disposed) return;
      await handle(batch, cardTypes);
    }
    const overlap = new Date(started.getTime() - OVERLAP_MS).toISOString();
    write(connected.patchMail(read(), { mailReadAt: overlap > since ? overlap : since }));
    createWantedCards();
  }

  async function readAll(): Promise<void> {
    // O Teams e o e-mail, um depois do outro: a falha de um não impede o outro.
    let failed: unknown;
    await readMessages().catch((error: unknown) => (failed = error));
    await readMail().catch((error: unknown) => (failed ??= error));
    if (failed !== undefined) throw failed;
  }

  return {
    refreshTeams() {
      reading ??= readAll().finally(() => {
        reading = null;
      });
      return reading;
    },
    dispose() {
      disposed = true;
    },
  };
}
