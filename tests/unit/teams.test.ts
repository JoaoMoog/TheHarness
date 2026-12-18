import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { teamsActions } from '@shared/application/tasks/teams';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { Services, TeamsService } from '@shared/application/ports';
import { basicModel, batchMessages, isSmallTalk, looksLikeRequest, withoutChatter, withoutSmallTalk } from '@shared/domain/tasks/teams';
import { isRequest } from '@shared/application/tasks/teams';
import type { TeamsMessage } from '@shared/domain/tasks/teams';
import { readOrganizeAnswer } from '@shared/domain/tasks/organize';
import { cardFieldsOf, cardTypeFor } from '@shared/domain/tasks/cards';
import { forApproval } from '@shared/domain/control/room';
import * as connected from '@shared/domain/connections/connected-state';
import { setVariables } from '@shared/domain/connections/connected-state';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { sampleTeamsMessages } from '@shared/adapters/sample/teams';
import { createTeamsService, messageOf, textOfMessage } from '../../src/main/adapters/microsoft365/teams';

const NOW = new Date(2026, 11, 11, 10, 0);
const at = (minutesAgo: number): string => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();
const message = (id: string, from: string, text: string, minutesAgo: number, chatId = '19:a'): TeamsMessage => ({ id, chatId, chatName: from, from, text, at: at(minutesAgo) });

describe('as mensagens do Teams viram pedidos', () => {
  it('junta mensagens seguidas da mesma pessoa na mesma conversa, e separa as de outra pessoa ou de muito depois', () => {
    const batches = batchMessages([
      message('1', 'Paula', 'Precisamos de um relatório novo.', 30),
      message('2', 'Paula', 'Com filtro por mês.', 28),
      message('3', 'Carlos', 'O boleto quebrou', 27, '19:b'),
      message('4', 'Paula', 'Ah, e exportar para Excel.', 5),
      message('5', 'Paula', '   ', 4),
    ]);
    expect(batches.map((batch) => batch.messageIds)).toEqual([['1', '2'], ['3'], ['4']]);
    expect(batches[0]!.text).toBe('Precisamos de um relatório novo.\nCom filtro por mês.');
  });

  it('saudação, cortesia e "pode falar?" são só conversa; o pedido no meio delas fica', () => {
    for (const chatter of ['oi tudo bem?', 'Oi João, tudo bem?', 'Bom dia!!', 'boa tarde pessoal', 'Olá, como vai?', 'e aí, beleza?', 'tudo certo por aí?', 'bem e você?', 'opa', 'kkkk', '👍', 'valeu, abraço!', 'pode falar?', 'Tem um minutinho?', 'consegue falar agora?', 'pode me ajudar com uma coisa?', 'tá aí?', 'ok, combinado', 'Feliz natal!']) {
      expect(isSmallTalk(chatter), chatter).toBe(true);
    }
    for (const short of ['e aí?', 'viu?', 'acabou?', 'Oi! Viu aquilo?']) expect(isSmallTalk(short), short).toBe(true);
    for (const asked of ['A 2ª via está com erro desde ontem', 'Consegue ver isso hoje?', 'me ajuda com o deploy da homologação', 'não funciona', 'pode ver?', 'o relatório de vendas saiu zerado']) {
      expect(isSmallTalk(asked), asked).toBe(false);
    }
    expect(withoutSmallTalk('Oi, tudo bem? A 2ª via está com a data errada.')).toBe('A 2ª via está com a data errada.');
    expect(withoutSmallTalk('Bom dia!\nPrecisamos de um relatório novo\nObrigado')).toBe('Precisamos de um relatório novo');
  });

  it('sem a IA, só deixa passar o que tem cara de pedido', () => {
    expect(looksLikeRequest('oi tudo bem?')).toBe(false);
    expect(looksLikeRequest('Oi, pode falar?')).toBe(false);
    expect(looksLikeRequest('como foi o fim de semana?')).toBe(false);
    expect(looksLikeRequest('Oi! Pode corrigir o campo de CPF?')).toBe(true);
    expect(looksLikeRequest('valeu!')).toBe(false);
    expect(looksLikeRequest('Bom dia')).toBe(false);
    expect(looksLikeRequest('ok')).toBe(false);
    expect(looksLikeRequest('A 2ª via está com erro desde ontem')).toBe(true);
    expect(looksLikeRequest('Consegue ver isso hoje?')).toBe(true);
    expect(looksLikeRequest('Você pode incluir o campo de CPF no relatório')).toBe(true);
  });

  it('sem a lista de modelos, "auto" no Copilot (a AWS conectada não muda nada), ou o MODELO_BASICO dado', () => {
    const sample = buildSampleSnapshot(NOW);
    const base = { ...sample, settings: { ...sample.settings, modelCatalogs: undefined, agentModels: undefined } };
    const withAws = connected.patchConnection(base, 'bedrock', { status: 'connected', detail: '' });
    expect(basicModel(withAws)).toBe('auto');
    expect(basicModel(setVariables(withAws, { MODELO_BASICO: 'gpt-5.4-mini' }, 'you'))).toBe('gpt-5.4-mini');
  });

  it('com a lista de modelos, usa o do organizador: o mais barato da lista, ou o que a pessoa escolheu', () => {
    const sample = buildSampleSnapshot(NOW);
    expect(basicModel(sample)).toBe('claude-haiku-5.5#effort=low');
    const chosen = { ...sample, settings: { ...sample.settings, agentModels: { copilot: { organizer: { model: 'claude-haiku-5.5' } } } } };
    expect(basicModel(chosen)).toBe('claude-haiku-5.5');
    expect(basicModel(setVariables(chosen, { MODELO_BASICO: 'auto' }, 'you'))).toBe('auto');
  });
});

