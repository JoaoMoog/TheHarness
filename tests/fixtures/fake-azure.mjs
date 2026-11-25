// A stand-in for Azure DevOps, for the tests: an organization with a few
// projects, teams and repositories, all made up. It answers the calls the app
// makes, the way Azure DevOps does, including its odd parts: a token it does
// not accept comes back as an HTML page with status 203, a list can come in
// pages, and a busy server asks the app to wait.
//
// Used two ways: imported by unit tests (`startFakeAzure`), and run on its own
// by the desktop tests (`node tests/fixtures/fake-azure.mjs`), where it prints
// the address it listens on as its first line.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const FAKE_ORG = 'empresa-exemplo';
export const FAKE_TENANT = '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
export const FAKE_PAT = 'fakepatfakepatfakepatfakepatfakepatfakepatfakepat1234';
export const FAKE_TOKEN_PREFIX = 'fake-az-token-';
export const FAKE_ACCOUNT = 'ana.souza@cliente.example';

const PROJECTS = [
  { id: 'p-1', name: 'Pagamentos', state: 'wellFormed' },
  { id: 'p-2', name: 'Aprovações', state: 'wellFormed' },
  { id: 'p-3', name: 'Legado', state: 'wellFormed' },
  { id: 'p-4', name: 'Sendo apagado', state: 'deleting' },
];

const TEAMS = [
  { name: 'Pagamentos Team', projectName: 'Pagamentos', projectId: 'p-1' },
  { name: 'Squad Boletos', projectName: 'Pagamentos', projectId: 'p-1' },
  { name: 'Aprovações Team', projectName: 'Aprovações', projectId: 'p-2' },
];

function repository(id, project, name, defaultBranch = 'refs/heads/main') {
  const url = (base) => `${base}/${FAKE_ORG}/${encodeURIComponent(project.name)}/_git/${encodeURIComponent(name)}`;
  return {
    id,
    name,
    url: url('https://dev.azure.com'),
    remoteUrl: `https://${FAKE_ORG}@dev.azure.com/${FAKE_ORG}/${encodeURIComponent(project.name)}/_git/${encodeURIComponent(name)}`,
    sshUrl: `git@ssh.dev.azure.com:v3/${FAKE_ORG}/${encodeURIComponent(project.name)}/${encodeURIComponent(name)}`,
    webUrl: url('https://dev.azure.com'),
    defaultBranch,
    isDisabled: false,
    project: { id: project.id, name: project.name },
  };
}

/** The cards assigned to the person signed in. 103 was deleted after the query found it. */
const CARDS = [
  {
    id: 101,
    rev: 3,
    fields: {
      'System.Id': 101,
      'System.TeamProject': 'Pagamentos',
      'System.AreaPath': 'Pagamentos\\Squad Boletos',
      'System.WorkItemType': 'User Story',
      'System.Title': 'Boleto com juros errados',
      'System.Description': '<div>O juro do boleto vencido está <b>errado</b>.</div>',
      'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>O juro bate com a planilha.</li></ul>',
      'System.State': 'Active',
      'Microsoft.VSTS.Common.Priority': 1,
      'Microsoft.VSTS.Scheduling.TargetDate': '2026-11-27T00:00:00Z',
      'System.ChangedDate': '2026-11-24T10:00:00Z',
    },
  },
  {
    id: 102,
    rev: 1,
    fields: {
      'System.Id': 102,
      'System.TeamProject': 'Pagamentos',
      'System.AreaPath': 'Pagamentos',
      'System.WorkItemType': 'Bug',
      'System.Title': 'Tela de extrato lenta',
      'System.State': 'New',
      'System.ChangedDate': '2026-11-23T15:30:00Z',
      'Microsoft.VSTS.Scheduling.CompletedWork': 1,
      'Microsoft.VSTS.Scheduling.RemainingWork': 4,
    },
  },
];

/** The types whose cards have hours: here a bug has them, a story does not. */
const WITH_HOURS = new Set(['Bug']);

