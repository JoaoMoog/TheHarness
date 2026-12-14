import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { agentActions } from '@shared/application/ai/agents';
import { autopilotActions } from '@shared/application/ai/autopilot';
import { driftActions } from '@shared/application/delivery/drift';
import { freshnessActions } from '@shared/application/tasks/freshness';
import type { CardComment, PullRequestConversation, Services } from '@shared/application/ports';
import { AUTO_AGENT_ORDER, AUTO_AGENTS, autoModeOf, needsTestPlan, needsTestPlanAttached, nextBugStep, readAutoModes } from '@shared/domain/ai/autopilot';
import { readCardMessagesAnswer, readCommitMessageAnswer, readStoppedNoteAnswer } from '@shared/domain/ai/assist';
import { bestReleaseTime, planRelease } from '@shared/domain/delivery/release-plan';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { changeTask } from '@shared/domain/connections/connected-state';

const NOW = new Date(2026, 10, 25, 9, 30);

type FakeOptions = Partial<Parameters<typeof createFakeServices>[0]>;

const fakes = (extra: FakeOptions = {}): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, ...extra });

function host(services: Services, change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
  let snapshot = change(buildSampleSnapshot(NOW));
  let sequence = 0;
  let sentToCards = 0;
  const base = {
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-new-${++sequence}` }),
    services,
  };
  const agents = agentActions({ ...base, progressEveryMs: 0 });
  const autopilot = autopilotActions({
    ...base,
    agents,
    drift: driftActions(base),
    freshness: freshnessActions(base),
    sendToCards: () => {
      sentToCards += 1;
    },
    cardEveryMs: 0,
    prEveryMs: 0,
  });
  return {
    autopilot,
    agents,
    get: () => snapshot,
    set: (next: Snapshot) => {
      snapshot = next;
    },
    task: (id: string) => snapshot.tasks.find((task) => task.id === id)!,
    sentToCards: () => sentToCards,
  };
}

const withModes =
  (agents: Record<string, string>) =>
  (snapshot: Snapshot): Snapshot => ({ ...snapshot, settings: { ...snapshot.settings, agents: agents as Snapshot['settings']['agents'] } });

const patchTask =
  (taskId: string, patch: (task: Task) => Task) =>
  (snapshot: Snapshot): Snapshot =>
    changeTask(snapshot, taskId, patch);

const compose =
  (...changes: Array<(snapshot: Snapshot) => Snapshot>) =>
  (snapshot: Snapshot): Snapshot =>
    changes.reduce((current, change) => change(current), snapshot);

/** Só o agente pedido fica ligado: os outros não mexem no que o teste olha. */
const only = (id: string, mode = 'fazer'): Record<string, string> => Object.fromEntries(AUTO_AGENT_ORDER.map((each) => [each, each === id ? mode : 'desligado']));

describe('os modos dos agentes automáticos', () => {
  it('cada agente começa no modo padrão e só aceita os modos que tem', () => {
    expect(AUTO_AGENT_ORDER).toHaveLength(10);
    const settings = buildSampleSnapshot(NOW).settings;
    for (const id of AUTO_AGENT_ORDER) expect(autoModeOf(settings, id)).toBe(AUTO_AGENTS[id].default);
    // Nada que escreve fora do app vem em "fazer" (0.44.0): tudo pede aprovação até a pessoa escolher.
    for (const id of AUTO_AGENT_ORDER) if (id !== 'stoppedNote' && id !== 'commitMessage') expect(AUTO_AGENTS[id].default).not.toBe('fazer');
    expect(readAutoModes({ bug: 'propor', releasePlan: 'fazer', nada: 'fazer', testPlan: 'talvez' })).toEqual({ bug: 'propor' });
    expect(readAutoModes('lixo')).toEqual({});
  });

  it('o agente de bug: só em "A fazer", depois da pré-validação, e nunca duas vezes', () => {
    const bug = { ...buildSampleSnapshot(NOW).tasks.find((task) => task.id === 't-5133')!, title: 'Erro ao aprovar pedido em lote' };
    expect(nextBugStep(bug, 'fazer')).toBe('reproduce');
    expect(nextBugStep(bug, 'desligado')).toBeUndefined();
    expect(nextBugStep({ ...bug, stage: 'doing' }, 'fazer')).toBeUndefined();
    expect(nextBugStep({ ...bug, title: 'Nova tela de pedidos', summary: 'Uma tela nova.' }, 'fazer')).toBeUndefined();
    expect(nextBugStep({ ...bug, autopilot: { reproducedAt: NOW.toISOString() } }, 'fazer')).toBeUndefined();
    const reproduced = { ...bug, reproduction: { status: 'done', verdict: 'reproduced' } } as Task;
    expect(nextBugStep(reproduced, 'fazer')).toBe('fix');
    expect(nextBugStep(reproduced, 'propor')).toBeUndefined();
    expect(nextBugStep({ ...reproduced, autopilot: { fixedAt: NOW.toISOString() } }, 'fazer')).toBeUndefined();
  });

  it('o roteiro: ao chegar em homologação, e anexa uma vez só no modo "fazer"', () => {
    const task = buildSampleSnapshot(NOW).tasks.find((each) => each.id === 't-4467')!;
    expect(needsTestPlan(task, 'propor')).toBe(true);
    expect(needsTestPlan(task, 'desligado')).toBe(false);
    expect(needsTestPlan({ ...task, autopilot: { testPlanAt: NOW.toISOString() } }, 'propor')).toBe(false);
    const written = { ...task, testPlan: { status: 'done', cases: [{}] } } as Task;
    expect(needsTestPlanAttached(written, 'fazer')).toBe(true);
    expect(needsTestPlanAttached(written, 'propor')).toBe(false);
    expect(needsTestPlanAttached({ ...written, autopilot: { attachedAt: NOW.toISOString() } }, 'fazer')).toBe(false);
  });
});

describe('o que a IA responde nos pedidos curtos', () => {
  it('lê os recados do card só dos comentários pedidos, e sem resposta para quem não perguntou', () => {
    const raw = JSON.stringify({
      messages: [
        { id: 1, kind: 'question', summary: 'Pergunta o prazo.', acceptance: [], pending: null, reply: 'Sai amanhã.' },
        { id: 2, kind: 'request', summary: 'Pede mais.', acceptance: [], pending: 'Mostrar os juros', reply: null },
        { id: 99, kind: 'answer', summary: 'Inventado.', acceptance: ['x'], pending: null, reply: null },
        { id: 3, kind: 'bobagem', summary: 'Sem tipo.' },
      ],
    });
    const read = readCardMessagesAnswer(raw, [1, 2, 3]);
    expect(read?.map((each) => [each.id, each.kind])).toEqual([
      [1, 'question'],
      [2, 'request'],
      [3, 'info'],
    ]);
    expect(read?.[0]?.reply).toBe('Sai amanhã.');
    expect(read?.[1]?.pending).toBe('Mostrar os juros');
    expect(readCardMessagesAnswer('não é json', [1])).toBeNull();
  });

  it('o "onde parei" e a mensagem de commit', () => {
    expect(readStoppedNoteAnswer(JSON.stringify({ note: '  Falta o teste.  ' }))).toBe('Falta o teste.');
    expect(readStoppedNoteAnswer(JSON.stringify({ note: '' }))).toBeNull();
    expect(readCommitMessageAnswer(JSON.stringify({ subject: 'Usa a taxa do dia', body: null }), 4521)).toBe('#4521 Usa a taxa do dia');
    expect(readCommitMessageAnswer(JSON.stringify({ subject: '#4521 Já tem', body: 'Detalhe.' }), 4521)).toBe('#4521 Já tem\n\nDetalhe.');
    expect(readCommitMessageAnswer('{}', 4521)).toBeNull();
  });
});

describe('a Subida sugerida', () => {
  it('escolhe um horário bom, fora do congelamento e com pelo menos uma hora de folga', () => {
    // Quarta, 25/11, 9h30 em Brasília: 10h está perto demais; 11h serve.
    const when = bestReleaseTime(new Date('2026-11-25T12:30:00Z'), undefined);
    expect(when).toBe('2026-11-25T14:00:00.000Z');
  });

  it('junta as tarefas que podem subir e separa as que esperam o de acordo', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const plan = planRelease(snapshot, NOW, 'portal');
    expect(plan).not.toBeNull();
    expect(plan!.taskIds.every((id) => snapshot.tasks.some((task) => task.id === id && task.systemId === 'portal'))).toBe(true);
  });
});

describe('o agente de bug', () => {
  it('pré-validado, reproduz sozinho e abre a correção como rascunho', async () => {
    const app = host(
      fakes(),
      compose(
        withModes(only('bug')),
        patchTask('t-5133', (task) => ({ ...task, title: 'Erro ao aprovar pedidos em lote' })),
      ),
    );
    await app.autopilot.tick();
    expect(app.task('t-5133').reproduction).toMatchObject({ status: 'done', verdict: 'reproduced' });
    expect(app.task('t-5133').autopilot?.reproducedAt).toBeTruthy();
    await app.autopilot.tick();
    expect(app.task('t-5133').autopilot?.fixedAt).toBeTruthy();
    expect(app.task('t-5133').fix).toMatchObject({ draft: true });
    expect(app.task('t-5133').fix?.fromRunId).toBeUndefined();
    // Feito uma vez, não volta a fazer.
    const history = app.task('t-5133').history.length;
    await app.autopilot.tick();
    expect(app.task('t-5133').history.length).toBe(history);
  });

  it('no modo "propor", só reproduz: a correção espera o clique', async () => {
    const app = host(fakes(), compose(withModes(only('bug', 'propor')), patchTask('t-5133', (task) => ({ ...task, title: 'Erro ao aprovar pedidos em lote' }))));
    await app.autopilot.tick();
    await app.autopilot.tick();
    expect(app.task('t-5133').reproduction?.status).toBe('done');
    expect(app.task('t-5133').fix).toBeUndefined();
  });
});

describe('os recados do card', () => {
  const comments: Record<number, CardComment[]> = {
    4521: [
      { id: 10, text: 'A regra é: juros pela taxa do dia.', by: 'Marina Duarte', at: '2026-11-25T11:00:00Z' },
      { id: 11, text: 'Pode mostrar os juros também na segunda via.', by: 'Marina Duarte', at: '2026-11-25T11:05:00Z' },
      { id: 12, text: 'Quando fica pronto?', by: 'Marina Duarte', at: '2026-11-25T11:10:00Z' },
      { id: 13, text: 'Anotei aqui. (mharness)', by: 'Você', at: '2026-11-25T11:15:00Z', mine: true },
    ],
  };

  it('"fazer": resposta vira critério, pedido vira pendência, pergunta só ganha um rascunho', async () => {
    const services = fakes({ cardComments: structuredClone(comments) });
    const app = host(services, withModes(only('cardMessages')));
    const pendingBefore = app.get().pending.length;
    await app.autopilot.tick();
    const messages = app.task('t-4521').cardMessages;
    expect(messages?.lastId).toBe(13);
    expect(messages?.items.map((item) => [item.id, item.kind, item.status])).toEqual([
      [12, 'question', 'new'],
      [11, 'request', 'applied'],
      [10, 'answer', 'applied'],
    ]);
    expect(app.task('t-4521').acceptance).toContain('Os juros usam a taxa do dia do pagamento');
    expect(app.get().pending.length).toBe(pendingBefore + 1);
    // Nada novo: não lê de novo nem pede à IA.
    await app.autopilot.tick();
    expect(app.task('t-4521').cardMessages?.items).toHaveLength(3);
  });

  it('a resposta no card só vai quando a pessoa manda', async () => {
    const services = fakes({ cardComments: structuredClone(comments) });
    const posted: string[] = [];
    const azure = services.azure!;
    const add = azure.saveComment.bind(azure);
    azure.saveComment = (org, project, id, text) => {
      posted.push(text);
      return add(org, project, id, text);
    };
    const app = host(services, withModes(only('cardMessages', 'propor')));
    await app.autopilot.tick();
    expect(posted).toHaveLength(0);
    expect(app.task('t-4521').cardMessages?.items.every((item) => item.status === 'new')).toBe(true);
    await app.autopilot.cardMessageAction('t-4521', 12, 'reply', 'Sai amanhã!');
    expect(posted).toHaveLength(1);
    expect(posted[0]).toContain('Sai amanhã!');
    expect(app.task('t-4521').cardMessages?.items.find((item) => item.id === 12)?.status).toBe('replied');
    await app.autopilot.cardMessageAction('t-4521', 10, 'dismiss');
    expect(app.task('t-4521').cardMessages?.items.find((item) => item.id === 10)?.status).toBe('dismissed');
  });
});

describe('a resposta à revisão do pull request', () => {
  const threads = (): Record<number, PullRequestConversation[]> => ({
    812: [
      {
        id: 1,
        status: 'active',
        path: '/src/Pix/Limite.cs',
        line: 30,
        comments: [{ id: 1, by: 'Rafael Lima', text: 'Esse limite não deveria vir da configuração?', at: '2026-11-25T11:00:00Z', mine: false, system: false }],
      },
      { id: 2, status: 'active', comments: [{ id: 1, by: 'Você', text: 'Já respondi.', at: '2026-11-25T11:00:00Z', mine: true, system: false }] },
    ],
  });

  /** A tarefa com um pull request aberto para a dev, sem nada a enviar. */
  const openPr = patchTask('t-4521', (task) => ({
    ...task,
    promotions: { ...task.promotions, dev: { ...task.promotions.dev, status: 'pr-open', pullRequests: [{ id: 812, repository: 'portal-api', url: 'https://dev.azure.com/x/_git/portal-api/pullrequest/812', done: false }] } },
  }));

  it('"fazer": ajusta a branch e responde no pull request, uma vez por comentário', async () => {
    const services = fakes({ threads: threads() });
    const replies: Array<{ threadId?: number; text: string; status: string }> = [];
    const azure = services.azure!;
    const reply = azure.pullRequestThread!.bind(azure);
    azure.pullRequestThread = (org, project, repository, id, input) => {
      replies.push({ threadId: input.threadId, text: input.text, status: input.status });
      return reply(org, project, repository, id, input);
    };
    const app = host(services, compose(withModes(only('prReplies')), openPr));
    await app.autopilot.tick();
    const done = app.task('t-4521').prReplies;
    expect(done?.status).toBe('done');
    expect(done?.replies).toHaveLength(1);
    expect(replies).toHaveLength(1);
    expect(replies[0]?.threadId).toBe(1);
    expect(replies[0]?.text).toMatch(/respondido pelo Maestro/);
    // Respondido, o mesmo comentário não pede de novo.
    await app.autopilot.tick();
    expect(replies).toHaveLength(1);
  });

  it('"propor": prepara as respostas e espera o "Enviar"', async () => {
    const services = fakes({ threads: threads() });
    const app = host(services, compose(withModes(only('prReplies', 'propor')), openPr));
    await app.autopilot.tick();
    expect(app.task('t-4521').prReplies?.status).toBe('ready');
    await app.autopilot.sendReviewReplies('t-4521');
    expect(app.task('t-4521').prReplies?.status).toBe('done');
  });

  it('com commits ainda não enviados neste computador, não mexe na branch', async () => {
    const app = host(
      fakes({ threads: threads() }),
      compose(
        withModes(only('prReplies')),
        openPr,
        patchTask('t-4521', (task) => ({ ...task, repositories: task.repositories.map((entry) => ({ ...entry, unsentChanges: 2 })) })),
      ),
    );
    await app.autopilot.tick();
    expect(app.task('t-4521').prReplies).toBeUndefined();
  });
});

describe('a branch em dia com a dev', () => {
  const behind = patchTask('t-4498', (task) => task);

  it('com conflito, a IA resolve numa pasta à parte e leva para a branch ("fazer")', async () => {
    const app = host(fakes(), compose(withModes(only('branchSync')), behind));
    await app.autopilot.tick();
    const entry = app.task('t-4498').repositories[0]!;
    expect(entry.resolution).toMatchObject({ status: 'applied', base: 'develop', commit: expect.any(String) });
    expect(entry.freshness?.behind).toBe(0);
  });

  it('"propor": a resolução fica pronta e espera "Usar a resolução da IA"', async () => {
    const app = host(fakes(), compose(withModes(only('branchSync', 'propor')), behind));
    await app.autopilot.tick();
    expect(app.task('t-4498').repositories[0]?.resolution?.status).toBe('ready');
    await app.autopilot.useBranchResolution('t-4498', 'portal-api');
    expect(app.task('t-4498').repositories[0]?.resolution?.status).toBe('applied');
  });

  it('quando a IA não tira todas as marcas, nada vai para a branch', async () => {
    const app = host(fakes({ conflictsStay: true }), compose(withModes(only('branchSync')), behind));
    await app.autopilot.tick();
    expect(app.task('t-4498').repositories[0]?.resolution).toMatchObject({ status: 'failed', problem: expect.stringContaining('Juros.cs') });
    expect(app.task('t-4498').repositories[0]?.resolution?.commit).toBeUndefined();
  });

  it('com a branch mudada neste computador, espera a pessoa', async () => {
    const app = host(fakes({ applyResult: 'dirty' }), compose(withModes(only('branchSync')), behind));
    await app.autopilot.tick();
    expect(app.task('t-4498').repositories[0]?.resolution).toMatchObject({ status: 'ready', problem: expect.any(String) });
  });

  it('sem conflito, junta a dev sozinho (um conflito por conferida, antes)', async () => {
    const app = host(fakes(), withModes(only('branchSync')));
    await app.autopilot.tick();
    await app.autopilot.tick();
    expect(app.task('t-4540').history[0]?.text).toMatch(/develop/);
  });
});

describe('o "onde parei" e a mensagem de commit', () => {
  it('ao trocar de tarefa sem "onde parei", a IA escreve a partir do que mudou e manda ao card', async () => {
    const app = host(
      fakes(),
      compose(
        withModes(only('stoppedNote')),
        patchTask('t-4521', (task) => ({ ...task, stoppedAt: undefined })),
      ),
    );
    await app.autopilot.leftTask('t-4521');
    await app.autopilot.idle();
    expect(app.task('t-4521').stoppedAt).toMatchObject({ by: 'ai', note: expect.stringContaining('taxa do dia') });
    expect(app.sentToCards()).toBe(1);
  });

  it('o "onde parei" que a pessoa escreveu fica', async () => {
    const app = host(fakes(), withModes(only('stoppedNote')));
    const before = app.task('t-4521').stoppedAt;
    app.set(changeTask(app.get(), 't-4521', (task) => ({ ...task, stoppedAt: { ...task.stoppedAt!, at: '2026-11-25T09:00:00.000Z' } })));
    await app.autopilot.leftTask('t-4521');
    await app.autopilot.idle();
    expect(app.task('t-4521').stoppedAt?.by).toBeUndefined();
    expect(before?.note).toBe(app.task('t-4521').stoppedAt?.note);
  });

  it('antes de enviar, o que está sem commit vira um commit com a mensagem da IA', async () => {
    const path = 'D:\\projetos\\portal\\portal-api';
    const uncommitted = { [path]: ['src/Pix/Limite.cs'] };
    const services = fakes({ uncommitted });
    const app = host(services, withModes(only('commitMessage')));
    await app.autopilot.commitBeforeSend('t-4521');
    expect(uncommitted[path]).toBeUndefined();
  });
});

describe('levar para a dev', () => {
  it('o que subiu direto em produção volta para a dev sozinho, uma vez', async () => {
    const app = host(fakes(), withModes(only('driftBack')));
    await app.autopilot.tick();
    const drift = app.get().drift?.[0];
    expect(Object.keys(drift?.bringBack ?? {}).length).toBeGreaterThan(0);
  });
});

describe('o roteiro de teste em homologação', () => {
  it('"propor": escreve sozinho ao chegar em homologação, sem anexar', async () => {
    const app = host(fakes(), withModes(only('testPlan', 'propor')));
    await app.autopilot.tick();
    expect(app.task('t-4467').testPlan?.status).toBe('done');
    expect(app.task('t-4467').testPlan?.attached).toBeFalsy();
  });

  it('"fazer": escreve e depois anexa ao card', async () => {
    const app = host(fakes(), withModes(only('testPlan')));
    await app.autopilot.tick();
    await app.autopilot.tick();
    expect(app.task('t-4467').testPlan?.attached).toBeTruthy();
  });

  it('"Enviar roteiro ao cliente" escreve, anexa e deixa esperando o cliente', async () => {
    const app = host(fakes());
    await app.agents.sendTestScript('t-4467');
    expect(app.task('t-4467').testPlan).toMatchObject({ status: 'done', attached: expect.anything() });
    expect(app.task('t-4467').clientValidation).toBe('waiting');
  });
});

describe('o que fica guardado', () => {
  it('os modos dos agentes e o que eles fizeram em cada tarefa voltam ao abrir', () => {
    const snapshot = compose(
      withModes({ bug: 'propor' }),
      patchTask('t-4521', (task) => ({
        ...task,
        autopilot: { reproducedAt: NOW.toISOString() },
        stoppedAt: task.stoppedAt && { ...task.stoppedAt, by: 'ai' },
        prReplies: { runId: 'rr-1', status: 'running', startedAt: NOW.toISOString(), replies: [], handled: { 'portal-api#812#1': 1 } },
        cardMessages: { checkedAt: NOW.toISOString(), lastId: 13, items: [] },
      })),
    )(buildSampleSnapshot(NOW));
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))), [], new Set(), NOW);
    const task = back.tasks.find((each) => each.id === 't-4521')!;
    expect(back.settings.agents).toEqual({ bug: 'propor' });
    expect(task.autopilot).toEqual({ reproducedAt: NOW.toISOString() });
    expect(task.stoppedAt?.by).toBe('ai');
    // Um trabalho que ficou no meio quando o app fechou volta como interrompido, com o que já foi tratado.
    expect(task.prReplies).toMatchObject({ status: 'failed', handled: { 'portal-api#812#1': 1 } });
    expect(task.cardMessages?.lastId).toBe(13);
  });
});
