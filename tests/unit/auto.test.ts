import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { CapturedImage, InboxItem, Task } from '@shared/domain';
import { createEngine } from '@shared/engine/engine';
import type { Engine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { toPersisted } from '@shared/engine/persisted';
import type { PersistedState } from '@shared/engine/persisted';
import { ConnectError } from '@shared/engine/services';
import type { AiService, Services } from '@shared/engine/services';
import { aiPaused, automaticBudget, canAfford, canUndo, prevalidationBlocker } from '@shared/rules/auto';
import { dayOf } from '@shared/rules/usage';
import { createFakeServices } from '@shared/sample/fake-services';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import * as auto from '@shared/state/auto';
import { t } from '@shared/textos';

/**
 * Automático: what arrives becomes a task with no click, with the same code
 * the real app runs, a pretend AI and data kept in memory. Wednesday,
 * 25 November 2026, 9:30.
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
/** Long enough for anything that would happen to have happened. */
const settle = (ms = 40): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Ai = AiService;

/** An AI that counts what it is asked, and how many readings it does at the same time. */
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
  /** How long each pretend step of the AI takes. */
  delayMs?: number;
  /** Changes the AI; `null` for none at all. */
  ai?: ((ai: Ai) => Ai) | null;
  /** Changes what was on disk before the app opened. */
  before?: (state: PersistedState) => void;
}

/** The app opening on the sample data, with Automático on unless said. */
async function open({ automatic = true, delayMs = 0, ai, before }: Start = {}): Promise<Engine> {
  const state = toPersisted(buildSampleSnapshot(NOW), NOW);
  state.settings = { ...state.settings, automatic };
  before?.(state);
  const fakes = createFakeServices({ delayMs, projects: () => PROJECTS });
  const services: Services = { ...fakes, ai: ai === null ? undefined : ai ? ai(fakes.ai!) : fakes.ai };
  let sequence = 0;
  return createEngine({ store: createMemoryStore(state), now: () => NOW, newId: (prefix) => `${prefix}-${++sequence}`, services });
}

const taskFrom = (engine: Engine, inboxId: string): Task | undefined => engine.getSnapshot().tasks.find((task) => task.origin?.request.id === inboxId);
const requestOf = (engine: Engine, inboxId: string): InboxItem | undefined => engine.getSnapshot().inbox.find((item) => item.id === inboxId);
const statusOf = (engine: Engine, taskId: string): string | undefined => engine.getSnapshot().tasks.find((task) => task.id === taskId)?.prevalidation?.status;

describe('Automático, off', () => {
  it('does nothing: what arrives waits in the inbox, and the AI is not asked', async () => {
    const { count, ai } = counted(createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!);
    const engine = await open({ automatic: false, ai: () => ai });
    const item = await engine.addInboxItem({ ...REQUEST, images: [PRINT] });
    await settle();
    expect(requestOf(engine, item.id)).toEqual(item);
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(count.organize + count.prevalidate).toBe(0);
  });
});

