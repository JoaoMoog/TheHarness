import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import type { TeamsMessage } from '@shared/domain/tasks/teams';
import {
  decided,
  homologCode,
  homologGroupOf,
  noteOfMessage,
  postForMessage,
  postHtml,
  readVerdict,
  sheetResults,
  withNote,
  withReactions,
  withSheet,
} from '@shared/domain/delivery/homolog-group';
import type { HomologPost } from '@shared/domain/delivery/homolog-group';
import { releaseCandidates } from '@shared/domain/delivery/release';
import { homologGroupActions } from '@shared/application/delivery/homolog-group';
import { teamsActions } from '@shared/application/tasks/teams';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { Services } from '@shared/application/ports';
import * as connected from '@shared/domain/connections/connected-state';
import { setVariables } from '@shared/domain/connections/connected-state';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { writeXlsx } from '@shared/kernel/xlsx';
import { t } from '@shared/presentation/textos';
import { readFirstSheet } from '../../src/main/adapters/microsoft365/xlsx-read';
import { messageOf } from '../../src/main/adapters/microsoft365/teams';

const NOW = new Date(2026, 11, 12, 10, 0);
const at = (minutes: number): string => new Date(NOW.getTime() + minutes * 60_000).toISOString();
const CHAT = '19:homolog@thread.v2';

const waitingPost = (overrides: Partial<HomologPost> = {}): HomologPost => ({
  status: 'waiting',
  chatId: CHAT,
  chatName: 'Homologação',
  code: '#H-4467',
  messageId: 'm-post',
  postedAt: at(0),
  notes: [],
  ...overrides,
});

const reply = (id: string, text: string, minutes: number, extra: Partial<TeamsMessage> = {}): TeamsMessage => ({
  id,
  chatId: CHAT,
  chatName: 'Homologação',
  from: 'Paula Reis',
  text,
  at: at(minutes),
  ...extra,
});

describe('o que uma resposta no grupo quer dizer', () => {
  it.each([
    ['Aprovado!', 'approved'],
    ['testado e aprovado, pode seguir', 'approved'],
    ['Pode subir 🚀', 'approved'],
    ['Tudo certo por aqui', 'approved'],
    ['👍', 'approved'],
    ['Reprovado, o PDF sai em branco', 'rejected'],
    ['não aprovado ainda', 'rejected'],
    ['O caso 3 falhou', 'rejected'],
    ['Deu erro ao clicar em baixar', 'rejected'],
    ['Não funcionou no celular', 'rejected'],
    ['O botão está um pouco escondido', 'note'],
    ['Quando vai para produção?', 'note'],
  ] as const)('"%s" → %s', (text, verdict) => {
    expect(readVerdict(text)).toBe(verdict);
  });
});

