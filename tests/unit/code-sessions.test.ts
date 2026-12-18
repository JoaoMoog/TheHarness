import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { InboxItem, RepositoryDef, SystemDef, Task } from '@shared/domain/model';
import {
  bigReasons,
  cleanPrompt,
  shortPrompt,
  bigWithoutCard,
  cardNumbersIn,
  decide,
  folderOfWorkspace,
  isInside,
  linkCodeSessions,
  pathOfUri,
  readChatSession,
  readCliSession,
  readFlatYaml,
  readSessionDecisions,
  replayMutations,
  repositoryOfSession,
  sessionsOfTask,
  systemOfSession,
} from '@shared/domain/vscode/sessions';
import type { CodeSession } from '@shared/domain/vscode/sessions';
import { readSettings } from '@shared/application/persisted';
import { createSampleApi } from '@shared/adapters/sample/api';
import { sessionCard, sessionComment } from '@shared/presentation/textos-sessoes';
import { createChatHistory, copilotStateDir, vscodeUserDirs } from '../../src/main/adapters/vscode/chat-history';
import { parseSessionLog } from '../../src/main/adapters/git/repos';

const NOW = new Date('2026-12-16T15:00:00Z');
const iso = (hoursAgo: number): string => new Date(NOW.getTime() - hoursAgo * 3600_000).toISOString();

function session(extra: Partial<CodeSession> = {}): CodeSession {
  return { id: 's1', source: 'chat', app: 'VS Code', title: 'Uma sessão', startedAt: iso(2), lastAt: iso(1), turns: 3, prompts: [], files: [], ...extra };
}

function repo(id: string, localPath: string, extra: Partial<RepositoryDef> = {}): RepositoryDef {
  return { id, name: id, azureProject: 'P', localPath, baseBranch: 'main', environmentBranches: { dev: 'develop', hml: 'homologation', prod: 'main' }, ...extra };
}

function task(extra: Partial<Task> & Pick<Task, 'id'>): Task {
  return { title: 'Tarefa', summary: '', acceptance: [], priority: 2, stage: 'doing', repositories: [], lastActivityAt: iso(1), ...extra } as Task;
}