describe('o tipo do card e o tamanho', () => {
  const snapshot = buildSampleSnapshot(NOW);
  const item = snapshot.inbox[0]!;
  const types = ['Epic', 'Feature', 'User Story', 'Bug', 'Quick Win'];

  it('aceita só um tipo que o processo do projeto tem, sem importar maiúsculas', () => {
    const said = (cardType: unknown, effort: unknown) =>
      readOrganizeAnswer({ kind: 'new', title: 'Algo', summary: 'Algo', acceptance: [], cardType, effort }, snapshot, item, NOW, types);
    expect(said('bug', 'quick')).toMatchObject({ kind: 'new', draft: { cardType: 'Bug', effort: 'quick' } });
    expect(said('História', 'talvez')).toMatchObject({ kind: 'new', draft: { title: 'Algo' } });
    const invented = said('História', 'talvez');
    expect(invented && invented.kind === 'new' ? invented.draft.cardType : 'x').toBeUndefined();
    expect(invented && invented.kind === 'new' ? invented.draft.effort : 'x').toBeUndefined();
  });

  it('cria o card com o tipo escolhido, e um Bug leva a descrição nos passos para reproduzir e sem critérios de aceite', () => {
    const bug = { name: 'Bug', fields: ['System.Title', 'Microsoft.VSTS.TCM.ReproSteps', 'Microsoft.VSTS.Common.Priority'] };
    const story = { name: 'User Story', fields: ['Microsoft.VSTS.Common.AcceptanceCriteria', 'Microsoft.VSTS.Common.Priority'] };
    const target = { type: 'User Story', areaPath: 'Projeto\\Time' };
    expect(cardTypeFor({ cardType: 'bug' }, target, [story, bug]).name).toBe('Bug');
    expect(cardTypeFor({ cardType: 'Initiative' }, target, [story, bug]).name).toBe('User Story');
    expect(cardTypeFor({}, target, []).name).toBe('User Story');
    const fields = cardFieldsOf({ title: 'Boleto', summary: 'Vence errado', acceptance: ['Vence certo'], priority: 1 }, target, undefined, bug.fields).map((change) => change.path);
    expect(fields).toContain('/fields/Microsoft.VSTS.TCM.ReproSteps');
    expect(fields).not.toContain('/fields/Microsoft.VSTS.Common.AcceptanceCriteria');
    expect(fields).toContain('/fields/System.AreaPath');
  });
});

