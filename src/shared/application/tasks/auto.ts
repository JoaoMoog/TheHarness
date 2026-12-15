import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { InboxItem, Task } from '../../domain/model';
import { ORGANIZE_CREDITS, aiPaused, canAfford, canUndo, prevalidationBlocker, runCeiling } from '../../domain/tasks/auto';
import { organizeInputOf, organizeTextOf, readOrganizeAnswer, rulesDraft } from '../../domain/tasks/organize';
import type { Organized } from '../../domain/tasks/organize';
import { withAutomaticCredits } from '../../domain/tasks/usage';
import * as auto from '../../domain/tasks/auto-state';
import * as brain from '../../domain/brain/brain-state';
import * as connected from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import { cardRequired } from '../../domain/tasks/card-required';
import { t } from '../../presentation/textos';
import { CONNECTION_PROBLEMS, ORGANIZE_TIMEOUT_MS } from '../connections/connected';
import type { ConnectedActions } from '../connections/connected';
import { meaningFor } from '../brain/meaning';
import { ConnectError, isAbort } from '../ports';
import type { OrganizeAnswer, Services } from '../ports';
import { aiOf } from '../ai/ai';
import { cardTypeNames } from './card-types';

/**
 * Automático: o que chega vira tarefa sem nenhum clique. Um pedido é lido pela
 * IA (ou por regras simples, quando a IA não está lá ou os créditos do dia
 * acabaram), vira tarefa, e o código da tarefa é lido quando dá. "Virar tarefa"
 * faz exatamente o mesmo com um clique, com o Automático ligado ou não.
 *
 * Duas filas, uma coisa por vez em cada: ler pedidos (segundos) e ler o código
 * das tarefas que o Automático criou (minutos), para que uma leitura longa nunca
 * segure o próximo pedido. Toda resposta é conferida com o retrato do jeito que
 * ele está quando ela chega: o que foi descartado, virou pendência ou mudou
 * nesse meio-tempo fica como a pessoa deixou.
 */

export interface AutoHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** A pré-validação: o Automático a inicia e espera que ela termine. */
  connected: Pick<ConnectedActions, 'beginPrevalidation' | 'cancelPrevalidation'>;
}

export type AutoActions = Pick<MaestroApi, 'makeTask' | 'undoTask' | 'editTask'> & {
  /** Chegou um pedido: pego da tela, colado ou escrito. O Automático o pega, quando está ligado. */
  received(inboxId: string): void;
  /** Um pedido mudou: um que só tinha um print e agora tem palavras pode ser pego. `before` é como ele era. */
  edited(inboxId: string, before: InboxItem | undefined): void;
  /** Cards que acabaram de chegar do Azure, como tarefas: com o Automático ligado, o código deles também é lido. */
  cardsArrived(taskIds: string[]): void;
  /** As conexões ou os ajustes mudaram: o que estava esperando pode seguir agora. */
  kick(): void;
  /** Na abertura: retoma o que estava na fila quando o app fechou. */
  resume(): void;
  dispose(): void;
};

/** Por que uma leitura foi parada quando a pessoa escolheu "Criar sem a IA" no meio dela. */
const TOOK_OVER = 'took-over';

