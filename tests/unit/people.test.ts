import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { AuditEntry, Release, SystemDef, Task } from '@shared/domain/model';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { peopleActions } from '@shared/application/people/people';
import { CardChangedError, ConnectError } from '@shared/application/ports';
import type { AiService, AzureService, Services } from '@shared/application/ports';
import { ALL_FEATURES } from '@shared/domain/connections/features';
import { variablesOf } from '@shared/domain/connections/variables';
import { businessLineOf, deliveredToTell, firstName, liveAtOf, tellRequesterText } from '@shared/domain/delivery/tell-requester';
import { demoCandidates, demoMarkdown, plainDemoScript, plainOrder, readDemoAnswer } from '@shared/domain/delivery/demo-script';
import { defaultWikiPath, diffCount, normalizeWikiPath, plainWikiPage, readWikiAnswer, wikiCandidates, wikiDiff } from '@shared/domain/brain/wiki';
import { historyFacts, looksLikeQuestion, questionPeriod, rankFacts, readHistoryAnswer } from '@shared/domain/control/history';
import { forApproval } from '@shared/domain/control/room';
import { roomAlerts } from '@shared/domain/control/alerts';

/**
 * Pessoas e comunicação: avisar quem pediu quando o pedido chega em produção,
 * o roteiro da demo da sprint, a wiki viva e as perguntas ao histórico.
 */

/** Sábado, 12 de dezembro de 2026, 10:00. */
const NOW = new Date(2026, 11, 12, 10, 0);
const iso = (day: number, hour = 10): string => new Date(2026, 11, day, hour, 0).toISOString();
const ORG = 'https://dev.azure.com/empresa';

const PORTAL: SystemDef = {
  id: 'portal',
  name: 'Portal de pagamentos',
  cards: { azureProject: 'Pagamentos', board: 'Time' },
  code: { azureProject: 'Pagamentos' },
  pipelines: { azureProject: 'Pagamentos' },
  repositoryIds: [],
  pipelineIds: [],
  aiAllowed: true,
};

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'done',
    lastActivityAt: iso(1),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'live' }, hml: { status: 'live' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    systemId: 'portal',
    ...extra,
  };
}

const live = (day: number): Partial<Task> => ({ promotions: { dev: { status: 'live' }, hml: { status: 'live', updatedAt: iso(day - 1) }, prod: { status: 'live', updatedAt: iso(day) } } });

function release(id: string, taskIds: string[], extra: Partial<Release> = {}): Release {
  return { id, name: `release/2026-12-${id}`, createdAt: iso(8), status: 'live', taskIds, branches: [], updatedAt: iso(9, 19), ...extra };
}

function picture(extra: Partial<Snapshot> = {}): Snapshot {
  return {
    ...toSnapshot(emptyState()),
    features: ALL_FEATURES,
    systems: [PORTAL],
    variables: variablesOf({ AZURE_DEVOPS_ORG: { value: ORG, source: 'connect' } }, new Set()),
    ...extra,
  };
}