describe('Automático, on', () => {
  it('turns a new request into a task the AI wrote, keeps its prints, and reads its code', async () => {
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
    // The newest first: the first thing that happened to it is at the end.
    expect(task.history.at(-1)?.text).toBe(t.auto.createdBy('Marina Duarte'));
    // It waited in line before it was read, and Automático's reading is marked as such.
    expect([...seen]).toEqual(expect.arrayContaining(['queued', 'running', 'done']));
    expect(task.prevalidation).toMatchObject({ automatic: true, status: 'done' });
    // Reading the request (under a credit) and the code count for the day, and for the month.
    const spent = 1 + task.prevalidation!.credits!;
    expect(snapshot.aiUsage.automatic).toEqual({ day: TODAY, used: spent });
    expect(snapshot.aiUsage.used).toBe(buildSampleSnapshot(NOW).aiUsage.used + spent);
  });

  it('files a message about a task under way as a follow-up of it', async () => {
    const engine = await open();
    const item = await engine.addInboxItem({ text: 'Na aprovação em lote, o botão precisa pedir confirmação antes.', from: 'Carlos Lima', source: 'teams' });
    await until(() => engine.getSnapshot().pending.some((pending) => pending.id === item.id));
    expect(engine.getSnapshot().pending.find((pending) => pending.id === item.id)).toMatchObject({ taskId: 't-5120', from: 'Carlos Lima' });
    expect(requestOf(engine, item.id)).toBeUndefined();
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('leaves what is not a request in the inbox, saying why', async () => {
    const engine = await open();
    const item = await engine.addInboxItem({ text: 'Obrigado!', from: 'Marina Duarte', source: 'teams' });
    await until(() => requestOf(engine, item.id)?.auto?.step === 'not-a-request');
    expect(requestOf(engine, item.id)?.auto).toMatchObject({ trigger: 'auto', why: 'É só um agradecimento.' });
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('writes the task with simple rules when the AI cannot answer, or is not there', async () => {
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
    // Without the AI, nobody reads the code; the task says so.
    expect(taskFrom(without, alone.id)).toMatchObject({ origin: { draftBy: 'rules', waiting: 'ai-off' } });
    expect(taskFrom(without, alone.id)?.prevalidation).toBeUndefined();
  });

  it('pauses when the Copilot connection needs the person, and goes on when it is back', async () => {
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
    // The request waits for the AI, instead of being written with the simple rules.
    expect(requestOf(engine, item.id)?.auto).toMatchObject({ step: 'queued', attempts: 0 });
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(aiPaused(engine.getSnapshot())).toBe(true);
    // What arrives in the meantime waits too.
    const second = await engine.addInboxItem({ ...REQUEST, text: 'O extrato em PDF não abre no celular.' });
    await settle();
    expect(requestOf(engine, second.id)?.auto?.step).toBe('queued');

    refuse = false;
    await engine.testConnection('copilot');
    await until(() => Boolean(taskFrom(engine, item.id)) && Boolean(taskFrom(engine, second.id)));
    expect(taskFrom(engine, item.id)?.origin?.draftBy).toBe('ai');
  });

  it('reads one request at a time, and the code of one task at a time', async () => {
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
    // Oldest first.
    const order = items.map((item) => taskFrom(engine, item.id)!.prevalidation!.finishedAt!);
    expect([...order].sort()).toEqual(order);
  });

  it("keeps to the day's limit: the code waits for a click, and past it the rules write the task", async () => {
    // 40 left: enough to read a request (30), not to read code (50).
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

    // 25 left: not even reading a request fits.
    const spent = await open({
      before: (state) => {
        state.aiUsage = { ...state.aiUsage, automatic: { day: TODAY, used: 75 } };
      },
    });
    const late = await spent.addInboxItem(REQUEST);
    await until(() => Boolean(taskFrom(spent, late.id)));
    expect(taskFrom(spent, late.id)).toMatchObject({ origin: { draftBy: 'rules', waiting: 'daily-limit' } });
    expect(spent.getSnapshot().aiUsage.automatic).toEqual({ day: TODAY, used: 75 });

    // A click is the person asking: it does not count against Automático's day.
    const clicked = await spent.makeTask('in-2');
    expect(clicked?.origin).toMatchObject({ draftBy: 'ai', automatic: false });
    await until(() => statusOf(spent, clicked!.id) === 'done');
    expect(spent.getSnapshot().aiUsage.automatic).toEqual({ day: TODAY, used: 75 });

    // Yesterday's spending is yesterday's.
    const nextDay = await open({
      before: (state) => {
        state.aiUsage = { ...state.aiUsage, automatic: { day: '2026-11-24', used: 100 } };
      },
    });
    const fresh = await nextDay.addInboxItem(REQUEST);
    await until(() => statusOf(nextDay, taskFrom(nextDay, fresh.id)?.id ?? '') === 'done');
  });

  it('when it is turned off, lets go of what only waited in line; what started goes on', async () => {
    const engine = await open({ delayMs: 20 });
    const first = await engine.addInboxItem(REQUEST);
    const second = await engine.addInboxItem({ ...REQUEST, text: 'O boleto sai com a data errada.' });
    await until(() => requestOf(engine, first.id)?.auto?.step === 'organizing');
    await engine.saveSettings({ automatic: false });
    await settle();
    expect(requestOf(engine, second.id)?.auto).toBeUndefined();
    await until(() => Boolean(taskFrom(engine, first.id)));
    // The task it was making is made, but its code waits for the person.
    await settle(80);
    expect(taskFrom(engine, first.id)?.prevalidation).toBeUndefined();
    expect(requestOf(engine, second.id)?.auto).toBeUndefined();
    expect(taskFrom(engine, second.id)).toBeUndefined();
  });
});

describe('after the app opens again', () => {
  const at = NOW.toISOString();

  it('picks up what was in line, gives up on what failed twice, and never repeats what the person had asked for', async () => {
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
    // Only the one in line was read again.
    expect(count.organize).toBe(1);
  });

  it('with Automático off, nothing waits in line', async () => {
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

describe('"Virar tarefa", one click', () => {
  it('writes the task with the AI and reads its code at once, with Automático off too', async () => {
    const engine = await open({ automatic: false });
    const task = await engine.makeTask('in-2');
    expect(task).toMatchObject({ systemId: 'approver', requestedBy: 'Carlos Lima', origin: { draftBy: 'ai', automatic: false } });
    expect(requestOf(engine, 'in-2')).toBeUndefined();
    // A click does not wait in Automático's line.
    expect(statusOf(engine, task!.id)).toBe('running');
    await until(() => statusOf(engine, task!.id) === 'done');
    expect(engine.getSnapshot().tasks.find((each) => each.id === task!.id)?.prevalidation?.automatic).toBeUndefined();
  });

  it('"Criar sem a IA" uses what the person wrote, or simple rules, and leaves the code alone', async () => {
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

  it('on a request Automático is reading, waits for that task, or takes over with "Criar sem a IA"', async () => {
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
  it('sends the task back to the inbox as the request it was, keeping what the task said', async () => {
    const engine = await open({ delayMs: 20 });
    const item = await engine.addInboxItem({ ...REQUEST, images: [PRINT], messageIds: ['1001'] });
    await until(() => statusOf(engine, taskFrom(engine, item.id)?.id ?? '') === 'running');
    const task = taskFrom(engine, item.id)!;
    await engine.undoTask(task.id);

    const back = requestOf(engine, item.id)!;
    expect(engine.getSnapshot().tasks.some((each) => each.id === task.id)).toBe(false);
    expect(back).toMatchObject({ text: REQUEST.text, from: 'Marina Duarte', images: [PRINT], messageIds: ['1001'], suggestion: { title: task.title } });
    expect(back.auto).toBeUndefined();
    // Its reading was called off with it: nothing comes back to life.
    await settle(80);
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('keeps what the person corrected: made into a task again, it comes back as it was, without asking the AI', async () => {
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

  it('is refused once the person did something with the task', async () => {
    const engine = await open({ automatic: false });
    const started = (await engine.makeTask('in-1', { withoutAi: true }))!;
    await engine.moveTask(started.id, 'doing');
    await engine.undoTask(started.id);
    expect(engine.getSnapshot().tasks.some((task) => task.id === started.id)).toBe(true);

    const followed = (await engine.makeTask('in-2', { withoutAi: true }))!;
    await engine.addPending(followed.id, { text: 'Ver com o Carlos o texto do botão.', source: 'other' });
    await engine.undoTask(followed.id);
    expect(engine.getSnapshot().tasks.some((task) => task.id === followed.id)).toBe(true);

    // The rule itself: an answer to what the AI found is the person's too.
    const judged: Task = { ...started, stage: 'todo', prevalidation: { runId: 'pv', status: 'done', startedAt: NOW.toISOString(), findings: [{ id: 'f', section: 'questions', text: '?', verdict: { kind: 'right' } }], usedNoteIds: [], codeRead: [] } };
    expect(canUndo({ pending: [] }, judged)).toBe(false);
    expect(canUndo({ pending: [] }, { ...judged, prevalidation: undefined })).toBe(true);
    expect(canUndo({ pending: [] }, { ...judged, prevalidation: undefined, origin: undefined })).toBe(false);
  });
});

describe('what changed or went away meanwhile', () => {
  it('a request discarded while the AI reads it does not become a task', async () => {
    const engine = await open({ delayMs: 30 });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => requestOf(engine, item.id)?.auto?.step === 'organizing');
    await engine.discardInboxItem(item.id);
    await settle(80);
    expect(taskFrom(engine, item.id)).toBeUndefined();
  });

  it('a request or task that is not there is answered calmly', async () => {
    const engine = await open();
    expect(await engine.makeTask('nada')).toBeNull();
    await expect(engine.undoTask('nada')).resolves.toBeUndefined();
    await expect(engine.editTask('nada', { title: 'x' })).rejects.toThrow();
  });

  it('closing the app in the middle leaves the request to be read again next time', async () => {
    const engine = await open({ delayMs: 30 });
    const item = await engine.addInboxItem(REQUEST);
    await until(() => requestOf(engine, item.id)?.auto?.step === 'organizing');
    engine.dispose();
    await settle(80);
    expect(taskFrom(engine, item.id)).toBeUndefined();
    expect(requestOf(engine, item.id)?.auto?.step).toBe('organizing');
    expect(auto.resumeAfterRestart(engine.getSnapshot(), NOW.toISOString()).inbox.find((each) => each.id === item.id)?.auto?.step).toBe('queued');
  });

  it('a print given words is read; a correction to a request already there is just a correction', async () => {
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

describe('correcting a task', () => {
  it('a new title makes what the AI found out of date; the priority does not', async () => {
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

  it('choosing the system of a task that waited for one has its code read', async () => {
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

describe('the rules of Automático', () => {
  const sample: Snapshot = buildSampleSnapshot(NOW);

  it('counts the day, and holds back a whole run before it starts', () => {
    const usage = { ...sample.aiUsage, automatic: { day: TODAY, used: 55 } };
    expect(automaticBudget({ ...sample, aiUsage: usage }, NOW)).toEqual({ limit: 100, used: 55, left: 45 });
    expect(canAfford({ ...sample, aiUsage: usage }, 30, NOW)).toBe(true);
    expect(canAfford({ ...sample, aiUsage: usage }, 50, NOW)).toBe(false);
    expect(automaticBudget({ ...sample, aiUsage: { ...usage, automatic: { day: '2026-11-24', used: 99 } } }, NOW).left).toBe(100);
  });

  it('says what stops the code from being read, in the order the person would fix it', () => {
    expect(prevalidationBlocker(sample, undefined)).toBe('system');
    expect(prevalidationBlocker({ ...sample, systems: sample.systems.map((system) => ({ ...system, aiAllowed: false })) }, 'portal')).toBe('not-allowed');
    // Not cloned on this computer: no folder.
    expect(prevalidationBlocker({ ...sample, repositories: sample.repositories.map((repository) => ({ ...repository, localPath: '' })) }, 'portal')).toBe('no-code');
    expect(prevalidationBlocker(sample, 'portal')).toBeUndefined();
  });

  it('lets go of the line exactly: requests stay, tasks keep their button', () => {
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

describe('"Virar tarefa" clicked twice, or followed by "Criar sem a IA"', () => {
  it('reads the request once, and "Criar sem a IA" takes over a click still being read', async () => {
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

  it('with a click, a problem with the connection shows on Copilot, and the task is written all the same', async () => {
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

    // No network is not the connection's fault: only the draft comes from the rules.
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

  it('with a click, what the AI thinks is not a request becomes a task all the same, and its cost counts for the month only', async () => {
    const engine = await open({ automatic: false });
    const thanks = await engine.addInboxItem({ text: 'Obrigado!', from: 'Paula Reis', source: 'teams' });
    const before = engine.getSnapshot().aiUsage.used;
    const task = await engine.makeTask(thanks.id);
    expect(task).toMatchObject({ title: 'Obrigado', origin: { draftBy: 'rules', automatic: false } });
    expect(engine.getSnapshot().aiUsage.used).toBe(before + 1);
    expect(engine.getSnapshot().aiUsage.automatic).toBeUndefined();
  });
});