describe('a qual funcionalidade a resposta se refere', () => {
  const task = (id: string, post: HomologPost | undefined, cardId?: number): Task => ({ ...buildSampleSnapshot(NOW).tasks[0]!, id, ...(cardId ? { cardId } : {}), homologPost: post });
  const a = task('a', waitingPost({ code: '#H-1001', messageId: 'm-a' }));
  const b = task('b', waitingPost({ code: '#H-1002', messageId: 'm-b' }));

  it('pela mensagem citada (Responder), pelo código, ou pela única em teste no grupo', () => {
    expect(postForMessage(reply('r', 'ok', 1, { replyTo: 'm-b' }), [a, b])?.id).toBe('b');
    expect(postForMessage(reply('r', 'aprovado h-1001', 1), [a, b])?.id).toBe('a');
    expect(postForMessage(reply('r', 'aprovado #H-1002', 1), [a, b])?.id).toBe('b');
    expect(postForMessage(reply('r', 'aprovado', 1), [a])?.id).toBe('a');
  });

  it('não adivinha: sem citação nem código, com duas em teste, nenhuma; com dois códigos, nenhuma; outro grupo, nenhuma', () => {
    expect(postForMessage(reply('r', 'aprovado', 1), [a, b])).toBeUndefined();
    expect(postForMessage(reply('r', 'aprovado #H-1001 e #H-1002', 1), [a, b])).toBeUndefined();
    expect(postForMessage(reply('r', 'aprovado', 1, { chatId: '19:outro' }), [a])).toBeUndefined();
  });

  it('o código vem do card, ou de um pedaço fixo do id da tarefa', () => {
    expect(homologCode({ id: 'x', cardId: 4467 })).toBe('#H-4467');
    expect(homologCode({ id: 'local-1' })).toMatch(/^#H-\d{4}$/);
    expect(homologCode({ id: 'local-1' })).toBe(homologCode({ id: 'local-1' }));
  });
});

describe('vale o que foi dito por último', () => {
  it('ponderação não decide; "falhou" reprova; um "aprovado" depois aprova de novo', () => {
    let post = waitingPost();
    post = withNote(post, noteOfMessage(reply('1', 'O botão está escondido #H-4467', 1), post.code));
    expect(post.status).toBe('waiting');
    expect(post.notes[0]!.text).toBe('O botão está escondido');
    post = withNote(post, noteOfMessage(reply('2', 'O caso 2 falhou', 2), post.code));
    expect(post).toMatchObject({ status: 'rejected', decidedBy: 'Paula Reis' });
    post = withNote(post, noteOfMessage(reply('3', 'Corrigido, aprovado!', 3, { from: 'Marina Duarte' }), post.code));
    expect(post).toMatchObject({ status: 'approved', decidedBy: 'Marina Duarte', decidedAt: at(3) });
    // A mesma mensagem lida de novo não vira duas notas.
    post = withNote(post, noteOfMessage(reply('3', 'Corrigido, aprovado!', 3, { from: 'Marina Duarte' }), post.code));
    expect(post.notes).toHaveLength(3);
  });

  it('um 👍 aprova com o nome de quem reagiu, e tirar a reação tira a aprovação', () => {
    const words = { liked: t.homologGroup.liked, someone: t.homologGroup.someone };
    let post = withReactions(waitingPost(), [{ type: 'like', userId: 'u1', name: 'Carlos Lima', at: at(5) }, { type: 'heart', userId: 'u2', at: at(6) }], words);
    expect(post).toMatchObject({ status: 'approved', decidedBy: 'Carlos Lima' });
    expect(post.notes).toHaveLength(1);
    post = withReactions(post, [], words);
    expect(post.status).toBe('waiting');
    expect(post.decidedBy).toBeUndefined();
  });
});

describe('a planilha devolvida', () => {
  const rows = [
    ['Roteiro de teste'],
    [],
    ['Nº', 'Tipo', 'O que testar', 'Dados', 'Passo a passo', 'O que deve acontecer', 'Resultado', 'Observações'],
    ['1', 'Caminho feliz', 'Baixar o PDF', '', '', '', 'Passou', ''],
    ['2', 'Erro', 'Sem pagamentos', '', '', '', 'Falhou', 'Aparece uma tela em branco'],
    ['3', 'Borda', 'Mês com 31 dias', '', '', '', 'Não deu para testar', ''],
    ['4', 'Borda', 'Celular', '', '', '', '', ''],
  ];
  const words = { failedCase: t.homologGroup.failedCase, allPassed: t.homologGroup.allPassed, someone: t.homologGroup.someone };

  it('acha a coluna Resultado pelo título e conta; o caso que falhou reprova com a observação', () => {
    const results = sheetResults(rows);
    expect(results.map((row) => row.result)).toEqual(['Passou', 'Falhou', 'Não deu para testar', '']);
    const post = withSheet(waitingPost(), results, { readAt: at(10), modifiedAt: at(9), modifiedBy: 'Paula Reis' }, words);
    expect(post.sheet).toMatchObject({ total: 4, passed: 1, failed: 1, blocked: 1 });
    expect(post).toMatchObject({ status: 'rejected', decidedBy: 'Paula Reis' });
    expect(post.notes[0]!.text).toContain('Aparece uma tela em branco');
  });

  it('todos passando aprova; corrigir a linha que falhou tira a reprovação', () => {
    const fixed = rows.map((row, index) => (index >= 3 ? row.map((cell, column) => (column === 6 ? 'Passou' : cell)) : row));
    let post = withSheet(waitingPost(), sheetResults(rows), { readAt: at(10), modifiedAt: at(9), modifiedBy: 'Paula' }, words);
    post = withSheet(post, sheetResults(fixed), { readAt: at(20), modifiedAt: at(19), modifiedBy: 'Paula' }, words);
    expect(post.notes.map((note) => note.id)).toEqual(['sheet:all']);
    expect(post.status).toBe('approved');
  });

  it('lê o .xlsx que o app escreve e o que o Excel devolve comprimido, com textos compartilhados', () => {
    const written = writeXlsx([{ name: 'Roteiro', rows: [{ cells: ['Nº', 'Resultado'] }, { cells: [1, 'Passou'] }, { cells: [2, 'Falhou'] }] }]);
    const read = readFirstSheet(written);
    expect(read.filter((row) => row.length > 0).map((row) => row.slice(0, 2))).toEqual([['Nº', 'Resultado'], ['1', 'Passou'], ['2', 'Falhou']]);

    const sheet = '<worksheet><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c></row><row r="3"><c r="A3"><v>7</v></c><c r="C3" t="inlineStr"><is><t>Não deu &amp; pronto</t></is></c></row></sheetData></worksheet>';
    const strings = '<sst><si><t>Nº</t></si><si><r><t>Resul</t></r><r><t>tado</t></r></si></sst>';
    const zipped = deflatedZip({ 'xl/worksheets/sheet1.xml': sheet, 'xl/sharedStrings.xml': strings });
    expect(readFirstSheet(zipped)).toEqual([[], ['Nº', '', 'Resultado'], ['7', '', 'Não deu & pronto']]);
  });
});

describe('o post no grupo', () => {
  it('diz quem pediu, quando e onde, o que muda, a planilha e como responder, sem deixar HTML passar', () => {
    const sample = buildSampleSnapshot(NOW);
    const task: Task = {
      ...sample.tasks[0]!,
      title: 'Extrato <b>em</b> PDF',
      cardId: 4467,
      requestedBy: 'Marina Duarte',
      summary: 'Baixar o extrato em PDF.',
      origin: { request: { id: 'r', text: 'Preciso baixar o extrato & enviar', from: 'Marina Duarte', source: 'teams', receivedAt: at(-60), chat: { name: 'Marina Duarte' } }, draftBy: 'ai', automatic: false, createdAt: at(-60) },
    };
    const html = postHtml({ task, code: '#H-4467', systemName: 'Portal', requestedAt: 'ontem 10:00', attachmentId: 'abc' }, t.homologGroup.post);
    expect(html).toContain('Extrato &lt;b&gt;em&lt;/b&gt; PDF');
    expect(html).toContain('Pedido por Marina Duarte');
    expect(html).toContain('em ontem 10:00');
    expect(html).toContain('Preciso baixar o extrato &amp; enviar');
    expect(html).toContain('<attachment id="abc"></attachment>');
    expect(html).toContain('#H-4467');
  });

  it('a resposta citada (Responder) traz o id da mensagem citada', () => {
    const message = messageOf(
      { id: '2', createdDateTime: at(1), messageType: 'message', from: { user: { id: 'u', displayName: 'Paula' } }, body: { contentType: 'html', content: '<p>aprovado</p>' }, attachments: [{ id: 'm-post', contentType: 'messageReference' }] },
      { id: CHAT, topic: 'Homologação', chatType: 'group' },
      'eu',
      at(0),
    );
    expect(message).toMatchObject({ replyTo: 'm-post', text: 'aprovado' });
  });
});

/* ------------------------------------------------------------ de ponta a ponta */

function setup(options: { fail?: ConnectError['kind'] } = {}) {
  const posted: Array<{ chatId: string; html: string; messageId: string }> = [];
  const fakes = createFakeServices({ delayMs: 0, projects: () => [], postedToTeams: posted, ...(options.fail ? { fail: { teams: options.fail } } : {}) });
  const comments: string[] = [];
  const services: Services = {
    ...fakes,
    azure: { ...fakes.azure!, saveComment: async (_org, _project, _card, html) => (comments.push(html), 1) },
  };
  const sample = buildSampleSnapshot(NOW);
  let snapshot: Snapshot = connected.patchConnection(sample, 'teams', { status: 'connected', detail: '', account: 'voce@empresa.com.br' });
  // Liberado pela pessoa (0.44.0): o post sai sozinho e os retornos vão para o card.
  snapshot = setVariables(snapshot, { TEAMS_HOMOLOGACAO_GRUPO: CHAT, TEAMS_HOMOLOGACAO_NOME: 'Homologação', TEAMS_HOMOLOGACAO: 'fazer' }, 'you');
  snapshot = { ...snapshot, settings: { ...snapshot.settings, alone: ['cards'] } };
  const consents: Array<{ taskId: string; by: string; evidence: string }> = [];
  let id = 0;
  const actions = homologGroupActions({
    read: () => snapshot,
    write: (next) => (snapshot = next),
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-${++id}` }),
    services,
    recordConsent: async (input) => {
      consents.push(input);
      snapshot = connected.changeTask(snapshot, input.taskId, (task) => ({ ...task, consent: { kind: 'client', by: input.by, evidence: input.evidence, at: NOW.toISOString() }, clientValidation: 'approved' }));
    },
  });
  const task = (taskId: string): Task => snapshot.tasks.find((each) => each.id === taskId)!;
  return { actions, posted, comments, consents, task, read: () => snapshot, write: (next: Snapshot) => (snapshot = next), services };
}

/** Uma tarefa do exemplo no ar em homologação, sem de acordo. */
const IN_HML = 't-4467';

describe('de ponta a ponta, com o Teams de mentira', () => {
  it('posta no grupo, e a resposta "aprovado" registra o de acordo do cliente: a tarefa pode entrar na Subida', async () => {
    const app = setup();
    expect(app.task(IN_HML).promotions.hml.status).toBe('live');
    await app.actions.postToHomologGroup(IN_HML);
    expect(app.posted).toHaveLength(1);
    expect(app.posted[0]!.chatId).toBe(CHAT);
    const post = app.task(IN_HML).homologPost!;
    expect(post).toMatchObject({ status: 'waiting', code: '#H-4467', messageId: app.posted[0]!.messageId });
    expect(app.task(IN_HML).clientValidation).toBe('waiting');
    expect(releaseCandidates(app.read()).find((each) => each.task.id === IN_HML)?.blocked).toBe('needs-consent');

    await app.actions.received([reply('r1', 'O botão está meio escondido', 1, { replyTo: post.messageId! })]);
    expect(app.task(IN_HML).homologPost!.status).toBe('waiting');
    await app.actions.received([reply('r2', 'Testado e aprovado!', 2, { replyTo: post.messageId! })]);
    expect(app.consents).toEqual([{ taskId: IN_HML, kind: 'client', by: 'Paula Reis', evidence: expect.stringContaining('Testado e aprovado!') }]);
    expect(releaseCandidates(app.read()).find((each) => each.task.id === IN_HML)?.blocked).toBeUndefined();
    // A ponderação foi para o card, uma vez só.
    expect(app.comments.filter((html) => html.includes('meio escondido'))).toHaveLength(1);
  });

  it('"falhou" depois do aprovado tira o de acordo que veio do grupo, volta a tarefa para Fazendo e comenta no card', async () => {
    const app = setup();
    await app.actions.postToHomologGroup(IN_HML);
    const messageId = app.task(IN_HML).homologPost!.messageId!;
    await app.actions.received([reply('r1', 'aprovado', 1, { replyTo: messageId })]);
    expect(app.task(IN_HML).consent).toBeDefined();
    await app.actions.received([reply('r2', 'Falhou: no celular o PDF não abre', 2, { replyTo: messageId, from: 'Carlos Lima' })]);
    const task = app.task(IN_HML);
    expect(task.consent).toBeUndefined();
    expect(task.clientValidation).toBe('rejected');
    expect(task.stage).toBe('doing');
    expect(task.homologPost).toMatchObject({ status: 'rejected', decidedBy: 'Carlos Lima' });
    expect(app.comments.some((html) => html.includes('no celular o PDF não abre') && html.includes('Carlos Lima'))).toBe(true);
    expect(releaseCandidates(app.read()).find((each) => each.task.id === IN_HML)?.blocked).toBe('needs-consent');
  });

  it('com "fazer", posta sozinho o que está em homologação sem de acordo; com "propor", espera o clique', async () => {
    const app = setup();
    app.write(setVariables(app.read(), { TEAMS_HOMOLOGACAO: 'propor' }, 'you'));
    await app.actions.tick();
    expect(app.posted).toHaveLength(0);
    app.write(setVariables(app.read(), { TEAMS_HOMOLOGACAO: 'fazer' }, 'you'));
    await app.actions.tick();
    expect(app.posted.length).toBeGreaterThan(0);
    // Quem já tem de acordo não vai para o grupo.
    expect(app.read().tasks.filter((task) => task.homologPost).every((task) => !task.consent || task.homologPost)).toBe(true);
    const before = app.posted.length;
    await app.actions.tick();
    expect(app.posted).toHaveLength(before);
  });

  it('sem a permissão de postar, o post fica "não foi postado" com o motivo, e a conexão diz o que pedir à TI', async () => {
    const app = setup({ fail: 'teams-no-send' });
    await expect(app.actions.postToHomologGroup(IN_HML)).rejects.toThrow();
    expect(app.task(IN_HML).homologPost).toMatchObject({ status: 'failed', problem: t.connections.problem['teams-no-send'][0] });
    expect(app.read().connections.find((each) => each.id === 'teams')?.problem?.kind).toBe('teams-no-send');
  });

  it('as respostas no grupo de homologação não viram pedidos na leitura do Teams', async () => {
    const app = setup();
    await app.actions.postToHomologGroup(IN_HML);
    const messageId = app.task(IN_HML).homologPost!.messageId!;
    const messages: TeamsMessage[] = [reply('g1', 'Pode subir, aprovado', 1, { replyTo: messageId }), { id: 'p1', chatId: '19:paula', chatName: 'Paula', from: 'Paula', text: 'Precisamos de um relatório novo, consegue?', at: at(1) }];
    const fakes = createFakeServices({ delayMs: 0, projects: () => [], teamsMessages: () => messages });
    app.write({ ...app.read(), inbox: [], connections: app.read().connections.map((each) => (each.id === 'teams' ? { ...each, messagesReadAt: at(-5) } : each)) });
    const teams = teamsActions({
      read: app.read,
      write: app.write,
      context: () => ({ now: at(2), newId: (prefix) => `${prefix}-x` }),
      services: { ...app.services, teams: fakes.teams },
      received: () => undefined,
      createCard: async () => undefined,
      homolog: app.actions,
    });
    await teams.refreshTeams();
    expect(app.read().inbox.map((item) => item.text)).toEqual([expect.stringContaining('relatório novo')]);
    expect(app.task(IN_HML).homologPost!.status).toBe('approved');
  });

  it('o post fica guardado e volta igual; um "postando" interrompido volta como não postado', async () => {
    const app = setup();
    await app.actions.postToHomologGroup(IN_HML);
    await app.actions.received([reply('r1', 'Falhou o caso 2', 1, { replyTo: app.task(IN_HML).homologPost!.messageId! })]);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(app.read())))));
    expect(back.tasks.find((each) => each.id === IN_HML)!.homologPost).toEqual(app.task(IN_HML).homologPost);
    const posting = { ...app.read(), tasks: app.read().tasks.map((each) => (each.id === IN_HML ? { ...each, homologPost: { ...each.homologPost!, status: 'posting' as const } } : each)) };
    const again = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(posting)))));
    expect(again.tasks.find((each) => each.id === IN_HML)!.homologPost!.status).toBe('failed');
  });
});

describe('os ajustes', () => {
  it('sem grupo, nada é postado; com grupo, pede aprovação por padrão e só posta sozinho com "fazer"', () => {
    const sample = buildSampleSnapshot(NOW);
    expect(homologGroupOf(sample.variables)).toBeNull();
    expect(homologGroupOf(setVariables(sample, { TEAMS_HOMOLOGACAO_GRUPO: CHAT }, 'you').variables)).toEqual({ chatId: CHAT, chatName: 'Grupo de homologação', mode: 'propor' });
    expect(homologGroupOf(setVariables(sample, { TEAMS_HOMOLOGACAO_GRUPO: CHAT, TEAMS_HOMOLOGACAO: 'fazer' }, 'you').variables)?.mode).toBe('fazer');
  });

  it('decided sem notas volta a esperar', () => {
    expect(decided({ ...waitingPost(), status: 'approved', decidedBy: 'X', decidedAt: at(1) })).toEqual(waitingPost());
  });
});

/** Um ZIP com os arquivos comprimidos (deflate), como o Excel salva. */
function deflatedZip(files: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(text), 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(text), 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}