describe('leitura das sessões do VS Code', () => {
  it('aplica o registro de mudanças do .jsonl: pôr, acrescentar, cortar e apagar', () => {
    const lines = [
      JSON.stringify({ kind: 0, v: { sessionId: 'abc', creationDate: 1765890000000, requests: [] } }),
      JSON.stringify({ kind: 1, k: ['customTitle'], v: 'Ajustar o limite' }),
      JSON.stringify({ kind: 2, k: ['requests'], v: [{ message: { text: 'primeiro' } }, { message: { text: 'segundo' } }] }),
      JSON.stringify({ kind: 2, k: ['requests'], v: [{ message: { text: 'trocado' } }], i: 1 }),
      JSON.stringify({ kind: 1, k: ['requests', 0, 'modelId'], v: 'copilot/gpt-5.5' }),
      JSON.stringify({ kind: 2, k: ['requests', 0, 'response'], v: [{ kind: 'textEditGroup', uri: { scheme: 'file', path: '/c:/repo/a.ts' } }] }),
      JSON.stringify({ kind: 1, k: ['apagar'], v: 1 }),
      JSON.stringify({ kind: 3, k: ['apagar'] }),
      'linha que não é json',
    ];
    const state = replayMutations(lines)!;
    expect(state['customTitle']).toBe('Ajustar o limite');
    expect((state['requests'] as unknown[]).length).toBe(2);
    expect(state).not.toHaveProperty('apagar');
    const read = readChatSession(state, { app: 'VS Code', folder: 'C:\\repo', fallbackAt: iso(0) })!;
    expect(read).toMatchObject({ id: 'abc', title: 'Ajustar o limite', turns: 2, prompts: ['primeiro', 'trocado'], model: 'gpt-5.5', folder: 'C:\\repo', files: ['c:/repo/a.ts'] });
  });

  it('lê o .json antigo: título pelo primeiro pedido, modo agente, arquivos e sem segredos', () => {
    const value = {
      sessionId: 'old',
      creationDate: Date.parse(iso(3)),
      lastMessageDate: Date.parse(iso(1)),
      requests: [
        { message: { text: 'Corrige o login. O token é ghp_abcdefghijklmnopqrstuvwxyz0123456789 por favor' }, agent: { id: 'github.copilot.editsAgent' }, timestamp: Date.parse(iso(3)), response: [{ kind: 'codeblockUri', uri: 'file:///c%3A/repo/Login.cs' }] },
        { message: { text: 'Agora os testes' }, timestamp: Date.parse(iso(1)), editedFileEvents: [{ uri: { fsPath: 'C:\\repo\\LoginTests.cs' } }] },
      ],
    };
    const read = readChatSession(value, { app: 'VS Code', fallbackAt: iso(0) })!;
    expect(read.title).toBe('Corrige o login');
    expect(read.mode).toBe('agent');
    expect(read.prompts[0]).not.toContain('ghp_');
    expect(read.files).toEqual(['C:\\repo\\Login.cs', 'C:\\repo\\LoginTests.cs']);
    expect(read.startedAt).toBe(iso(3));
    expect(read.lastAt).toBe(iso(1));
  });

  it('uma sessão sem pedidos não conta', () => {
    expect(readChatSession({ sessionId: 'x', requests: [] }, { app: 'VS Code', fallbackAt: iso(0) })).toBeNull();
  });

  it('acha a pasta no workspace.json (pasta ou .code-workspace) e converte o file:// do Windows', () => {
    expect(folderOfWorkspace({ folder: 'file:///c%3A/Users/joao/projetos/portal-api' })).toBe('C:\\Users\\joao\\projetos\\portal-api');
    expect(folderOfWorkspace({ workspace: 'file:///home/joao/meu.code-workspace' })).toBe('/home/joao');
    expect(pathOfUri('vscode-remote://ssh/x')).toBeUndefined();
  });

  it('lê uma sessão do Copilot CLI (eventos + workspace.yaml)', () => {
    const events = [
      { type: 'session.start', timestamp: iso(2), data: { context: { cwd: '/home/joao/portal-api', branch: 'feature/4498-boleto' }, selectedModel: 'claude-sonnet-5.5' } },
      { type: 'user.message', timestamp: iso(2), data: { content: 'Por que a segunda via sai errada?' } },
      { type: 'tool.execution_start', timestamp: iso(1.8), data: { toolName: 'edit', arguments: { path: '/home/joao/portal-api/src/SegundaVia.cs' } } },
      { type: 'tool.execution_start', timestamp: iso(1.7), data: { toolName: 'bash', arguments: { command: 'dotnet test' } } },
      { type: 'user.message', timestamp: iso(1.5), data: { content: 'Roda os testes' } },
    ].map((each) => JSON.stringify(each));
    const yaml = readFlatYaml('id: s-cli\nsummary: "Vencimento da segunda via"\ncreated_at: ' + iso(2) + '\n');
    const read = readCliSession(events, { id: 's-cli', workspace: yaml, fallbackAt: iso(0) })!;
    expect(read).toMatchObject({ source: 'cli', title: 'Vencimento da segunda via', folder: '/home/joao/portal-api', branch: 'feature/4498-boleto', turns: 2, mode: 'agent', model: 'claude-sonnet-5.5', files: ['/home/joao/portal-api/src/SegundaVia.cs'] });
  });
});