function host(start: Snapshot, services: Services) {
  let current = start;
  const actions = peopleActions({
    read: () => current,
    write: (next) => (current = next),
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-1` }),
    services,
  });
  return { actions, now: () => current };
}

/* ------------------------------------------------ 13: avisar quem pediu */

describe('avisar quem pediu quando chega em produção', () => {
  it('lista o que chegou em produção nos últimos dias, de quem se sabe quem pediu, e some depois de avisar', () => {
    const snapshot = picture({
      tasks: [
        task('a', { ...live(10), requestedBy: 'Marina Duarte', cardId: 4521 }),
        task('b', { ...live(10) }),
        task('c', { ...live(10), requestedBy: 'Carlos', requesterTold: { at: iso(11), how: 'told' } }),
        task('d', { ...live(1), requestedBy: 'Velho', promotions: { dev: { status: 'live' }, hml: { status: 'live' }, prod: { status: 'live', updatedAt: new Date(2026, 10, 1).toISOString() } } }),
        task('e', { requestedBy: 'Ana' }),
        task('f', { requestedBy: 'Bia', origin: { request: { id: 'r', text: 'x', from: 'Bia', source: 'teams', receivedAt: iso(1), chat: { name: 'Bia', url: 'https://teams.microsoft.com/l/chat/1' } }, draftBy: 'ai', automatic: false, createdAt: iso(1) } }),
      ],
      releases: [release('f', ['f'])],
    });
    const items = deliveredToTell(snapshot, NOW);
    expect(items.map((each) => each.task.id)).toEqual(['a', 'f']);
    expect(items[1]).toMatchObject({ who: 'Bia', chatUrl: 'https://teams.microsoft.com/l/chat/1', release: { id: 'f' } });
    // Na Sala, em "Para aprovar", e no sino, com a tarefa como destino.
    expect(forApproval(snapshot, NOW, null).filter((item) => item.kind === 'tell-requester').map((item) => (item.kind === 'tell-requester' ? item.who : ''))).toEqual(['Marina Duarte', 'Bia']);
    expect(roomAlerts(snapshot, NOW).filter((alert) => alert.key.startsWith('tell-requester:')).map((alert) => alert.target)).toEqual([
      { kind: 'task', taskId: 'a' },
      { kind: 'task', taskId: 'f' },
    ]);
  });

  it('a mensagem usa a linha das notas de versão do card, e os critérios como "é assim que usa"', () => {
    const notes = { text: '### Versão 2026-12-09\n\nDuas melhorias.\n\n- A segunda via já sai com os juros do dia (#4521)\n- Outra coisa (#4522)', by: 'ai' as const, at: iso(9) };
    const done = task('a', { cardId: 4521, title: 'Juros na segunda via', requestedBy: 'Marina Duarte', acceptance: ['Emitir a 2ª via', 'Conferir o valor', 'Baixar o PDF', 'Sobra'] });
    const snapshot = picture({ tasks: [done], releases: [release('x', ['a'], { notes })] });
    expect(businessLineOf(snapshot.releases[0], 4521)).toBe('A segunda via já sai com os juros do dia');
    expect(liveAtOf(snapshot, done)?.release?.id).toBe('x');
    const text = tellRequesterText(snapshot, done);
    expect(text).toContain('Oi, Marina! O que você pediu já está no ar: Juros na segunda via (#4521).');
    expect(text).toContain('A segunda via já sai com os juros do dia');
    expect(text).toContain('- Baixar o PDF');
    expect(text).not.toContain('Sobra');
    expect(firstName('Equipe de conciliação')).toBe('Equipe de conciliação');
  });

  it('avisar (ou não precisar) fica guardado na tarefa e no arquivo', async () => {
    const { actions, now } = host(picture({ tasks: [task('a', { ...live(10), requestedBy: 'Marina' })] }), {} as Services);
    await actions.tellRequester('a', 'told');
    const told = now().tasks[0]!;
    expect(told.requesterTold).toEqual({ at: NOW.toISOString(), how: 'told' });
    expect(told.history[0]?.text).toContain('Marina');
    expect(deliveredToTell(now(), NOW)).toEqual([]);
    const kept = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(now(), NOW)))));
    expect(kept.tasks[0]?.requesterTold).toEqual({ at: NOW.toISOString(), how: 'told' });
  });
});

/* ------------------------------------------------ 14: roteiro da demo */

describe('roteiro da demo da sprint', () => {
  const tasks = [
    task('feature', { ...live(8), cardId: 1, title: 'Pix parcelado', requestedBy: 'Marina', acceptance: ['Parcelar em 3x'], card: { url: 'u', state: 'Done', category: 'completed', type: 'User Story' } }),
    task('bug', { ...live(9), cardId: 2, title: 'Corrige data', card: { url: 'u', state: 'Done', category: 'completed', type: 'Bug' } }),
    task('old', { ...live(1), cardId: 3, title: 'Antigo' }),
    task('hml', { cardId: 4, title: 'Em homologação', promotions: { dev: { status: 'live' }, hml: { status: 'live', updatedAt: iso(11) }, prod: { status: 'not-started' } } }),
  ];

  it('entra o que chegou em produção no período; o que está em homologação só quando pedido, no fim', () => {
    const snapshot = picture({ tasks });
    expect(demoCandidates(snapshot, NOW, { days: 7, withHomologation: false }).map((each) => each.taskId)).toEqual(['feature', 'bug']);
    const all = demoCandidates(snapshot, NOW, { days: 14, withHomologation: true });
    expect(all.map((each) => each.taskId)).toEqual(['old', 'feature', 'bug', 'hml']);
    expect(plainOrder(all).map((each) => each.taskId)).toEqual(['old', 'feature', 'bug', 'hml']);
    const plain = plainDemoScript(all, { days: 14, withHomologation: true }, NOW);
    expect(plain.by).toBe('rules');
    expect(plain.steps[1]).toMatchObject({ taskId: 'feature', show: 'Parcelar em 3x', who: 'Marina' });
    expect(plain.from).toBe('2026-11-29');
  });

  it('a resposta da IA é conferida: só itens da lista, sem repetir, e o que ela esqueceu entra no fim', () => {
    const candidates = demoCandidates(picture({ tasks }), NOW, { days: 7, withHomologation: false });
    const answer = {
      opening: 'Abertura.',
      steps: [
        { id: 'bug', show: 'Mostre a data certa.', why: 'Evita reclamação.' },
        { id: 'bug', show: 'De novo.', why: '' },
        { id: 'inventado', show: 'Nada.', why: '' },
      ],
      closing: 'Fim.',
    };
    const script = readDemoAnswer(JSON.stringify(answer), candidates, { days: 7, withHomologation: false }, NOW)!;
    expect(script.by).toBe('ai');
    expect(script.steps.map((step) => step.taskId)).toEqual(['bug', 'feature']);
    expect(script.steps[0]?.why).toBe('Evita reclamação.');
    expect(readDemoAnswer({ steps: [] }, candidates, { days: 7, withHomologation: false }, NOW)).toBeNull();
    const markdown = demoMarkdown(script);
    expect(markdown).toContain('### Roteiro da demo: 06/12 a 12/12');
    expect(markdown).toContain('1. **#2 Corrige data**');
    expect(markdown).toContain('2. **#1 Pix parcelado** · Portal de pagamentos · pedido por Marina');
  });

  it('monta com a IA quando há, guarda o roteiro e conta os créditos', async () => {
    const assist = vi.fn(async () => ({ answer: JSON.stringify({ opening: 'Oi.', steps: [{ id: 'feature', show: 'Mostre.', why: 'Porque.' }], closing: 'Tchau.' }), credits: 0.4, model: 'm' }));
    const { actions, now } = host(picture({ tasks }), { ai: { assist } as unknown as AiService } as Services);
    const script = await actions.makeDemoScript({ days: 7, withHomologation: false });
    expect(assist).toHaveBeenCalledWith(expect.objectContaining({ kind: 'demo-script', items: expect.arrayContaining([expect.objectContaining({ id: 'feature', who: 'Marina' })]) }), expect.anything());
    expect(script.steps.map((step) => step.taskId)).toEqual(['feature', 'bug']);
    expect(now().demoScript).toEqual(script);
    expect(now().aiUsage.used).toBe(1);
    const kept = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(now(), NOW)))));
    expect(kept.demoScript?.steps.map((step) => step.taskId)).toEqual(['feature', 'bug']);
  });
});

/* ------------------------------------------------ 15: wiki viva */

describe('a wiki viva', () => {
  it('sugere as features que chegaram em produção há pouco (não os bugs), com a página do sistema', () => {
    const snapshot = picture({
      tasks: [
        task('a', { ...live(10), cardId: 1 }),
        task('bug', { ...live(10), cardType: 'Bug' }),
        task('done', { ...live(10), wikiDraft: { status: 'published', project: 'Pagamentos', path: '/Wiki/Portal', before: '', after: 'x', changes: [], startedAt: iso(10), finishedAt: iso(10) } }),
        task('none', { systemId: undefined, ...live(10) }),
      ],
    });
    expect(wikiCandidates(snapshot, NOW).map((each) => each.id)).toEqual(['a']);
    // A página em que a pessoa já publicou para o sistema é a próxima sugerida.
    expect(defaultWikiPath(snapshot, snapshot.tasks[0]!)).toBe('/Wiki/Portal');
    expect(normalizeWikiPath('  Portal de   pagamentos/../Regras ')).toBe('/Portal de pagamentos/Regras');
  });

  it('sem IA, a entrega entra em "O que mudou" (criada quando falta), a mais nova em cima', () => {
    const delivered = task('a', { cardId: 7, title: 'Pix parcelado', summary: 'Parcela em até 3x. Mais nada.' });
    const fresh = plainWikiPage('', delivered, iso(10));
    expect(fresh.page).toContain('## O que mudou\n\n- 10/12/2026: #7 Pix parcelado — Parcela em até 3x.');
    const existing = plainWikiPage('# Portal\n\n## O que mudou\n\n- 01/12/2026: antigo', delivered, iso(10));
    expect(existing.page).toBe('# Portal\n\n## O que mudou\n\n- 10/12/2026: #7 Pix parcelado — Parcela em até 3x.\n- 01/12/2026: antigo');
  });

  it('confere a resposta da IA e mostra o antes e depois linha a linha', () => {
    expect(readWikiAnswer({ page: '', changes: [] })).toBeNull();
    expect(readWikiAnswer(JSON.stringify({ page: '# P\n\nsenha: hunter2', changes: ['Muda a regra'] }))?.changes).toEqual(['Muda a regra']);
    const lines = wikiDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(lines).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'd' },
    ]);
    expect(diffCount(lines)).toEqual({ added: 2, removed: 1 });
  });

  function wikiAzure(saved: Array<{ content: string; version?: string }>, page: { content: string; version?: string } | null = { content: '# Portal\n', version: '"v1"' }): AzureService {
    return {
      wikis: vi.fn(async () => [{ id: 'Pagamentos.wiki', name: 'Pagamentos.wiki', type: 'projectWiki' as const }]),
      wikiPage: vi.fn(async () => page),
      saveWikiPage: vi.fn(async (_org: string, _project: string, _wiki: string, _path: string, content: string, version?: string) => {
        if (version === '"velha"') throw new CardChangedError();
        saved.push({ content, ...(version ? { version } : {}) });
        return { version: '"v2"', url: 'https://dev.azure.com/empresa/Pagamentos/_wiki/x' };
      }),
    } as unknown as AzureService;
  }

  it('propõe com a IA, e só grava na wiki depois de aprovado, com a versão lida', async () => {
    const saved: Array<{ content: string; version?: string }> = [];
    const assist = vi.fn(async () => ({ answer: JSON.stringify({ page: '# Portal\n\nNovo.', changes: ['Acrescenta o Pix.'] }), credits: 0.5, model: 'm' }));
    const { actions, now } = host(picture({ tasks: [task('a', { ...live(10), cardId: 1 })] }), { azure: wikiAzure(saved), ai: { assist } as unknown as AiService } as unknown as Services);
    await actions.proposeWiki('a');
    const draft = now().tasks[0]!.wikiDraft!;
    expect(draft).toMatchObject({ status: 'ready', path: '/Portal de pagamentos', before: '# Portal\n', after: '# Portal\n\nNovo.', changes: ['Acrescenta o Pix.'], version: '"v1"', by: 'ai', wikiId: 'Pagamentos.wiki' });
    expect(assist).toHaveBeenCalledWith(expect.objectContaining({ kind: 'wiki-page', page: '# Portal\n', system: 'Portal de pagamentos' }), expect.anything());
    expect(saved).toEqual([]);
    expect(forApproval(now(), NOW, null).some((item) => item.kind === 'wiki' && item.ready)).toBe(true);

    expect(await actions.publishWiki('a', '# Portal\n\nNovo, ajustado.')).toEqual({ ok: true });
    expect(saved).toEqual([{ content: '# Portal\n\nNovo, ajustado.', version: '"v1"' }]);
    expect(now().tasks[0]!.wikiDraft).toMatchObject({ status: 'published', url: 'https://dev.azure.com/empresa/Pagamentos/_wiki/x', version: '"v2"' });
    expect(now().tasks[0]!.history[0]?.text).toContain('/Portal de pagamentos');
  });

  it('quando alguém mudou a página depois, não grava por cima e diz o que fazer', async () => {
    const saved: Array<{ content: string; version?: string }> = [];
    const { actions, now } = host(picture({ tasks: [task('a', { ...live(10) })] }), { azure: wikiAzure(saved, { content: '# P', version: '"velha"' }) } as unknown as Services);
    await actions.proposeWiki('a', 'Portal');
    expect(now().tasks[0]!.wikiDraft).toMatchObject({ status: 'ready', path: '/Portal', by: 'rules' });
    const result = await actions.publishWiki('a', 'x');
    expect(result).toEqual({ ok: false, said: expect.stringContaining('Alguém mudou a página') });
    expect(saved).toEqual([]);
  });

  it('sem wiki no projeto, ou sem acesso, a proposta falha com o motivo; deixar como está tira da lista', async () => {
    const azure = { wikis: vi.fn(async () => []), wikiPage: vi.fn() } as unknown as AzureService;
    const { actions, now } = host(picture({ tasks: [task('a', { ...live(10) })] }), { azure } as unknown as Services);
    await actions.proposeWiki('a');
    expect(now().tasks[0]!.wikiDraft).toMatchObject({ status: 'failed', problem: expect.stringContaining('não tem wiki') });
    const denied = { wikis: vi.fn(async () => Promise.reject(new ConnectError('no-access', '403 denied'))), wikiPage: vi.fn() } as unknown as AzureService;
    const other = host(picture({ tasks: [task('a', { ...live(10) })] }), { azure: denied } as unknown as Services);
    await other.actions.proposeWiki('a');
    expect(other.now().tasks[0]!.wikiDraft?.problem).toContain('não deixou');
    await actions.dismissWiki('a');
    expect(now().tasks[0]!.wikiDraft?.status).toBe('dismissed');
    expect(forApproval(now(), NOW, null).some((item) => item.kind === 'wiki')).toBe(false);
    const kept = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(now(), NOW)))));
    expect(kept.tasks[0]?.wikiDraft?.status).toBe('dismissed');
  });
});

/* ------------------------------------------------ 16: pergunte ao histórico */

describe('pergunte ao histórico', () => {
  it('reconhece uma pergunta', () => {
    expect(looksLikeQuestion('quando mexemos no cálculo de juros?')).toBe(true);
    expect(looksLikeQuestion('o que subiu na quinta')).toBe(true);
    expect(looksLikeQuestion('quem aprovou o #4521')).toBe(true);
    expect(looksLikeQuestion('boletos')).toBe(false);
    expect(looksLikeQuestion('sobe o #4521 hoje')).toBe(false);
  });

  it('entende o período da pergunta', () => {
    const thursday = questionPeriod('o que subiu na quinta?', NOW)!;
    expect(thursday.from).toEqual(new Date(2026, 11, 10));
    expect(questionPeriod('e ontem?', NOW)!.from).toEqual(new Date(2026, 11, 11));
    expect(questionPeriod('o que subiu semana passada?', NOW)!.from).toEqual(new Date(2026, 10, 30));
    expect(questionPeriod('o que houve em 04/12?', NOW)!.from).toEqual(new Date(2026, 11, 4));
    expect(questionPeriod('quando mexemos nos juros?', NOW)).toBeUndefined();
  });

  const audit: AuditEntry[] = [
    {
      id: 'au1',
      at: iso(10, 19),
      kind: 'release',
      environment: 'prod',
      status: 'live',
      how: 'schedule',
      by: 'joao@empresa.com',
      tasks: [{ id: 'a', title: 'Juros na segunda via', cardId: 4521 }],
      release: 'release/2026-12-10-1900',
      approvals: [{ kind: 'client', by: 'Marina Duarte' }],
    },
  ];
  const tasks = [
    task('a', { cardId: 4521, title: 'Juros na segunda via', summary: 'O cálculo de juros da segunda via usa a taxa do dia.', history: [{ at: iso(3), text: 'Mexeu no cálculo de juros' }] }),
    task('b', { cardId: 4530, title: 'Pix parcelado', summary: 'Parcelar.' }),
  ];

  it('acha os fatos que têm a ver: palavras, número do card e período', () => {
    const snapshot = picture({ tasks, audit, releases: [release('r', ['a'], { updatedAt: iso(10, 19), branches: [{ repository: 'portal-api', branch: 'release/x', base: 'main', picked: [{ taskId: 'a', commits: [{ sha: '1', subject: 'Corrige juros' }] }], leftOut: [] }] })] });
    const facts = historyFacts(snapshot, (id) => ({ dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção' })[id]);
    const juros = rankFacts(facts, 'quando mexemos no cálculo de juros?', NOW).facts.map((fact) => fact.id);
    expect(juros).toContain('history:a:0');
    expect(juros).toContain('task:a');
    expect(juros).not.toContain('task:b');
    const approved = rankFacts(facts, 'quem aprovou o #4521?', NOW).facts;
    expect(approved[0]?.id).toBe('audit:au1');
    expect(approved[0]?.text).toContain('Marina Duarte');
    const thursday = rankFacts(facts, 'o que subiu na quinta?', NOW);
    expect(thursday.facts.map((fact) => fact.id).sort()).toEqual(['audit:au1', 'release:r']);
  });

  it('a IA responde só com os fatos mandados; sem IA, a resposta é a lista', async () => {
    const snapshot = picture({ tasks, audit });
    const assist = vi.fn(async () => ({ answer: JSON.stringify({ answer: 'A Marina aprovou em 10/12.', sources: ['audit:au1', 'inventado'] }), credits: 0.2, model: 'm' }));
    const withAi = host(snapshot, { ai: { assist } as unknown as AiService } as Services);
    const answer = await withAi.actions.askHistory('quem aprovou o #4521?');
    expect(answer).toMatchObject({ by: 'ai', answer: 'A Marina aprovou em 10/12.' });
    expect(answer.sources.map((fact) => fact.id)).toEqual(['audit:au1']);
    expect(readHistoryAnswer({ answer: '' }, [])).toBeNull();

    const without = host({ ...snapshot, features: { ...ALL_FEATURES, ai: false } }, {} as Services);
    const plain = await without.actions.askHistory('quem aprovou o #4521?');
    expect(plain.by).toBe('search');
    expect(plain.sources[0]?.id).toBe('audit:au1');
    const nothing = await without.actions.askHistory('quando mexemos no foguete espacial?');
    expect(nothing.sources).toEqual([]);
  });
});