/** What each state of a card type means, as each project's process says. */
const STATES = {
  'User Story': [
    { name: 'New', category: 'Proposed' },
    { name: 'Active', category: 'InProgress' },
    { name: 'Resolved', category: 'Resolved' },
    { name: 'Closed', category: 'Completed' },
    { name: 'Removed', category: 'Removed' },
  ],
  Bug: [
    { name: 'New', category: 'Proposed' },
    { name: 'Active', category: 'InProgress' },
    { name: 'Closed', category: 'Completed' },
  ],
};

const REPOSITORIES = [
  repository('r-1', PROJECTS[0], 'pagamentos-api'),
  repository('r-2', PROJECTS[0], 'pagamentos-web', 'refs/heads/develop'),
  repository('r-3', PROJECTS[1], 'aprovacoes'),
  { ...repository('r-4', PROJECTS[2], 'legado-desligado'), isDisabled: true },
];

/**
 * Starts the server. `busyOnce` makes the first request to a path answer 429
 * with Retry-After; `page` is how many projects go in one page.
 */
export function startFakeAzure({ port = 0, page = 2, busyOnce = [], acceptedTokens } = {}) {
  const calls = [];
  const busy = new Set(busyOnce);
  /** Cards created through this stand-in, numbered from 201. */
  const created = [];
  /** This server's own copy of the cards: what the app changes stays here. */
  const cards = structuredClone(CARDS);
  /** Comments on cards, by card number. */
  const comments = new Map();
  let commentNumber = 500;
  const cardById = (id) => [...cards, ...created].find((candidate) => candidate.id === Number(id));
  /** Someone else changes a card in Azure: its revision goes up. */
  const touch = (id) => {
    const card = cardById(id);
    if (card) card.rev += 1;
  };

  const isAccepted = (authorization) => {
    if (!authorization) return 'none';
    if (authorization.startsWith('Basic ')) {
      const decoded = Buffer.from(authorization.slice(6), 'base64').toString('utf8');
      return decoded === `:${FAKE_PAT}` ? 'ok' : 'bad-pat';
    }
    if (authorization.startsWith('Bearer ')) {
      const token = authorization.slice(7);
      if (acceptedTokens) return acceptedTokens.includes(token) ? 'ok' : 'bad-token';
      return token.startsWith(FAKE_TOKEN_PREFIX) ? 'ok' : 'bad-token';
    }
    return 'bad-token';
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    let body = '';
    for await (const chunk of request) body += chunk;
    calls.push({
      method: request.method,
      path: decodeURIComponent(url.pathname),
      query: url.search,
      auth: request.headers.authorization ? request.headers.authorization.split(' ')[0] : null,
      ...(body ? { body } : {}),
    });
    const json = (status, body, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
      response.end(JSON.stringify(body));
    };

    if (parts[0] !== FAKE_ORG) {
      json(404, { message: `TF400813: The organization '${parts[0]}' could not be found.` });
      return;
    }
    const key = parts.slice(1).join('/');
    if (busy.has(key)) {
      busy.delete(key);
      json(429, { message: 'Too many requests' }, { 'Retry-After': '1' });
      return;
    }

    const accepted = isAccepted(request.headers.authorization);
    if (accepted === 'none') {
      // Who the organization belongs to is said even to a stranger: that is how the app finds the directory.
      json(401, { message: 'TF400813: The user is not authorized to access this resource.' }, {
        'X-VSS-ResourceTenant': FAKE_TENANT,
        'WWW-Authenticate': `Bearer authorization_uri=https://login.microsoftonline.com/${FAKE_TENANT}, Basic realm="https://dev.azure.com/"`,
      });
      return;
    }
    if (accepted === 'bad-pat') {
      response.writeHead(203, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<html><body>Azure DevOps Services | Sign In</body></html>');
      return;
    }
    if (accepted === 'bad-token') {
      json(401, { message: 'TF400813: The user is not authorized to access this resource.' });
      return;
    }

    if (key === '_apis/connectionData') {
      json(200, {
        authenticatedUser: {
          id: 'u-1',
          providerDisplayName: 'Ana Souza',
          isActive: true,
          properties: { Account: { $type: 'System.String', $value: FAKE_ACCOUNT } },
        },
        instanceId: 'i-1',
      });
      return;
    }
    if (key === '_apis/projects') {
      const start = Number(url.searchParams.get('continuationToken') ?? 0);
      const slice = PROJECTS.slice(start, start + page);
      const next = start + page < PROJECTS.length ? String(start + page) : null;
      json(200, { count: slice.length, value: slice }, next ? { 'x-ms-continuationtoken': next } : {});
      return;
    }
    if (key === '_apis/teams') {
      json(200, { count: TEAMS.length, value: url.searchParams.get('$mine') === 'true' ? TEAMS : [] });
      return;
    }
    if (key === '_apis/git/repositories') {
      json(200, { count: REPOSITORIES.length, value: REPOSITORIES });
      return;
    }
    // The person's cards in a project: only ids, as Azure DevOps answers a query.
    if (request.method === 'POST' && parts.length === 5 && parts.slice(2).join('/') === '_apis/wit/wiql') {
      const project = parts[1];
      const query = JSON.parse(body || '{}').query ?? '';
      // Cards the person created with a title: to find one whose creation was cut short.
      if (query.includes('[System.CreatedBy] = @Me')) {
        const title = /\[System\.Title\] = '((?:[^']|'')*)'/.exec(query)?.[1]?.replace(/''/g, "'");
        const ids = created.filter((card) => card.fields['System.TeamProject'] === project && card.fields['System.Title'] === title).map((card) => card.id);
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      const ids = project === 'Pagamentos' ? [101, 102, 103] : [];
      json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id, url: `${url.origin}/_apis/wit/workItems/${id}` })) });
      return;
    }
    if (key === '_apis/wit/workitems' && request.method === 'GET') {
      const ids = (url.searchParams.get('ids') ?? '').split(',').map(Number);
      // errorPolicy=omit: a card that is gone comes back as null.
      json(200, { count: ids.length, value: ids.map((id) => cards.find((card) => card.id === id) ?? null) });
      return;
    }
    // One card, by its number.
    if (request.method === 'GET' && parts.length === 5 && parts.slice(1, 4).join('/') === '_apis/wit/workitems') {
      const card = cardById(parts[4]);
      if (card) json(200, card);
      else json(404, { message: `TF401232: Work item ${parts[4]} does not exist.` });
      return;
    }
    // A change to a card, only if nobody changed it since it was read ("test" on its revision), within its type's states.
    if (request.method === 'PATCH' && parts.length === 5 && parts.slice(1, 4).join('/') === '_apis/wit/workitems') {
      const card = cardById(parts[4]);
      if (!card) {
        json(404, { message: `TF401232: Work item ${parts[4]} does not exist.` });
        return;
      }
      const changes = JSON.parse(body || '[]');
      const revision = changes.find((change) => change.op === 'test' && change.path === '/rev');
      if (revision && revision.value !== card.rev) {
        json(400, { message: 'TF26071: This work item has been changed by someone else since you opened it. You will need to refresh it and discard your changes.' });
        return;
      }
      const type = card.fields['System.WorkItemType'];
      for (const change of changes.filter((each) => each.op === 'add')) {
        const field = change.path.replace('/fields/', '');
        if (field === 'System.State' && !(STATES[type] ?? []).some((state) => state.name === change.value)) {
          json(400, { message: `TF401347: Invalid tree name given for work item ${card.id}, field 'System.State'.` });
          return;
        }
        if (field.startsWith('Microsoft.VSTS.Scheduling.') && !WITH_HOURS.has(type)) {
          json(400, { message: `TF51535: Cannot find field ${field}.` });
          return;
        }
      }
      for (const change of changes.filter((each) => each.op === 'add')) card.fields[change.path.replace('/fields/', '')] = change.value;
      card.rev += 1;
      card.fields['System.ChangedDate'] = new Date().toISOString();
      json(200, card);
      return;
    }
    // The fields a card type has: whether it has hours.
    if (parts.length === 7 && parts.slice(2, 5).join('/') === '_apis/wit/workitemtypes' && parts[6] === 'fields') {
      const names = ['System.Title', 'System.State', ...(WITH_HOURS.has(parts[5]) ? ['Microsoft.VSTS.Scheduling.CompletedWork', 'Microsoft.VSTS.Scheduling.RemainingWork'] : [])];
      json(200, { count: names.length, value: names.map((referenceName) => ({ referenceName })) });
      return;
    }
    // Comments on a card: the latest first; a new one; one changed.
    if (parts.length >= 7 && parts.slice(2, 5).join('/').toLowerCase() === '_apis/wit/workitems' && parts[6] === 'comments') {
      const id = Number(parts[5]);
      const list = comments.get(id) ?? [];
      if (request.method === 'GET' && parts.length === 7) {
        json(200, { totalCount: list.length, count: list.length, comments: [...list].reverse() });
        return;
      }
      const text = JSON.parse(body || '{}').text ?? '';
      if (request.method === 'POST' && parts.length === 7) {
        const comment = { id: ++commentNumber, workItemId: id, text };
        comments.set(id, [...list, comment]);
        json(200, comment);
        return;
      }
      if (request.method === 'PATCH' && parts.length === 8) {
        const comment = list.find((each) => each.id === Number(parts[7]));
        if (!comment) {
          json(404, { message: 'TF401249: The comment does not exist.' });
          return;
        }
        comment.text = text;
        json(200, comment);
        return;
      }
    }
    // Where a team's new cards go: its area, and the type its backlog adds.
    if (parts.length === 7 && parts.slice(3).join('/') === '_apis/work/teamsettings/teamfieldvalues') {
      json(200, { field: { referenceName: 'System.AreaPath' }, defaultValue: `${parts[1]}\\${parts[2]}`, values: [{ value: `${parts[1]}\\${parts[2]}`, includeChildren: true }] });
      return;
    }
    if (parts.length === 6 && parts.slice(3).join('/') === '_apis/work/backlogconfiguration') {
      json(200, { requirementBacklog: { name: 'Stories', defaultWorkItemType: { name: 'User Story' }, workItemTypes: [{ name: 'User Story' }] } });
      return;
    }
    // A new card. "validateOnly" only says whether it would be taken; a title with "RECUSAR" is refused, as a rule would.
    if (request.method === 'POST' && parts.length === 6 && parts.slice(2, 5).join('/') === '_apis/wit/workitems' && parts[5].startsWith('$')) {
      const changes = JSON.parse(body || '[]');
      const value = (path) => changes.find((change) => change.path === path)?.value;
      const title = value('/fields/System.Title') ?? '';
      if (String(title).includes('RECUSAR')) {
        json(400, { message: 'TF401320: Rule Error for field Area Path. Error code: Required, InvalidEmpty.' });
        return;
      }
      const fields = {
        'System.TeamProject': parts[1],
        'System.WorkItemType': parts[5].slice(1),
        'System.Title': title,
        'System.Description': value('/fields/System.Description') ?? '',
        'Microsoft.VSTS.Common.AcceptanceCriteria': value('/fields/Microsoft.VSTS.Common.AcceptanceCriteria') ?? '',
        'System.AreaPath': value('/fields/System.AreaPath') ?? parts[1],
        'System.State': 'New',
        'Microsoft.VSTS.Common.Priority': value('/fields/Microsoft.VSTS.Common.Priority') ?? 2,
        'System.ChangedDate': new Date().toISOString(),
      };
      if (url.searchParams.get('validateOnly') === 'true') {
        json(200, { id: 0, rev: 0, fields });
        return;
      }
      const card = { id: 201 + created.length, rev: 1, fields: { ...fields, 'System.Id': 201 + created.length } };
      created.push(card);
      json(200, card);
      return;
    }
    if (parts.length === 7 && parts.slice(2, 5).join('/') === '_apis/wit/workitemtypes' && parts[6] === 'states') {
      json(200, { value: STATES[parts[5]] ?? [] });
      return;
    }
    json(404, { message: `No such call in the stand-in: ${key}` });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const origin = `http://127.0.0.1:${address.port}`;
      resolve({
        origin,
        org: `${origin}/${FAKE_ORG}`,
        calls,
        created,
        cards,
        comments,
        touch,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

// Run on its own: listen, say where, and stay up until stopped.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fake = await startFakeAzure({ port: Number(process.env.FAKE_AZURE_PORT ?? 0) });
  console.log(fake.org);
}