describe('ligar as sessões', () => {
  const repos = [repo('portal-api', 'D:\\projetos\\portal\\portal-api', { localBranch: 'feature/4521-limite' }), repo('portal', 'D:\\projetos\\portal')];
  const tasks = [
    task({ id: 't-4521', cardId: 4521, title: 'Limite do PIX', repositories: [{ repositoryId: 'portal-api', branch: 'feature/4521-limite', unsentChanges: 0, changedFiles: 0 }] as Task['repositories'] }),
    task({ id: 't-4498', cardId: 4498, title: 'Segunda via', repositories: [{ repositoryId: 'portal-api', branch: 'feature/4498-boleto', unsentChanges: 0, changedFiles: 0 }] as Task['repositories'], origin: { request: { id: 'r', text: 'x', from: 'Marina', source: 'teams', receivedAt: iso(30), chat: { name: 'Marina' } } } as Task['origin'] }),
  ];
  const inbox: InboxItem[] = [{ id: 'in-1', text: 'O relatório de pagamentos do mês está saindo sem os estornos. O financeiro fecha na sexta.', from: 'Marina Duarte', source: 'teams', receivedAt: iso(5) }];
  const link = (sessions: CodeSession[], extra: Partial<Parameters<typeof linkCodeSessions>[0]> = {}) =>
    linkCodeSessions({ sessions, tasks, repositories: repos, inbox, decisions: [], commits: new Map(), now: NOW, ...extra });

  it('o repositório pela pasta (o clone mais fundo ganha) ou pelos arquivos', () => {
    expect(repositoryOfSession({ folder: 'd:/projetos/portal/portal-api/src', files: [] }, repos)?.id).toBe('portal-api');
    expect(repositoryOfSession({ files: ['D:\\projetos\\portal\\portal-api\\a.cs', 'D:\\projetos\\portal\\portal-api\\b.cs'] }, repos)?.id).toBe('portal-api');
    expect(isInside('C:\\a\\bc', 'C:\\a\\b')).toBe(false);
  });

  it('números de card citados', () => {
    expect(cardNumbersIn('No #4521 e AB#77, card 1234; build 2026')).toEqual([4521, 77, 1234]);
  });

  it('liga pelo número do card, pela branch, e traz o pedido do Teams', () => {
    const [byNumber, byBranch] = link([
      session({ id: 'a', title: 'Ajustar o #4521', folder: 'D:\\projetos\\portal\\portal-api' }),
      session({ id: 'b', source: 'cli', branch: 'feature/4498-boleto', folder: 'D:\\projetos\\portal\\portal-api', lastAt: iso(30), startedAt: iso(31) }),
    ]);
    expect(byNumber).toMatchObject({ taskId: 't-4521', cardId: 4521, linkedBy: 'card-number', repositoryId: 'portal-api', branchSeen: 'feature/4521-limite' });
    expect(byBranch).toMatchObject({ taskId: 't-4498', linkedBy: 'branch', request: { source: 'teams', from: 'Marina', chat: 'Marina' } });
  });

  it('a branch dos commits vale para ligar; os commits contam para "trabalho grande"', () => {
    const commits = new Map([['c', [1, 2, 3].map((n) => ({ sha: `${n}`.repeat(8), subject: `commit ${n}`, at: iso(1), branch: 'feature/4498-boleto' }))]]);
    const [one] = link([session({ id: 'c', folder: 'D:\\projetos\\portal\\portal-api', lastAt: iso(5), startedAt: iso(6) })], { commits });
    expect(one).toMatchObject({ taskId: 't-4498', linkedBy: 'branch', big: true, bigWhy: [{ kind: 'commits', count: 3 }] });
  });

  it('trabalho grande sem card, que parece um pedido solto; a decisão da pessoa manda', () => {
    // Poucas palavras em comum não ligam a ninguém (18/12: ligava ao pedido de outra pessoa).
    const weak = session({ id: 'w', title: 'Estornos', prompts: ['Inclui os estornos no relatório'], turns: 12, startedAt: iso(4), lastAt: iso(1) });
    expect(link([weak])[0]!.maybeRequest).toBeUndefined();
    const big = session({ id: 'd', title: 'Estornos no relatório mensal', prompts: ['Inclui os estornos no relatório de pagamentos do mês, o financeiro fecha na sexta'], turns: 12, startedAt: iso(4), lastAt: iso(1) });
    const [loose] = link([big]);
    expect(loose).toMatchObject({ big: true, maybeRequest: { inboxId: 'in-1', from: 'Marina Duarte' } });
    expect(loose!.bigWhy.map((each) => each.kind)).toEqual(['turns', 'hours']);
    expect(bigWithoutCard({ at: '', places: [], sessions: [loose!] })).toHaveLength(1);

    const [none] = link([big], { decisions: [{ sessionId: 'd', noCard: true, at: iso(0) }] });
    expect(none!.noCard).toBe(true);
    expect(bigWithoutCard({ at: '', places: [], sessions: [none!] })).toHaveLength(0);

    const [manual] = link([big], { decisions: [{ sessionId: 'd', taskId: 't-4521', at: iso(0) }] });
    expect(manual).toMatchObject({ taskId: 't-4521', linkedBy: 'manual', cardId: 4521 });
    expect(sessionsOfTask({ at: '', places: [], sessions: [manual!] }, tasks[0]!)).toHaveLength(1);

    // O card criado agora, antes de a tarefa chegar: já conta como ligado.
    const [fresh] = link([big], { decisions: [{ sessionId: 'd', cardId: 9001, at: iso(0) }] });
    expect(fresh).toMatchObject({ cardId: 9001, linkedBy: 'manual' });
    expect(bigWithoutCard({ at: '', places: [], sessions: [fresh!] })).toHaveLength(0);
  });

  it('uma conversa curta não é trabalho grande', () => {
    expect(bigReasons(session({ turns: 2 }), 0)).toEqual([]);
  });

  it('as decisões: guardar troca a velha, null esquece, o disco é conferido', () => {
    let decisions = decide([], 's', { noCard: true }, iso(1));
    decisions = decide(decisions, 's', { taskId: 't' }, iso(0));
    expect(decisions).toEqual([{ sessionId: 's', taskId: 't', at: iso(0) }]);
    expect(decide(decisions, 's', null, iso(0))).toEqual([]);
    expect(readSessionDecisions([{ sessionId: 's', at: iso(0), noCard: true }, { sessionId: 'x', at: iso(0) }, 'lixo'])).toEqual([{ sessionId: 's', at: iso(0), noCard: true }]);
    expect(readSettings({ codeSessions: false, codeSessionLinks: [{ sessionId: 's', at: iso(0), cardId: 7 }] })).toMatchObject({ codeSessions: false, codeSessionLinks: [{ sessionId: 's', cardId: 7 }] });
  });

  it('o comentário e o card que nascem da sessão', () => {
    const [linked] = link([session({ id: 'a', title: 'Ajustar o #4521', folder: 'D:\\projetos\\portal\\portal-api', prompts: ['Corrige o limite'], files: ['D:\\projetos\\portal\\portal-api\\Limite.cs'] })], {
      commits: new Map([['a', [{ sha: 'abcdef1234', subject: 'limite por CPF', at: iso(1) }]]]),
    });
    const comment = sessionComment(linked!, repos);
    expect(comment).toContain('Repositório portal-api');
    expect(comment).toContain('- Corrige o limite');
    expect(comment).toContain('abcdef1 limite por CPF');
    expect(comment).toContain('Limite.cs');
    expect(sessionCard(linked!)).toMatchObject({ title: 'Ajustar o #4521', acceptance: [] });
  });
});