export function autoActions(host: AutoHost): AutoActions {
  const { read, write, services } = host;
  const now = (): Date => new Date(host.context().now);
  let disposed = false;
  /** O pedido que o Automático está lendo agora, e como parar essa leitura. */
  let organizing: { inboxId: string; controller: AbortController; done: Promise<Task | null> } | null = null;
  /** Pedidos sendo lidos porque a pessoa clicou em "Virar tarefa": um clique não espera na fila. */
  const clicked = new Map<string, { controller: AbortController; done: Promise<Task | null> }>();
  /** A tarefa cujo código o Automático está lendo agora. */
  let reading: string | null = null;

  /**
   * O que a mensagem disse que vale a pena lembrar vai para o juiz do Cérebro,
   * dizendo quem disse, quando a pessoa permite.
   */
  function learnFromMessage(organized: Organized | null, from: { by?: string; taskId: string; systemId?: string }): void {
    const ideas = organized && organized.kind !== 'not-a-request' ? organized.remember : undefined;
    const settings = read().settings;
    if (!ideas?.length || !settings.learnAlone || !settings.learnFromMessages) return;
    write(brain.learnAll(read(), brain.ideasFromMessage(ideas, from), host.context()));
  }

  const requestOf = (inboxId: string): InboxItem | undefined => read().inbox.find((item) => item.id === inboxId);
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((task) => task.id === taskId);
  /** Dá para perguntar à IA agora: há um serviço, o Copilot está conectado e não há nada de errado com ele. */
  const aiReady = (snapshot: Snapshot): boolean => Boolean(aiOf(services, snapshot)) && snapshot.features.organize;

  /* ------------------------------------------------------- lendo pedidos */

  /**
   * Pergunta à IA sobre um pedido. `organized` é `null` quando a IA não foi
   * perguntada, não conseguiu responder ou foi parada; `paused`, quando o que a
   * parou foi a conexão, que a pessoa precisa consertar.
   */
  async function askAi(
    item: InboxItem,
    automatic: boolean,
    signal: AbortSignal,
  ): Promise<{ organized: Organized | null; credits: number; paused?: boolean }> {
    const snapshot = read();
    // O Automático só gasta o que cabe no dia; um clique é a própria pessoa pedindo.
    const ai = aiOf(services, snapshot);
    if (!ai || !aiReady(snapshot) || (automatic && !canAfford(snapshot, ORGANIZE_CREDITS, now()))) return { organized: null, credits: 0 };
    let answered: OrganizeAnswer;
    let cardTypes: string[] = [];
    try {
      const meaning = await meaningFor(snapshot, services, organizeTextOf(item));
      cardTypes = await cardTypeNames(snapshot, services);
      answered = await ai.service.organize(organizeInputOf(snapshot, item, now(), meaning, { cardTypes }), AbortSignal.any([signal, AbortSignal.timeout(ORGANIZE_TIMEOUT_MS)]));
    } catch (error) {
      if (signal.aborted || isAbort(error)) return { organized: null, credits: 0 };
      if (error instanceof ConnectError && CONNECTION_PROBLEMS.has(error.kind)) {
        // A conexão mostra o que está errado; até isso ser consertado, os recursos que precisam dela ficam desligados.
        const current = connected.connectionOf(read(), ai.id);
        write(
          connected.patchConnection(read(), ai.id, {
            status: 'attention',
            account: current?.account,
            detail: current?.detail ?? '',
            problem: { kind: error.kind, detail: error.detail },
          }),
        );
        return { organized: null, credits: 0, paused: true };
      }
      // Sem rede, ou demorou demais: as regras simples escrevem a tarefa.
      return { organized: null, credits: 0 };
    }
    const latest = read();
    const still = latest.inbox.find((candidate) => candidate.id === item.id) ?? item;
    return { organized: readOrganizeAnswer(answered.answer, latest, still, now(), cardTypes), credits: answered.credits };
  }

  /** Soma o que custou ler um pedido: ao mês, e ao dia quando foi o Automático. */
  function spend(credits: number, automatic: boolean): void {
    if (credits <= 0) return;
    const snapshot = read();
    const month = { ...snapshot.aiUsage, used: snapshot.aiUsage.used + Math.ceil(credits) };
    write(withOutsideSpend({ ...snapshot, aiUsage: automatic ? withAutomaticCredits(month, credits, now()) : month }, 'organize', credits, host.context().now));
  }

  /**
   * Transforma um pedido em tarefa (ou o põe como pendência, ou o deixa, quando
   * o Automático viu que não é trabalho novo). Nunca lança erro: um pedido que
   * ele não consegue tratar fica na Caixa de entrada, dizendo por quê.
   */
  async function handle(inboxId: string, controller: AbortController, { withoutAi = false }: { withoutAi?: boolean } = {}): Promise<Task | null> {
    const item = requestOf(inboxId);
    if (!item) return null;
    const byAutomatic = item.auto?.trigger !== 'click';
    write(auto.markOrganizing(read(), inboxId, host.context().now));

    // Um rascunho guardado de antes (uma tarefa desfeita, com o que a pessoa corrigiu) é usado como está: a IA não é perguntada de novo.
    const { organized, credits, paused } =
      withoutAi || item.suggestion ? { organized: null, credits: 0 } : await askAi(item, byAutomatic, controller.signal);
    spend(credits, byAutomatic);
    if (disposed) return null;
    // "Criar sem a IA" enquanto a IA ainda o lia: daqui em diante é o clique da pessoa.
    const tookOver = controller.signal.aborted && controller.signal.reason === TOOK_OVER;
    const automatic = byAutomatic && !tookOver;
    const latest = read();
    const still = latest.inbox.find((candidate) => candidate.id === inboxId);
    // Descartado, ou posto como pendência à mão, enquanto era lido.
    if (!still) return null;
    if (automatic && paused) {
      // A conexão precisa da pessoa: o pedido espera a IA voltar, em vez de ir para as regras simples.
      write(auto.backInLine(latest, inboxId, host.context().now));
      return null;
    }

    if (automatic && organized?.kind === 'not-a-request') {
      write(auto.markLeft(latest, inboxId, 'not-a-request', organized.why, host.context().now));
      return null;
    }
    if (automatic && organized?.kind === 'follow-up' && latest.tasks.some((task) => task.id === organized.taskId)) {
      // Ele é de uma tarefa em andamento: vira pendência dela, como a pessoa teria feito.
      const filed = change.attachRequestToTask(auto.setRequestStep(latest, inboxId, undefined), inboxId, organized.taskId, host.context());
      write(filed.snapshot);
      learnFromMessage(organized, { by: still.from, taskId: organized.taskId, systemId: taskOf(organized.taskId)?.systemId });
      return null;
    }

    const draft = organized?.kind === 'new' ? organized.draft : (still.suggestion ?? rulesDraft(still, latest, now()));
    if (automatic && cardRequired(latest)) {
      // Tarefa sempre no Azure: sozinho, o Automático só deixa o pedido entendido. O card (e a tarefa) esperam o
      // clique da pessoa em "Criar card no Azure", com o rascunho para conferir; o pedido aparece em "Para aprovar".
      const from = still.from ?? (organized?.kind === 'new' ? organized.requestedBy : undefined);
      write(
        auto.setRequestStep(
          { ...latest, inbox: latest.inbox.map((each) => (each.id === inboxId ? { ...each, suggestion: draft, ...(from ? { from } : {}) } : each)) },
          inboxId,
          undefined,
        ),
      );
      return null;
    }
    const made = auto.createTaskFromRequest(
      auto.setRequestStep(latest, inboxId, undefined),
      inboxId,
      draft,
      {
        automatic,
        draftBy: organized?.kind === 'new' ? 'ai' : still.suggestion ? 'person' : 'rules',
        requestedBy: organized?.kind === 'new' ? organized.requestedBy : undefined,
      },
      host.context(),
    );
    write(made.snapshot);
    // Sozinho (o Automático): vai para "O que o Maestro fez", com "Desfazer" (o pedido volta para a Caixa de entrada).
    if (automatic) {
      write(recordDone(read(), { kind: 'task-made', text: t.done.did.taskMade(made.result.title), taskId: made.result.id, undo: { kind: 'remove-task', taskId: made.result.id } }, host.context()));
    }
    learnFromMessage(organized, { by: made.result.requestedBy ?? still.from, taskId: made.result.id, systemId: made.result.systemId });
    // Sem a IA, o código dela só é lido quando a pessoa pede.
    if (!withoutAi && !tookOver) readCodeOf(made.result.id, automatic);
    return taskOf(made.result.id) ?? made.result;
  }

  /** O próximo pedido na fila do Automático, os mais antigos primeiro. */
  function organizeNext(): void {
    const snapshot = read();
    if (disposed || organizing || !snapshot.settings.automatic || aiPaused(snapshot)) return;
    const next = snapshot.inbox
      .filter((item) => item.auto?.step === 'queued' && item.auto.trigger === 'auto')
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))[0];
    if (!next) return;
    const controller = new AbortController();
    const done = handle(next.id, controller).catch(() => null);
    organizing = { inboxId: next.id, controller, done };
    void done.finally(() => {
      if (organizing?.inboxId === next.id) organizing = null;
      organizeNext();
    });
  }

  /* --------------------------------------------------- lendo o código */

  /** Não dá para ler código nenhum: a IA não está conectada, ou os repositórios deste computador não estão. */
  const unreadable = (snapshot: Snapshot): 'ai-off' | 'no-code' | undefined =>
    !aiOf(services, snapshot) || !snapshot.features.organize ? 'ai-off' : !snapshot.features.prevalidate ? 'no-code' : undefined;

  /**
   * Depois que uma tarefa é criada: o código dela é lido quando nada impede. Um
   * clique começa na hora; o Automático a põe na fila dele, dentro dos créditos
   * do dia. O que impede é dito na tarefa.
   */
  function readCodeOf(taskId: string, automatic: boolean): void {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) return;
    // Enquanto a conexão é consertada, a leitura do Automático espera por ela na fila.
    const waitsForAi = automatic && aiPaused(snapshot);
    const blocker = waitsForAi ? prevalidationBlocker(snapshot, task.systemId) : unreadable(snapshot) ?? prevalidationBlocker(snapshot, task.systemId);
    if (blocker) {
      write(auto.noteWaiting(snapshot, taskId, blocker));
      return;
    }
    if (!automatic) {
      write(auto.noteWaiting(snapshot, taskId, undefined));
      host.connected.beginPrevalidation(taskId);
      return;
    }
    // Desligado enquanto o pedido era lido: o código espera o clique da pessoa.
    if (!snapshot.settings.automatic) {
      write(auto.noteWaiting(snapshot, taskId, undefined));
      return;
    }
    if (!canAfford(snapshot, runCeiling(snapshot), now())) {
      write(auto.noteWaiting(snapshot, taskId, 'daily-limit'));
      return;
    }
    const context = host.context();
    write(connected.queuePrevalidation(auto.noteWaiting(snapshot, taskId, undefined), taskId, { runId: context.newId('pv'), startedAt: context.now }));
    prevalidateNext();
  }

  /** A próxima tarefa esperando na fila do Automático para ter o código lido, as mais antigas primeiro. */
  function prevalidateNext(): void {
    const snapshot = read();
    if (disposed || reading || !snapshot.settings.automatic || aiPaused(snapshot)) return;
    const next = snapshot.tasks
      .filter((task) => task.prevalidation?.status === 'queued')
      .sort((a, b) => (a.prevalidation?.startedAt ?? '').localeCompare(b.prevalidation?.startedAt ?? ''))[0];
    if (!next) return;
    // Conferido de novo: desde que ela entrou na fila, a IA ou o código podem ter sumido, ou os créditos do dia, acabado.
    const waiting = unreadable(snapshot) ?? (canAfford(snapshot, runCeiling(snapshot), now()) ? undefined : 'daily-limit');
    if (waiting) {
      write(auto.noteWaiting(connected.endQueuedPrevalidation(snapshot, next.id), next.id, waiting));
      prevalidateNext();
      return;
    }
    reading = next.id;
    let done: Promise<void>;
    try {
      done = host.connected.beginPrevalidation(next.id, { automatic: true }).done;
    } catch {
      done = Promise.resolve();
    }
    void done.finally(() => {
      if (reading === next.id) reading = null;
      prevalidateNext();
    });
  }

  /* -------------------------------------------------------------- ações */

  function kick(): void {
    // Desligado: o que só esperava na fila é liberado; o que já começou vai até o fim.
    if (!read().settings.automatic) {
      write(auto.dropQueue(read()));
      return;
    }
    organizeNext();
    prevalidateNext();
  }

  return {
    received(inboxId) {
      const snapshot = read();
      const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
      // Só com o Automático ligado; um print sem palavras espera a pessoa dizer o que é.
      if (!item || !snapshot.settings.automatic || item.text === t.pick.noText) return;
      write(auto.queueRequest(snapshot, inboxId, 'auto', host.context().now));
      organizeNext();
    },

    edited(inboxId, before) {
      const item = requestOf(inboxId);
      // Só palavras dadas a um print que não tinha nenhuma: a correção de um pedido já lido é só uma correção.
      if (!item || item.auto || before?.text !== t.pick.noText || item.text === t.pick.noText || !read().settings.automatic) return;
      write(auto.queueRequest(read(), inboxId, 'auto', host.context().now));
      organizeNext();
    },

    async makeTask(inboxId, options = {}) {
      const running = organizing?.inboxId === inboxId ? organizing : clicked.get(inboxId);
      if (running) {
        // Já está sendo lido: "Criar sem a IA" para a leitura e as regras o escrevem; senão, a tarefa dele é a resposta.
        if (!options.withoutAi) return running.done;
        running.controller.abort(TOOK_OVER);
        const made = await running.done;
        if (made) return made;
        const task = read().tasks.find((candidate) => candidate.origin?.request.id === inboxId);
        if (task) return task;
      }
      if (!requestOf(inboxId)) return null;
      write(auto.queueRequest(read(), inboxId, 'click', host.context().now));
      // Um clique não espera na fila do Automático.
      const controller = new AbortController();
      const done = handle(inboxId, controller, { withoutAi: options.withoutAi }).finally(() => clicked.delete(inboxId));
      clicked.set(inboxId, { controller, done });
      return done;
    },

    async undoTask(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task || !canUndo(snapshot, task)) return;
      if (task.prevalidation?.status === 'running' || task.prevalidation?.status === 'queued') await host.connected.cancelPrevalidation(taskId);
      write(auto.returnTaskToInbox(read(), taskId).snapshot);
    },

    async editTask(taskId, patch) {
      const before = taskOf(taskId);
      if (!before) throw new Error(`Unknown task "${taskId}".`);
      write(auto.editTask(read(), taskId, patch, host.context()));
      // Uma tarefa que a IA rascunhou, posta em outro sistema: pedidos parecidos com ela são desse sistema.
      const after = taskOf(taskId);
      const idea = after && read().settings.learnAlone ? brain.ideaFromEdit(read(), before, after) : null;
      if (idea) write(brain.learnAll(read(), [idea], host.context()));
      // O sistema que faltava: agora o código pode ser lido (a pessoa pediu, ao escolhê-lo).
      if (patch.systemId && !before.systemId && !before.prevalidation) readCodeOf(taskId, false);
    },

    cardsArrived(taskIds) {
      if (!read().settings.automatic) return;
      for (const taskId of taskIds) readCodeOf(taskId, true);
    },

    kick,

    resume() {
      write(auto.resumeAfterRestart(read(), host.context().now));
      kick();
    },

    dispose() {
      disposed = true;
      organizing?.controller.abort();
      for (const { controller } of clicked.values()) controller.abort();
    },
  };
}
