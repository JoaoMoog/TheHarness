import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { CapturedImage, InboxItem, Task } from '@shared/domain/model';
import { createEngine } from '@shared/application/engine';
import type { Engine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { toPersisted } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { AiService, Services } from '@shared/application/ports';
import { aiPaused, automaticBudget, canAfford, canUndo, prevalidationBlocker } from '@shared/domain/tasks/auto';
import { dayOf } from '@shared/domain/tasks/usage';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import * as auto from '@shared/domain/tasks/auto-state';
import { t } from '@shared/presentation/textos';

/**
 * Automático: o que chega vira tarefa sem nenhum clique, com o mesmo código
 * que o app de verdade roda, uma IA de mentira e dados guardados na memória.
 * Quarta-feira, 25 de novembro de 2026, 9:30.
 */

const NOW = new Date(2026, 10, 25, 9, 30);
const TODAY = dayOf(NOW);
const PROJECTS = buildSampleSnapshot(NOW).azureProjects;
const PRINT: CapturedImage = { src: 'harness-image://pedido-1.png', width: 640, height: 220 };
const REQUEST = {
  text: 'Oi! O relatório de pagamentos do mês está saindo sem os estornos. Consegue ver isso até sexta?',
  from: 'Marina Duarte',
  source: 'teams',
  systemId: 'portal',
} as const;

const until = async (check: () => boolean, ms = 3000): Promise<void> => {
  const giveUpAt = Date.now() + ms;
  while (!check()) {
    if (Date.now() > giveUpAt) throw new Error('waited too long');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};
/** Tempo bastante para que tudo o que fosse acontecer já tenha acontecido. */
const settle = (ms = 40): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Ai = AiService;

/** Uma IA que conta o que lhe pedem e quantas leituras faz ao mesmo tempo. */
function counted(ai: Ai) {
  const count = { organize: 0, prevalidate: 0, organizing: 0, reading: 0, mostOrganizing: 0, mostReading: 0 };
  const wrapped: Ai = {
    ...ai,
    async organize(input, signal) {
      count.organize++;
      count.mostOrganizing = Math.max(count.mostOrganizing, ++count.organizing);
      try {
        return await ai.organize(input, signal);
      } finally {
        count.organizing--;
      }
    },
    async prevalidate(input, progress, signal) {
      count.prevalidate++;
      count.mostReading = Math.max(count.mostReading, ++count.reading);
      try {
        return await ai.prevalidate(input, progress, signal);
      } finally {
        count.reading--;
      }
    },
  };
  return { count, ai: wrapped };
}

interface Start {
  automatic?: boolean;
  /** Quanto tempo leva cada passo de mentira da IA. */
  delayMs?: number;
  /** Muda a IA; `null` para nenhuma. */
  ai?: ((ai: Ai) => Ai) | null;
  /** Muda o que estava no disco antes de o app abrir. */
  before?: (state: PersistedState) => void;
  /**
   * O Azure ligado (cria cards): o Automático só deixa o pedido entendido, e a
   * tarefa nasce como card com o clique da pessoa. Desligado (o padrão destes
   * testes), a tarefa é criada neste computador, como sem o Azure.
   */
  azure?: boolean;
}

/** O app abrindo com os dados de exemplo, com o Automático ligado, a não ser que se diga outra coisa. */
async function open({ automatic = true, delayMs = 0, ai, before, azure = false }: Start = {}): Promise<Engine> {
  const state = toPersisted(buildSampleSnapshot(NOW), NOW);
  state.settings = { ...state.settings, automatic };
  if (!azure) state.connections = state.connections.map((connection) => (connection.id === 'azure' ? { ...connection, status: 'disconnected' } : connection)) as PersistedState['connections'];
  before?.(state);
  const fakes = createFakeServices({ delayMs, projects: () => PROJECTS });
  const services: Services = { ...fakes, ...(azure ? {} : { azure: undefined }), ai: ai === null ? undefined : ai ? ai(fakes.ai!) : fakes.ai };
  let sequence = 0;
  return createEngine({ store: createMemoryStore(state), now: () => NOW, newId: (prefix) => `${prefix}-${++sequence}`, services });
}

const taskFrom = (engine: Engine, inboxId: string): Task | undefined => engine.getSnapshot().tasks.find((task) => task.origin?.request.id === inboxId);
const requestOf = (engine: Engine, inboxId: string): InboxItem | undefined => engine.getSnapshot().inbox.find((item) => item.id === inboxId);
const statusOf = (engine: Engine, taskId: string): string | undefined => engine.getSnapshot().tasks.find((task) => task.id === taskId)?.prevalidation?.status;

describe('Automático, desligado', () => {
  it('não faz nada: o que chega espera na Caixa de entrada, e a IA não é consultada', async () => {
    const { count, ai } = counted(createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!);
    const engine = await open({ automatic: false, ai: () => ai });
    const item = await engine.addInboxItem({ ...REQUEST, images: [PRINT] });
    await settle();
    expect(requestOf(engine, item.id)).toEqual(item);
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(count.organize + count.prevalidate).toBe(0);
  });
});

describe('Automático, com o Azure ligado (tarefa sempre no Azure)', () => {
  it('só deixa o pedido entendido: nenhuma tarefa nasce neste computador, e o pedido espera em "Para aprovar"', async () => {
    const engine = await open({ azure: true });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => requestOf(engine, item.id)?.suggestion !== undefined && requestOf(engine, item.id)?.auto === undefined);
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(requestOf(engine, item.id)?.suggestion?.title).toBeTruthy();
    const { forApproval } = await import('@shared/domain/control/room');
    expect(forApproval(engine.getSnapshot(), NOW, null).some((each) => each.kind === 'request' && each.inboxId === item.id)).toBe(true);
  });
});

describe('Automático, ligado', () => {
  it('transforma um pedido novo numa tarefa escrita pela IA, guarda os prints e lê o código dela', async () => {
    const engine = await open();
    const seen = new Set<string>();
    engine.subscribe(() => {
      const status = engine.getSnapshot().tasks.find((task) => task.origin?.request.id)?.prevalidation?.status;
      if (status) seen.add(status);
    });
    const item = await engine.addInboxItem({ ...REQUEST, images: [PRINT], messageIds: ['1001', '1002'] });
    await until(() => taskFrom(engine, item.id)?.prevalidation?.status === 'done');

    const snapshot = engine.getSnapshot();
    const task = taskFrom(engine, item.id)!;
    expect(requestOf(engine, item.id)).toBeUndefined();
    expect(task).toMatchObject({
      stage: 'todo',
      systemId: 'portal',
      requestedBy: 'Marina Duarte',
      origin: { draftBy: 'ai', automatic: true, request: { id: item.id, text: REQUEST.text, images: [PRINT], messageIds: ['1001', '1002'] } },
    });
    expect(task.origin?.waiting).toBeUndefined();
    // O mais novo primeiro: a primeira coisa que aconteceu com ela fica no fim.
    expect(task.history.at(-1)?.text).toBe(t.auto.createdBy('Marina Duarte'));
    // Ela esperou na fila antes de ser lida, e a leitura do Automático fica marcada como tal.
    expect([...seen]).toEqual(expect.arrayContaining(['queued', 'running', 'done']));
    expect(task.prevalidation).toMatchObject({ automatic: true, status: 'done' });
    // A leitura do pedido (menos de um crédito) e a do código contam para o dia e para o mês.
    const spent = 1 + task.prevalidation!.credits!;
    expect(snapshot.aiUsage.automatic).toEqual({ day: TODAY, used: spent });
    expect(snapshot.aiUsage.used).toBe(buildSampleSnapshot(NOW).aiUsage.used + spent);
  });

  it('arquiva uma mensagem sobre uma tarefa em andamento como pendência dela', async () => {
    const engine = await open();
    const item = await engine.addInboxItem({ text: 'Na aprovação em lote, o botão precisa pedir confirmação antes.', from: 'Carlos Lima', source: 'teams' });
    await until(() => engine.getSnapshot().pending.some((pending) => pending.id === item.id));
    expect(engine.getSnapshot().pending.find((pending) => pending.id === item.id)).toMatchObject({ taskId: 't-5120', from: 'Carlos Lima' });
    expect(requestOf(engine, item.id)).toBeUndefined();
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('deixa na Caixa de entrada o que não é pedido, dizendo por quê', async () => {
    const engine = await open();
    const item = await engine.addInboxItem({ text: 'Obrigado!', from: 'Marina Duarte', source: 'teams' });
    await until(() => requestOf(engine, item.id)?.auto?.step === 'not-a-request');
    expect(requestOf(engine, item.id)?.auto).toMatchObject({ trigger: 'auto', why: 'É só um agradecimento.' });
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('escreve a tarefa com regras simples quando a IA não consegue responder, ou quando não há IA', async () => {
    const offline = await open({
      ai: (ai) => ({
        ...ai,
        organize: async () => {
          throw new ConnectError('offline');
        },
      }),
    });
    const item = await offline.addInboxItem(REQUEST);
    await until(() => Boolean(taskFrom(offline, item.id)));
    expect(taskFrom(offline, item.id)).toMatchObject({ systemId: 'portal', origin: { draftBy: 'rules', automatic: true } });
    expect(offline.getSnapshot().aiUsage.automatic).toBeUndefined();

    const without = await open({ ai: null });
    const alone = await without.addInboxItem(REQUEST);
    await until(() => Boolean(taskFrom(without, alone.id)));
    // Sem a IA, ninguém lê o código; a tarefa diz isso.
    expect(taskFrom(without, alone.id)).toMatchObject({ origin: { draftBy: 'rules', waiting: 'ai-off' } });
    expect(taskFrom(without, alone.id)?.prevalidation).toBeUndefined();
  });

  it('pausa quando a conexão com o Copilot precisa da pessoa, e continua quando ela volta', async () => {
    let refuse = true;
    const engine = await open({
      ai: (ai) => ({
        ...ai,
        organize: async (input, signal) => {
          if (refuse) throw new ConnectError('token-invalid');
          return ai.organize(input, signal);
        },
      }),
    });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => engine.getSnapshot().connections.find((connection) => connection.id === 'copilot')?.status === 'attention');
    await settle();
    // O pedido espera pela IA, em vez de ser escrito com as regras simples.
    expect(requestOf(engine, item.id)?.auto).toMatchObject({ step: 'queued', attempts: 0 });
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(aiPaused(engine.getSnapshot())).toBe(true);
    // O que chega nesse meio-tempo também espera.
    const second = await engine.addInboxItem({ ...REQUEST, text: 'O extrato em PDF não abre no celular.' });
    await settle();
    expect(requestOf(engine, second.id)?.auto?.step).toBe('queued');

    refuse = false;
    await engine.testConnection('copilot');
    await until(() => Boolean(taskFrom(engine, item.id)) && Boolean(taskFrom(engine, second.id)));
    expect(taskFrom(engine, item.id)?.origin?.draftBy).toBe('ai');
  });

  it('lê um pedido por vez, e o código de uma tarefa por vez', async () => {
    const tracked = counted(createFakeServices({ delayMs: 15, projects: () => PROJECTS }).ai!);
    const engine = await open({
      delayMs: 15,
      ai: () => tracked.ai,
      before: (state) => {
        state.variables = { ...state.variables, COPILOT_LIMITE_DIA: { value: '1000', source: 'you' } };
      },
    });
    const items = await Promise.all(
      ['O relatório de estornos não abre.', 'O boleto sai com a data errada.', 'O extrato em PDF não tem o total.'].map((text) =>
        engine.addInboxItem({ ...REQUEST, text }),
      ),
    );
    await until(() => items.every((item) => taskFrom(engine, item.id)?.prevalidation?.status === 'done'), 8000);
    expect(tracked.count).toMatchObject({ organize: 3, prevalidate: 3, mostOrganizing: 1, mostReading: 1 });
    // O mais antigo primeiro.
    const order = items.map((item) => taskFrom(engine, item.id)!.prevalidation!.finishedAt!);
    expect([...order].sort()).toEqual(order);
  });

  it('respeita o limite do dia: o código espera um clique, e passado o limite as regras escrevem a tarefa', async () => {
    // Sobram 40: dá para ler um pedido (30), não para ler código (50).
    const tight = await open({
      before: (state) => {
        state.variables = { ...state.variables, COPILOT_LIMITE_DIA: { value: '60', source: 'you' } };
        state.aiUsage = { ...state.aiUsage, automatic: { day: TODAY, used: 20 } };
      },
    });
    const item = await tight.addInboxItem(REQUEST);
    await until(() => Boolean(taskFrom(tight, item.id)));
    await settle();
    expect(taskFrom(tight, item.id)).toMatchObject({ origin: { draftBy: 'ai', waiting: 'daily-limit' } });
    expect(taskFrom(tight, item.id)?.prevalidation).toBeUndefined();

    // Sobram 25: não cabe nem a leitura de um pedido.
    const spent = await open({
      before: (state) => {
        state.variables = { ...state.variables, COPILOT_LIMITE_DIA: { value: '100', source: 'you' } };
        state.aiUsage = { ...state.aiUsage, automatic: { day: TODAY, used: 75 } };
      },
    });
    const late = await spent.addInboxItem(REQUEST);
    await until(() => Boolean(taskFrom(spent, late.id)));
    expect(taskFrom(spent, late.id)).toMatchObject({ origin: { draftBy: 'rules', waiting: 'daily-limit' } });
    expect(spent.getSnapshot().aiUsage.automatic).toEqual({ day: TODAY, used: 75 });

    // Um clique é a pessoa pedindo: não conta no dia do Automático.
    const clicked = await spent.makeTask('in-2');
    expect(clicked?.origin).toMatchObject({ draftBy: 'ai', automatic: false });
    await until(() => statusOf(spent, clicked!.id) === 'done');
    expect(spent.getSnapshot().aiUsage.automatic).toEqual({ day: TODAY, used: 75 });

    // O gasto de ontem fica com ontem.
    const nextDay = await open({
      before: (state) => {
        state.aiUsage = { ...state.aiUsage, automatic: { day: '2026-11-24', used: 100 } };
      },
    });
    const fresh = await nextDay.addInboxItem(REQUEST);
    await until(() => statusOf(nextDay, taskFrom(nextDay, fresh.id)?.id ?? '') === 'done');
  });

  it('quando é desligado, solta o que só esperava na fila; o que já começou continua', async () => {
    const engine = await open({ delayMs: 20 });
    const first = await engine.addInboxItem(REQUEST);
    const second = await engine.addInboxItem({ ...REQUEST, text: 'O boleto sai com a data errada.' });
    await until(() => requestOf(engine, first.id)?.auto?.step === 'organizing');
    await engine.saveSettings({ automatic: false });
    await settle();
    expect(requestOf(engine, second.id)?.auto).toBeUndefined();
    await until(() => Boolean(taskFrom(engine, first.id)));
    // A tarefa que ele estava criando fica pronta, mas o código dela espera pela pessoa.
    await settle(80);
    expect(taskFrom(engine, first.id)?.prevalidation).toBeUndefined();
    expect(requestOf(engine, second.id)?.auto).toBeUndefined();
    expect(taskFrom(engine, second.id)).toBeUndefined();
  });
});

describe('depois que o app abre de novo', () => {
  const at = NOW.toISOString();

  it('retoma o que estava na fila, desiste do que falhou duas vezes e nunca repete o que a pessoa tinha pedido', async () => {
    const { count, ai } = counted(createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!);
    const engine = await open({
      ai: () => ai,
      before: (state) => {
        state.inbox = state.inbox.map((item) => {
          if (item.id === 'in-3') return { ...item, auto: { step: 'organizing', trigger: 'auto', attempts: 1, at } };
          if (item.id === 'in-2') return { ...item, auto: { step: 'organizing', trigger: 'auto', attempts: 2, at } };
          if (item.id === 'in-1') return { ...item, auto: { step: 'organizing', trigger: 'click', attempts: 1, at } };
          return item;
        });
        state.tasks = state.tasks.map((task) =>
          task.id === 't-4533'
            ? { ...task, prevalidation: { runId: 'pv-q', status: 'queued', automatic: true, startedAt: at, findings: [], usedNoteIds: [], codeRead: [] } }
            : task,
        );
      },
    });
    await until(() => Boolean(taskFrom(engine, 'in-3')) && statusOf(engine, 't-4533') === 'done');
    expect(taskFrom(engine, 'in-3')?.origin).toMatchObject({ automatic: true, draftBy: 'ai' });
    expect(requestOf(engine, 'in-2')?.auto).toMatchObject({ step: 'failed', why: t.auto.failed });
    expect(requestOf(engine, 'in-1')?.auto).toBeUndefined();
    // Só o que estava na fila foi lido de novo.
    expect(count.organize).toBe(1);
  });

  it('com o Automático desligado, nada espera na fila', async () => {
    const engine = await open({
      automatic: false,
      before: (state) => {
        state.inbox = state.inbox.map((item) => (item.id === 'in-1' ? { ...item, auto: { step: 'queued', trigger: 'auto', attempts: 0, at } } : item));
        state.tasks = state.tasks.map((task) =>
          task.id === 't-4533'
            ? { ...task, prevalidation: { runId: 'pv-q', status: 'queued', automatic: true, startedAt: at, findings: [], usedNoteIds: [], codeRead: [] } }
            : task,
        );
      },
    });
    await settle();
    expect(requestOf(engine, 'in-1')?.auto).toBeUndefined();
    expect(engine.getSnapshot().tasks.find((task) => task.id === 't-4533')?.prevalidation).toBeUndefined();
  });
});

describe('"Virar tarefa", um clique', () => {
  it('escreve a tarefa com a IA e lê o código dela na hora, também com o Automático desligado', async () => {
    const engine = await open({ automatic: false });
    const task = await engine.makeTask('in-2');
    expect(task).toMatchObject({ systemId: 'approver', requestedBy: 'Carlos Lima', origin: { draftBy: 'ai', automatic: false } });
    expect(requestOf(engine, 'in-2')).toBeUndefined();
    // Um clique não espera na fila do Automático.
    expect(statusOf(engine, task!.id)).toBe('running');
    await until(() => statusOf(engine, task!.id) === 'done');
    expect(engine.getSnapshot().tasks.find((each) => each.id === task!.id)?.prevalidation?.automatic).toBeUndefined();
  });

  it('"Criar sem a IA" usa o que a pessoa escreveu, ou regras simples, e deixa o código de lado', async () => {
    const { count, ai } = counted(createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!);
    const engine = await open({ automatic: false, ai: () => ai });
    const drafted = await engine.makeTask('in-1', { withoutAi: true });
    expect(drafted).toMatchObject({ title: 'Relatório mensal de pagamentos não mostra os estornos', origin: { draftBy: 'person', automatic: false } });
    const plain = await engine.makeTask('in-3', { withoutAi: true });
    expect(plain?.origin?.draftBy).toBe('rules');
    await settle();
    expect(count.organize + count.prevalidate).toBe(0);
    expect(drafted?.prevalidation).toBeUndefined();
  });

  it('num pedido que o Automático está lendo, espera por aquela tarefa, ou assume com "Criar sem a IA"', async () => {
    const engine = await open({ delayMs: 30 });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => requestOf(engine, item.id)?.auto?.step === 'organizing');
    const [one, two] = await Promise.all([engine.makeTask(item.id), engine.makeTask(item.id)]);
    expect(one?.id).toBe(two?.id);
    expect(engine.getSnapshot().tasks.filter((task) => task.origin?.request.id === item.id)).toHaveLength(1);

    const other = await engine.addInboxItem({ ...REQUEST, text: 'O boleto sai com a data errada.' });
    await until(() => requestOf(engine, other.id)?.auto?.step === 'organizing');
    const now = await engine.makeTask(other.id, { withoutAi: true });
    expect(now?.origin).toMatchObject({ draftBy: 'rules', automatic: false });
    await settle(80);
    expect(taskFrom(engine, other.id)?.prevalidation).toBeUndefined();
  });
});

describe('"Desfazer"', () => {
  it('devolve a tarefa à Caixa de entrada como o pedido que era, guardando o que a tarefa dizia', async () => {
    const engine = await open({ delayMs: 20 });
    const item = await engine.addInboxItem({ ...REQUEST, images: [PRINT], messageIds: ['1001'] });
    await until(() => statusOf(engine, taskFrom(engine, item.id)?.id ?? '') === 'running');
    const task = taskFrom(engine, item.id)!;
    await engine.undoTask(task.id);

    const back = requestOf(engine, item.id)!;
    expect(engine.getSnapshot().tasks.some((each) => each.id === task.id)).toBe(false);
    expect(back).toMatchObject({ text: REQUEST.text, from: 'Marina Duarte', images: [PRINT], messageIds: ['1001'], suggestion: { title: task.title } });
    expect(back.auto).toBeUndefined();
    // A leitura dela foi cancelada junto: nada volta à vida.
    await settle(80);
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('guarda o que a pessoa corrigiu: ao virar tarefa de novo, volta como estava, sem consultar a IA', async () => {
    const tracked = counted(createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!);
    const engine = await open({ automatic: false, ai: () => tracked.ai });
    const task = (await engine.makeTask('in-2'))!;
    await engine.editTask(task.id, { title: 'Histórico de aprovações na tela do aprovador', priority: 1 });
    await until(() => statusOf(engine, task.id) === 'done' || statusOf(engine, task.id) === 'stale');
    await engine.undoTask(task.id);
    const asked = tracked.count.organize;

    const again = (await engine.makeTask('in-2'))!;
    expect(again).toMatchObject({ title: 'Histórico de aprovações na tela do aprovador', priority: 1, origin: { draftBy: 'person' } });
    expect(tracked.count.organize).toBe(asked);
  });

  it('é recusado depois que a pessoa fez algo com a tarefa', async () => {
    const engine = await open({ automatic: false });
    const started = (await engine.makeTask('in-1', { withoutAi: true }))!;
    await engine.moveTask(started.id, 'doing');
    await engine.undoTask(started.id);
    expect(engine.getSnapshot().tasks.some((task) => task.id === started.id)).toBe(true);

    const followed = (await engine.makeTask('in-2', { withoutAi: true }))!;
    await engine.addPending(followed.id, { text: 'Ver com o Carlos o texto do botão.', source: 'other' });
    await engine.undoTask(followed.id);
    expect(engine.getSnapshot().tasks.some((task) => task.id === followed.id)).toBe(true);

    // A regra em si: uma resposta ao que a IA encontrou também é coisa da pessoa.
    const judged: Task = { ...started, stage: 'todo', prevalidation: { runId: 'pv', status: 'done', startedAt: NOW.toISOString(), findings: [{ id: 'f', section: 'questions', text: '?', verdict: { kind: 'right' } }], usedNoteIds: [], codeRead: [] } };
    expect(canUndo({ pending: [] }, judged)).toBe(false);
    expect(canUndo({ pending: [] }, { ...judged, prevalidation: undefined })).toBe(true);
    expect(canUndo({ pending: [] }, { ...judged, prevalidation: undefined, origin: undefined })).toBe(false);
  });
});

describe('o que mudou ou sumiu nesse meio-tempo', () => {
  it('um pedido descartado enquanto a IA o lê não vira tarefa', async () => {
    const engine = await open({ delayMs: 30 });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => requestOf(engine, item.id)?.auto?.step === 'organizing');
    await engine.discardInboxItem(item.id);
    await settle(80);
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('um pedido ou uma tarefa que não existe é tratado com calma', async () => {
    const engine = await open();
    expect(await engine.makeTask('nada')).toBeNull();
    await expect(engine.undoTask('nada')).resolves.toBeUndefined();
    await expect(engine.editTask('nada', { title: 'x' })).rejects.toThrow();
  });

  it('fechar o app no meio deixa o pedido para ser lido de novo na próxima vez', async () => {
    const engine = await open({ delayMs: 30 });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => requestOf(engine, item.id)?.auto?.step === 'organizing');
    engine.dispose();
    await settle(80);
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(requestOf(engine, item.id)?.auto?.step).toBe('organizing');
    expect(auto.resumeAfterRestart(engine.getSnapshot(), NOW.toISOString()).inbox.find((each) => each.id === item.id)?.auto?.step).toBe('queued');
  });

  it('um print que ganha texto é lido; uma correção num pedido que já estava lá é só uma correção', async () => {
    const engine = await open();
    const print = await engine.addInboxItem({ text: t.pick.noText, source: 'teams', images: [PRINT] });
    await settle();
    expect(requestOf(engine, print.id)?.auto).toBeUndefined();
    await engine.editInboxItem(print.id, { text: 'O relatório de estornos não abre.' });
    await until(() => Boolean(taskFrom(engine, print.id)));

    await engine.editInboxItem('in-3', { text: 'Exportar a lista de pagamentos pendentes em Excel, com o total.' });
    await settle();
    expect(requestOf(engine, 'in-3')?.auto).toBeUndefined();
  });
});

describe('corrigindo uma tarefa', () => {
  it('um título novo desatualiza o que a IA encontrou; a prioridade, não', async () => {
    const engine = await open({ automatic: false });
    const task = (await engine.makeTask('in-2'))!;
    await until(() => statusOf(engine, task.id) === 'done');
    await engine.editTask(task.id, { priority: 1 });
    expect(statusOf(engine, task.id)).toBe('done');
    await engine.editTask(task.id, { title: 'Histórico de aprovações na tela do aprovador', dueOn: '2026-12-04' });
    expect(engine.getSnapshot().tasks.find((each) => each.id === task.id)).toMatchObject({
      title: 'Histórico de aprovações na tela do aprovador',
      dueOn: '2026-12-04',
      priority: 1,
      prevalidation: { status: 'stale' },
    });
    await engine.editTask(task.id, { dueOn: null });
    expect(engine.getSnapshot().tasks.find((each) => each.id === task.id)?.dueOn).toBeUndefined();
  });

  it('escolher o sistema de uma tarefa que esperava por um faz o código dela ser lido', async () => {
    const engine = await open({
      ai: (ai) => ({
        ...ai,
        organize: async (input, signal) => {
          const answered = await ai.organize(input, signal);
          return { ...answered, answer: JSON.stringify({ ...JSON.parse(String(answered.answer)), systemId: null }) };
        },
      }),
    });
    const item = await engine.addInboxItem({ text: 'O relatório de estornos não abre.', from: 'Marina Duarte', source: 'teams' });
    await until(() => Boolean(taskFrom(engine, item.id)));
    const task = taskFrom(engine, item.id)!;
    expect(task.origin?.waiting).toBe('system');
    expect(task.prevalidation).toBeUndefined();
    await engine.editTask(task.id, { systemId: 'portal' });
    expect(taskFrom(engine, item.id)?.origin?.waiting).toBeUndefined();
    await until(() => statusOf(engine, task.id) === 'done');
  });
});

describe('as regras do Automático', () => {
  const sample: Snapshot = buildSampleSnapshot(NOW);

  it('conta o dia, e segura uma execução inteira antes de ela começar', () => {
    // Sem orçamento do mês: o limite do dia de Avançado (ou 100).
    const plain = { ...sample, spendLog: [], variables: sample.variables.filter((variable) => variable.name !== 'IA_ORCAMENTO_MES') };
    const usage = { ...sample.aiUsage, automatic: { day: TODAY, used: 55 } };
    expect(automaticBudget({ ...plain, aiUsage: usage }, NOW)).toEqual({ limit: 100, used: 55, left: 45, from: 'day', monthOver: false });
    expect(canAfford({ ...plain, aiUsage: usage }, 30, NOW)).toBe(true);
    expect(canAfford({ ...plain, aiUsage: usage }, 50, NOW)).toBe(false);
    expect(automaticBudget({ ...plain, aiUsage: { ...usage, automatic: { day: '2026-11-24', used: 99 } } }, NOW).left).toBe(100);
  });

  it('um orçamento só: o dia sai do que sobra no mês, e o Automático pausa quando o mês acaba', () => {
    const budget = (dollars: string, extra: Snapshot['variables'] = []): Snapshot['variables'] => [
      ...sample.variables.filter((variable) => variable.name !== 'IA_ORCAMENTO_MES' && variable.name !== 'COPILOT_LIMITE_DIA'),
      { name: 'IA_ORCAMENTO_MES', value: dollars, set: true, source: 'you' },
      ...extra,
    ];
    const day = (date: string, credits: number) => ({ day: date, credits, runs: 1, byProvider: { copilot: credits }, byArea: {}, bySystem: {}, byType: {}, byTask: {} });
    // US$ 50 no mês, US$ 30 gastos até ontem: sobram 2.000 créditos para 4 dias úteis (25, 26, 27 e 30 de novembro).
    const log = [day('2026-11-03', 3000), day(TODAY, 200)];
    const usage = { ...sample.aiUsage, automatic: { day: TODAY, used: 120 } };
    expect(automaticBudget({ ...sample, variables: budget('50'), spendLog: log, aiUsage: usage }, NOW)).toEqual({ limit: 500, used: 120, left: 380, from: 'month', monthOver: false });
    // O limite do dia de Avançado continua sendo um teto.
    const capped = budget('50', [{ name: 'COPILOT_LIMITE_DIA', value: '150', set: true, source: 'you' }]);
    expect(automaticBudget({ ...sample, variables: capped, spendLog: log, aiUsage: usage }, NOW).limit).toBe(150);
    // Gastou o mês inteiro: nada sobra, nem para a leitura de um pedido; o que a pessoa pede com um clique não passa por aqui.
    const over = automaticBudget({ ...sample, variables: budget('30'), spendLog: log, aiUsage: usage }, NOW);
    expect(over).toMatchObject({ limit: 0, left: 0, monthOver: true });
    expect(canAfford({ ...sample, variables: budget('30'), spendLog: log, aiUsage: usage }, 30, NOW)).toBe(false);
    // O mês virou: o livro do mês passado não conta.
    expect(automaticBudget({ ...sample, variables: budget('30'), spendLog: log, aiUsage: usage }, new Date(2026, 11, 1, 9)).monthOver).toBe(false);
  });

  it('diz o que impede o código de ser lido, na ordem em que a pessoa resolveria', () => {
    expect(prevalidationBlocker(sample, undefined)).toBe('system');
    expect(prevalidationBlocker({ ...sample, systems: sample.systems.map((system) => ({ ...system, aiAllowed: false })) }, 'portal')).toBe('not-allowed');
    // Não clonado neste computador: sem pasta.
    expect(prevalidationBlocker({ ...sample, repositories: sample.repositories.map((repository) => ({ ...repository, localPath: '' })) }, 'portal')).toBe('no-code');
    expect(prevalidationBlocker(sample, 'portal')).toBeUndefined();
  });

  it('solta a fila com exatidão: os pedidos ficam, as tarefas mantêm o botão', () => {
    const at = NOW.toISOString();
    const lined = auto.queueRequest(sample, 'in-2', 'auto', at);
    const withRun: Snapshot = {
      ...lined,
      tasks: lined.tasks.map((task) =>
        task.id === 't-4533' ? { ...task, prevalidation: { runId: 'pv', status: 'queued', automatic: true, startedAt: at, findings: [], usedNoteIds: [], codeRead: [] } } : task,
      ),
    };
    const dropped = auto.dropQueue(withRun);
    expect(dropped.inbox.find((item) => item.id === 'in-2')).toEqual(sample.inbox.find((item) => item.id === 'in-2'));
    expect(dropped.tasks.find((task) => task.id === 't-4533')).toEqual(sample.tasks.find((task) => task.id === 't-4533'));
    expect(auto.dropQueue(sample)).toBe(sample);
  });
});

describe('"Virar tarefa" clicado duas vezes, ou seguido de "Criar sem a IA"', () => {
  it('lê o pedido uma vez só, e "Criar sem a IA" assume um clique que ainda está sendo lido', async () => {
    const tracked = counted(createFakeServices({ delayMs: 30, projects: () => PROJECTS }).ai!);
    const engine = await open({ automatic: false, delayMs: 30, ai: () => tracked.ai });
    const [one, two] = await Promise.all([engine.makeTask('in-2'), engine.makeTask('in-2')]);
    expect(one?.id).toBe(two?.id);
    expect(tracked.count.organize).toBe(1);

    const reading = engine.makeTask('in-3');
    await until(() => requestOf(engine, 'in-3')?.auto?.step === 'organizing');
    const now = await engine.makeTask('in-3', { withoutAi: true });
    expect(await reading).toEqual(now);
    expect(now?.origin).toMatchObject({ draftBy: 'rules', automatic: false });
    expect(engine.getSnapshot().tasks.filter((task) => task.origin?.request.id === 'in-3')).toHaveLength(1);
    await settle(80);
    expect(taskFrom(engine, 'in-3')?.prevalidation).toBeUndefined();
  });

  it('com um clique, um problema na conexão aparece no Copilot, e a tarefa é escrita mesmo assim', async () => {
    const engine = await open({
      automatic: false,
      ai: (ai) => ({
        ...ai,
        organize: async () => {
          throw new ConnectError('copilot-policy');
        },
      }),
    });
    const task = await engine.makeTask('in-3');
    expect(task?.origin?.draftBy).toBe('rules');
    expect(engine.getSnapshot().connections.find((connection) => connection.id === 'copilot')).toMatchObject({ status: 'attention', problem: { kind: 'copilot-policy' } });

    // Falta de rede não é culpa da conexão: só o rascunho vem das regras.
    const offline = await open({
      automatic: false,
      ai: (ai) => ({
        ...ai,
        organize: async () => {
          throw new ConnectError('offline');
        },
      }),
    });
    const copilot = offline.getSnapshot().connections.find((connection) => connection.id === 'copilot');
    expect((await offline.makeTask('in-3'))?.origin?.draftBy).toBe('rules');
    expect(offline.getSnapshot().connections.find((connection) => connection.id === 'copilot')).toEqual(copilot);
  });

  it('com um clique, o que a IA acha que não é pedido vira tarefa mesmo assim, e o custo conta só para o mês', async () => {
    const engine = await open({ automatic: false });
    const thanks = await engine.addInboxItem({ text: 'Obrigado!', from: 'Paula Reis', source: 'teams' });
    const before = engine.getSnapshot().aiUsage.used;
    const task = await engine.makeTask(thanks.id);
    expect(task).toMatchObject({ title: 'Obrigado', origin: { draftBy: 'rules', automatic: false } });
    expect(engine.getSnapshot().aiUsage.used).toBe(before + 1);
    expect(engine.getSnapshot().aiUsage.automatic).toBeUndefined();
  });
});