describe('o leitor do disco (só leitura)', () => {
  let home = '';
  afterEach(async () => {
    if (home) await rm(home, { recursive: true, force: true });
  });

  it('acha as pastas do VS Code e do Copilot CLI em cada sistema', () => {
    expect(vscodeUserDirs('C:\\Users\\j', 'win32', { APPDATA: 'C:\\Users\\j\\AppData\\Roaming' })[0]!.dir).toContain(join('Code', 'User'));
    expect(vscodeUserDirs('/Users/j', 'darwin', {})[0]!.dir).toBe(join('/Users/j', 'Library', 'Application Support', 'Code', 'User'));
    expect(copilotStateDir('/home/j', { COPILOT_HOME: '/opt/copilot' })).toBe(join('/opt/copilot', 'session-state'));
  });

  it('lê o chat (jsonl preferido ao json), as janelas sem pasta e o Copilot CLI; pula o que é velho', async () => {
    home = await mkdtemp(join(tmpdir(), 'maestro-sessoes-'));
    const user = join(home, '.config', 'Code', 'User');
    const ws = join(user, 'workspaceStorage', 'hash1');
    await mkdir(join(ws, 'chatSessions'), { recursive: true });
    await writeFile(join(ws, 'workspace.json'), JSON.stringify({ folder: 'file:///home/j/portal-api' }));
    const base = { sessionId: 'chat-1', creationDate: Date.now() - 3600_000, requests: [{ message: { text: 'versão antiga' } }] };
    await writeFile(join(ws, 'chatSessions', 'chat-1.json'), JSON.stringify(base));
    await writeFile(
      join(ws, 'chatSessions', 'chat-1.jsonl'),
      [JSON.stringify({ kind: 0, v: { ...base, requests: [] } }), JSON.stringify({ kind: 2, k: ['requests'], v: [{ message: { text: 'versão nova' } }] })].join('\n'),
    );
    await writeFile(join(ws, 'chatSessions', 'velha.json'), JSON.stringify({ sessionId: 'velha', requests: [{ message: { text: 'antiga' } }] }));
    const old = new Date(Date.now() - 40 * 24 * 3600_000);
    await utimes(join(ws, 'chatSessions', 'velha.json'), old, old);
    const empty = join(user, 'globalStorage', 'emptyWindowChatSessions');
    await mkdir(empty, { recursive: true });
    await writeFile(join(empty, 'solta.json'), JSON.stringify({ sessionId: 'solta', requests: [{ message: { text: 'pergunta solta' } }] }));
    const cli = join(home, '.copilot', 'session-state', 'cli-1');
    await mkdir(cli, { recursive: true });
    await writeFile(join(cli, 'events.jsonl'), [JSON.stringify({ type: 'user.message', timestamp: new Date().toISOString(), data: { content: 'oi CLI' } })].join('\n'));
    await writeFile(join(cli, 'workspace.yaml'), 'cwd: /home/j/portal-api\nbranch: feature/x\n');

    const reader = createChatHistory({ home, platform: 'linux', env: {} });
    const since = new Date(Date.now() - 14 * 24 * 3600_000).toISOString();
    const { sessions, places } = await reader.scan({ since, max: 60 });
    expect(sessions.map((each) => each.id).sort()).toEqual(['chat-1', 'cli-1', 'solta']);
    expect(sessions.find((each) => each.id === 'chat-1')).toMatchObject({ prompts: ['versão nova'], folder: '/home/j/portal-api' });
    expect(sessions.find((each) => each.id === 'cli-1')).toMatchObject({ branch: 'feature/x', source: 'cli' });
    expect(places).toEqual([
      { app: 'VS Code', found: 2 },
      { app: 'Copilot CLI', found: 1 },
    ]);
    // A segunda leitura usa o que já leu: o mesmo resultado.
    expect((await reader.scan({ since, max: 60 })).sessions).toHaveLength(3);
  });

  it('sem VS Code nem Copilot CLI: nada, sem erro', async () => {
    home = await mkdtemp(join(tmpdir(), 'maestro-sessoes-'));
    expect(await createChatHistory({ home, platform: 'linux', env: {} }).scan({ since: iso(100), max: 10 })).toEqual({ sessions: [], places: [] });
  });

  it('os commits do git log, com a branch de onde vieram', () => {
    const out = '\x1eabc1234def\x1f2026-12-16T10:00:00-03:00\x1frefs/heads/feature/x\x1fCorrige o limite\n\x1enão-sha\x1fx\x1fy\x1fz';
    expect(parseSessionLog(out)).toEqual([{ sha: 'abc1234def', at: '2026-12-16T13:00:00.000Z', subject: 'Corrige o limite', branch: 'feature/x' }]);
  });
});