/** O app de exemplo, com o Teams conectado e as conversas de mentira. */
function host(options: { messages?: TeamsMessage[]; services?: Partial<Services>; snapshot?: (snapshot: Snapshot) => Snapshot } = {}) {
  const messages = options.messages ?? sampleTeamsMessages(NOW);
  const fakes = createFakeServices({ delayMs: 0, projects: () => [], teamsMessages: () => messages });
  const services: Services = { ...fakes, ...options.services };
  const start = buildSampleSnapshot(NOW);
  let snapshot = connected.patchConnection({ ...start, inbox: [] }, 'teams', { status: 'connected', detail: '', account: 'voce@empresa.com.br' });
  snapshot = options.snapshot?.(snapshot) ?? snapshot;
  const received: string[] = [];
  const cards: string[] = [];
  const models: string[] = [];
  const ai = services.ai!;
  services.ai = {
    ...ai,
    organize: async (input, signal) => {
      models.push(input.model);
      return ai.organize(input, signal);
    },
  };
  let id = 0;
  const actions = teamsActions({
    read: () => snapshot,
    write: (next) => (snapshot = next),
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-${++id}` }),
    services,
    received: (inboxId) => received.push(inboxId),
    createCard: async (taskId) => void cards.push(taskId),
  });
  return { actions, get: () => snapshot, set: (next: Snapshot) => (snapshot = next), received, cards, models };
}

describe('o agente do Teams', () => {
  it('lê o que chegou, descarta conversa e põe os pedidos em Minhas tarefas com o tipo e o tamanho', async () => {
    const app = host();
    await app.actions.refreshTeams();
    const inbox = app.get().inbox;
    expect(inbox).toHaveLength(2);
    const carlos = inbox.find((item) => item.from === 'Carlos Lima')!;
    const paula = inbox.find((item) => item.from === 'Paula Reis')!;
    expect(carlos).toMatchObject({ source: 'teams', messageIds: ['tm-1'], chat: { name: 'Carlos Lima' }, suggestion: { cardType: 'Bug', effort: 'quick' } });
    expect(paula).toMatchObject({ messageIds: ['tm-3', 'tm-4'], suggestion: { cardType: 'Feature', effort: 'long' } });
    expect(paula.text).toContain('exportação para Excel');
    // O "valeu, pessoal!" não fica guardado em lugar nenhum.
    expect(JSON.stringify(app.get().inbox)).not.toContain('valeu');
    // O Automático é avisado de cada pedido; o modelo é o básico (o mais barato da lista do Copilot).
    expect([...app.received].sort()).toEqual([carlos.id, paula.id].sort());
    expect(app.models.every((model) => model === 'claude-haiku-5.5#effort=low')).toBe(true);
    const teams = app.get().connections.find((connection) => connection.id === 'teams')!;
    expect(teams.messagesReadAt).toBe(at(2));
    expect(teams.detail).toBe('Última leitura: 3 mensagens novas, 2 viraram pedidos.');

    // A próxima leitura não traz de novo o que já entrou.
    await app.actions.refreshTeams();
    expect(app.get().inbox).toHaveLength(2);

    // O que a IA disse e de onde veio continua lá quando o app abre de novo; a leitura também.
    const reopened = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(app.get())))), [], new Set(['teams']));
    expect(reopened.inbox.find((item) => item.id === carlos.id)).toMatchObject({ chat: carlos.chat, suggestion: { cardType: 'Bug', effort: 'quick' } });
    expect(reopened.connections.find((connection) => connection.id === 'teams')).toMatchObject({ status: 'connected', messagesReadAt: at(2) });
  });

  it('sem a IA, as regras deixam passar só o que parece pedido', async () => {
    const app = host({ snapshot: (snapshot) => ({ ...snapshot, features: { ...snapshot.features, organize: false } }) });
    await app.actions.refreshTeams();
    expect(app.get().inbox.map((item) => item.from).sort()).toEqual(['Carlos Lima', 'Paula Reis']);
    expect(app.models).toEqual([]);
  });

  it('"oi, tudo bem?" não vira pedido nem rascunho em Para aprovar, e o pedido que vem depois, em outra mensagem, entra', async () => {
    const messages = [
      message('m1', 'Carlos Lima', 'Oi, tudo bem?', 20, '19:carlos'),
      message('m2', 'Ana Souza', 'Bom dia! Tem um minuto?', 18, '19:ana'),
      message('m3', 'Carlos Lima', 'A 2ª via do boleto está saindo com a data errada, consegue corrigir?', 10, '19:carlos'),
    ];
    const app = host({ messages });
    await app.actions.refreshTeams();
    const inbox = app.get().inbox;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ from: 'Carlos Lima', messageIds: ['m3'] });
    expect(JSON.stringify(inbox)).not.toContain('tudo bem');
    // Só conversa nem chega à IA.
    expect(app.models).toHaveLength(1);
    const approvals = forApproval(app.get(), NOW, null);
    expect(approvals.filter((item) => item.kind === 'request').map((item) => ('inboxId' in item ? item.inboxId : ''))).toEqual([inbox[0]!.id]);
  });

  it('a IA em dúvida e o organizador sem responder: decidem as regras, e conversa não passa', () => {
    const doubtful = { model: 'm', isRequest: { value: true, certainty: 0.5 } };
    expect(isRequest({ text: 'como foi o fim de semana?' }, doubtful, null)).toBe(false);
    expect(isRequest({ text: 'pode corrigir o boleto?' }, doubtful, null)).toBe(true);
    expect(isRequest({ text: 'como foi o fim de semana?' }, { model: 'm', isRequest: { value: true, certainty: 0.95 } }, null)).toBe(true);
    // A pergunta rápida acha que não (com dúvida) e o organizador acha que sim: sem palavra de pedido, fica de fora.
    const organized = { kind: 'new' } as Parameters<typeof isRequest>[2];
    const doubtfulNo = { model: 'm', isRequest: { value: false, certainty: 0.6 } };
    expect(isRequest({ text: 'como foi o fim de semana?' }, doubtfulNo, organized)).toBe(false);
    expect(isRequest({ text: 'pode corrigir o boleto?' }, doubtfulNo, organized)).toBe(true);
  });

  it('o que já tinha entrado e é só conversa sai de Minhas tarefas', async () => {
    const app = host({ messages: [] });
    const chatter = { id: 'in-old', text: 'oi tudo bem?', from: 'Carlos Lima', source: 'teams' as const, receivedAt: at(60), messageIds: ['x'] };
    const real = { ...chatter, id: 'in-real', text: 'Oi! O boleto está com erro' };
    app.set({ ...app.get(), inbox: [chatter, real] });
    expect(withoutChatter(app.get()).inbox.map((item) => item.id)).toEqual(['in-real']);
    await app.actions.refreshTeams();
    expect(app.get().inbox.map((item) => item.id)).toEqual(['in-real']);
  });

  it('não lê nada enquanto o Teams não está conectado, e mostra na conexão um login que venceu', async () => {
    const off = host({ snapshot: (snapshot) => connected.patchConnection(snapshot, 'teams', { status: 'disconnected', detail: '' }) });
    await off.actions.refreshTeams();
    expect(off.get().inbox).toEqual([]);

    const refusing: TeamsService = {
      signIn: async () => ({ account: '', method: 'm365' }),
      messagesSince: async () => {
        throw new ConnectError('m365-login-again', '401');
      },
      signOut: async () => undefined,
    };
    const app = host({ services: { teams: refusing } });
    await expect(app.actions.refreshTeams()).rejects.toThrow();
    expect(app.get().connections.find((connection) => connection.id === 'teams')).toMatchObject({ status: 'attention', problem: { kind: 'm365-login-again' } });
  });

  it('com TEAMS_CARD em "fazer", cria o card no board da tarefa que veio do Teams; em "propor", deixa em Para aprovar', async () => {
    const fromTeams = (snapshot: Snapshot): Snapshot => {
      const task: Task = {
        ...snapshot.tasks.find((each) => each.systemId && each.stage === 'todo')!,
        id: 't-teams',
        cardType: 'Bug',
        origin: {
          request: { id: 'in-x', text: 'O boleto quebrou', source: 'teams', receivedAt: at(3), chat: { name: 'Carlos Lima' } },
          draftBy: 'ai',
          automatic: true,
          createdAt: at(2),
        },
      };
      const { cardId: _none, card: _card, cardCreation: _creation, ...plain } = task;
      return { ...snapshot, tasks: [plain, ...snapshot.tasks] };
    };
    const proposing = host({ messages: [], snapshot: fromTeams });
    await proposing.actions.refreshTeams();
    expect(proposing.cards).toEqual([]);
    expect(forApproval(proposing.get(), NOW, null)).toContainEqual(expect.objectContaining({ kind: 'teams-card', task: expect.objectContaining({ id: 't-teams' }) }));

    const doing = host({ messages: [], snapshot: (snapshot) => setVariables(fromTeams(snapshot), { TEAMS_CARD: 'fazer' }, 'you') });
    await doing.actions.refreshTeams();
    await doing.actions.refreshTeams();
    // Uma vez só, mesmo lendo de novo.
    expect(doing.cards).toEqual(['t-teams']);
  });
});

/* -------------------------------------------------------------- o adaptador */

const jwt = (claims: Record<string, unknown>): string => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

describe('as conversas pelo Microsoft Graph', () => {
  it('tira o HTML do Teams e deixa as quebras de linha', () => {
    expect(textOfMessage({ contentType: 'html', content: '<p>Oi&nbsp;<at id="0">João</at>,</p><p>o boleto &amp; a 2ª via<br>quebraram</p><attachment id="1"></attachment>' })).toBe(
      'Oi João,\no boleto & a 2ª via\nquebraram',
    );
    expect(textOfMessage({ contentType: 'text', content: '  ok  ' })).toBe('ok');
  });

  it('deixa de fora o que a própria pessoa escreveu, o sistema, robôs e mensagens apagadas', () => {
    const chat = { id: '19:a', chatType: 'oneOnOne', webUrl: 'https://teams.microsoft.com/l/chat/19:a/0' };
    const since = at(60);
    const base = { id: 'm', createdDateTime: at(1), messageType: 'message', from: { user: { id: 'ana', displayName: 'Ana' } }, body: { contentType: 'text', content: 'Pode ver?' } };
    expect(messageOf(base, chat, 'me', since)).toMatchObject({ from: 'Ana', chatName: 'Ana', chatUrl: chat.webUrl, text: 'Pode ver?' });
    expect(messageOf({ ...base, from: { user: { id: 'me', displayName: 'Eu' } } }, chat, 'me', since)).toBeNull();
    expect(messageOf({ ...base, messageType: 'systemEventMessage' }, chat, 'me', since)).toBeNull();
    expect(messageOf({ ...base, from: { application: { id: 'bot' } } }, chat, 'me', since)).toBeNull();
    expect(messageOf({ ...base, deletedDateTime: at(0) }, chat, 'me', since)).toBeNull();
    expect(messageOf({ ...base, createdDateTime: at(61) }, chat, 'me', since)).toBeNull();
    expect(messageOf(base, { ...chat, webUrl: 'https://evil.example/chat' }, 'me', since)?.chatUrl).toBeUndefined();
  });

  it('pergunta só pelas conversas individuais que mudaram, sem grupo nem reunião, e lê as mensagens novas delas', async () => {
    const asked: string[] = [];
    const since = at(30);
    const answers: Record<string, unknown> = {
      '/me/chats': {
        value: [
          { id: '19:a', chatType: 'oneOnOne', topic: null, lastMessagePreview: { createdDateTime: at(2) } },
          { id: '19:meet', chatType: 'meeting', topic: 'Daily', lastMessagePreview: { createdDateTime: at(3) } },
          { id: '19:g', chatType: 'group', topic: 'Time de Boletos', lastMessagePreview: { createdDateTime: at(4) } },
          { id: '19:old', chatType: 'group', topic: 'Antigo', lastMessagePreview: { createdDateTime: at(90) } },
        ],
      },
      '/me/chats/19%3Aa/messages': {
        value: [
          { id: 'a2', createdDateTime: at(2), messageType: 'message', from: { user: { id: 'me', displayName: 'Eu' } }, body: { contentType: 'text', content: 'já vejo' } },
          { id: 'a1', createdDateTime: at(3), messageType: 'message', from: { user: { id: 'carlos', displayName: 'Carlos' } }, body: { contentType: 'html', content: '<p>O boleto quebrou</p>' } },
          { id: 'a0', createdDateTime: at(40), messageType: 'message', from: { user: { id: 'carlos', displayName: 'Carlos' } }, body: { contentType: 'text', content: 'antiga' } },
        ],
      },
      '/me/chats/19%3Ag/messages': {
        value: [{ id: 'g1', createdDateTime: at(4), messageType: 'message', from: { user: { id: 'ana', displayName: 'Ana' } }, body: { contentType: 'text', content: 'Precisamos de um ajuste' } }],
      },
    };
    const fetcher = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const address = new URL(String(url));
      if (address.pathname.endsWith('/token')) {
        expect(String(init?.body)).toContain('grant_type=refresh_token');
        return Response.json({ access_token: jwt({ oid: 'me', scp: 'Chat.Read User.Read' }), expires_in: 3600 });
      }
      asked.push(address.pathname.replace('/v1.0', '') + (address.search ? '?' : ''));
      const answer = answers[address.pathname.replace('/v1.0', '')];
      return answer ? Response.json(answer) : new Response('', { status: 404 });
    };
    const service = createTeamsService({
      fetch: fetcher as typeof fetch,
      clientId: () => '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
      tenant: () => undefined,
      openUrl: () => undefined,
      kept: { get: () => 'renovavel', set: async () => undefined },
    });
    // Só conversa individual: o grupo e a reunião nem são lidos.
    const found = await service.messagesSince({ since });
    expect(found.map((each) => [each.id, each.from, each.chatName, each.text])).toEqual([['a1', 'Carlos', 'Carlos', 'O boleto quebrou']]);
    expect(asked).toEqual(['/me/chats?', '/me/chats/19%3Aa/messages?']);

    // O grupo de homologação, pedido à parte, é lido (as respostas de teste), marcado como grupo.
    asked.length = 0;
    const withHomolog = await service.messagesSince({ since, alsoChats: ['19:g'] });
    expect(withHomolog.map((each) => [each.id, each.group ?? false])).toEqual([['g1', true], ['a1', false]]);
    expect(asked).toEqual(['/me/chats?', '/me/chats/19%3Aa/messages?', '/me/chats/19%3Ag/messages?']);
  });

  it('diz que falta a permissão Chat.Read quando o Graph recusa', async () => {
    const fetcher = async (url: string | URL | Request): Promise<Response> =>
      String(url).includes('/token') ? Response.json({ access_token: jwt({ oid: 'me' }), expires_in: 3600 }) : new Response('', { status: 403 });
    const service = createTeamsService({
      fetch: fetcher as typeof fetch,
      clientId: () => 'id',
      tenant: () => undefined,
      openUrl: () => undefined,
      kept: { get: () => 'renovavel', set: async () => undefined },
    });
    await expect(service.messagesSince({ since: at(5) })).rejects.toMatchObject({ kind: 'teams-no-chat' });
  });
});