describe('no exemplo', () => {
  it('liga as sessões de mentira, pede card na grande e registra no card só com aprovação', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    await api.refreshCodeSessions();
    let snapshot = await api.getSnapshot();
    const sessions = snapshot.codeSessions!.sessions;
    expect(sessions.find((each) => each.id === 'sessao-limite-noite')).toMatchObject({ taskId: 't-4521', linkedBy: 'card-number', repositoryId: 'portal-api' });
    expect(sessions.find((each) => each.id === 'sessao-limite-noite')!.commits).toHaveLength(2);
    expect(sessions.find((each) => each.id === 'sessao-segunda-via')).toMatchObject({ taskId: 't-4498', linkedBy: 'branch' });
    expect(sessions.find((each) => each.id === 'sessao-estornos')).toMatchObject({ big: true, maybeRequest: { inboxId: 'in-1' } });
    expect(bigWithoutCard(snapshot.codeSessions).map((each) => each.id).sort()).toEqual(['sessao-cliente-http', 'sessao-estornos']);

    await api.decideCodeSession({ sessionId: 'sessao-cliente-http', link: { noCard: true } });
    snapshot = await api.getSnapshot();
    expect(bigWithoutCard(snapshot.codeSessions).map((each) => each.id)).toEqual(['sessao-estornos']);

    const waiting = await api.commentCodeSession({ sessionId: 'sessao-limite-noite', apply: false });
    expect(waiting.status).toBe('waiting');
    snapshot = await api.getSnapshot();
    expect(snapshot.chatRequests?.find((each) => each.id === waiting.requestId)).toMatchObject({ kind: 'card-comment', status: 'waiting', origin: 'vscode-session' });

    const done = await api.commentCodeSession({ sessionId: 'sessao-limite-noite', apply: true });
    expect(done.status).toBe('done');
    expect(await api.commentCodeSession({ sessionId: 'sessao-estornos', apply: true })).toEqual({ status: 'no-card' });

    await api.saveSettings({ codeSessions: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await api.getSnapshot()).codeSessions).toBeUndefined();
  });
});

describe('o texto do pedido, limpo para ler', () => {
  it('troca "\\n" escrito por quebra de linha e tira anexos, lembretes e #file', () => {
    const raw = 'Inclui os estornos em #file:src\\relatorios\\Mensal.cs:\\n- cada um numa linha\\n- desconta do total\\n\\n\\n<attachments><attachment id="x">public class X { }</attachment></attachments>';
    expect(cleanPrompt(raw)).toBe('Inclui os estornos em Mensal.cs:\n- cada um numa linha\n- desconta do total');
  });

  it('fica só com o que está em <userRequest>, sem linhas vazias repetidas', () => {
    expect(cleanPrompt('<reminder>use as ferramentas</reminder>\n<userRequest>\nArruma o login\n\n\n\nfaz os testes\n</userRequest>')).toBe('Arruma o login\n\nfaz os testes');
  });

  it('bloco de código vira ‹código›, link de arquivo vira o nome, caminho do Windows fica', () => {
    expect(cleanPrompt('Olha isso:\n```ts\nconst a = 1;\n```\ne corrige')).toBe('Olha isso:\n‹código›\ne corrige');
    expect(cleanPrompt('Veja [Foo.cs](file:///c:/x/Foo.cs) agora')).toBe('Veja Foo.cs agora');
    expect(cleanPrompt('Abre C:\\novo\\teste.txt e corrige')).toBe('Abre C:\\novo\\teste.txt e corrige');
  });

  it('o pedido guardado mantém as linhas e corta no tamanho', () => {
    expect(shortPrompt('a\\nb')).toBe('a\nb');
    expect(shortPrompt('x'.repeat(500))).toHaveLength(400);
  });
});

describe('o sistema do card de uma sessão', () => {
  const system = (id: string, name: string, extra: Partial<SystemDef> = {}): SystemDef => ({
    id,
    name,
    cards: { azureProject: 'Cards', board: `${name} Team` },
    code: { azureProject: 'P' },
    pipelines: { azureProject: 'P' },
    repositoryIds: [],
    pipelineIds: [],
    aiAllowed: true,
    ...extra,
  });
  const repos = [repo('portal-api', 'D:\\portal\\api'), repo('approver-api', 'D:\\approver\\api', { azureProject: 'Approver' })];

  it('o sistema que lista o repositório ganha, não o primeiro da lista', () => {
    const systems = [system('portal', 'Portal'), system('approver', 'Approver', { repositoryIds: ['approver-api'] })];
    expect(systemOfSession({ repositoryId: 'approver-api' }, systems, repos, [])).toEqual({ systemId: 'approver', why: 'repository' });
  });

  it('sem lista, o do projeto do código; depois o nome; depois a tarefa; sem nada, nenhum', () => {
    const systems = [system('portal', 'Portal'), system('approver', 'Aprovador', { code: { azureProject: 'Approver' } })];
    expect(systemOfSession({ repositoryId: 'approver-api' }, systems, repos, [])).toEqual({ systemId: 'approver', why: 'project' });
    expect(systemOfSession({ repositoryName: 'portal-web', folder: 'D:\\x\\portal-web' }, systems, repos, [])).toEqual({ systemId: 'portal', why: 'name' });
    expect(systemOfSession({ taskId: 't1' }, systems, repos, [{ id: 't1', systemId: 'approver' }])).toEqual({ systemId: 'approver', why: 'task' });
    expect(systemOfSession({ folder: 'D:\\outro' }, systems, repos, [])).toBeUndefined();
  });
});
