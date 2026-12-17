// Um Azure DevOps de mentira, para os testes: uma organização com alguns
// projetos, times e repositórios, todos inventados. Ele responde às chamadas que
// o app faz do jeito que o Azure DevOps responde, inclusive nas partes estranhas:
// um token que ele não aceita volta como uma página HTML com status 203, uma
// lista pode vir em páginas, e um servidor ocupado pede para o app esperar.
//
// Usado de dois jeitos: importado pelos testes de unidade (`startFakeAzure`) e
// rodado sozinho pelos testes do app de verdade (`node tests/fixtures/fake-azure.mjs`),
// e aí ele escreve, como primeira linha, o endereço em que escuta.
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
// Times de que a pessoa não faz parte: só vêm na lista de todos os times (o projeto que guarda os cards).
const OTHER_TEAMS = [{ name: 'Legado Team', projectName: 'Legado', projectId: 'p-3' }];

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

/** Os cards atribuídos à pessoa com login feito. O 103 foi apagado depois que a consulta o achou. */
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
      'System.Parent': 20,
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

/** Os cards acima do 101, que não são da pessoa: a Feature, o Épico e a Iniciativa (esta noutro projeto). */
const ANCESTORS = [
  { id: 20, rev: 1, fields: { 'System.Id': 20, 'System.TeamProject': 'Pagamentos', 'System.WorkItemType': 'Feature', 'System.Title': 'Juros e multas', 'System.Parent': 10 } },
  { id: 10, rev: 1, fields: { 'System.Id': 10, 'System.TeamProject': 'Pagamentos', 'System.WorkItemType': 'Epic', 'System.Title': 'Cobrança', 'System.Parent': 1 } },
  { id: 1, rev: 1, fields: { 'System.Id': 1, 'System.TeamProject': 'Portfólio', 'System.WorkItemType': 'Initiative', 'System.Title': 'Receitas 2027' } },
  // Um Épico do portfólio, numa área acima da do time: só a leitura do projeto todo (ou a busca) o acha.
  { id: 11, rev: 1, fields: { 'System.Id': 11, 'System.TeamProject': 'Pagamentos', 'System.WorkItemType': 'Epic', 'System.Title': 'Open Finance', 'System.State': 'Active', 'System.Parent': 1 } },
];

/** Os filhos do 101, de outras pessoas: um ainda aberto, um já fechado. */
const CHILDREN = [
  { id: 201, rev: 1, fields: { 'System.Id': 201, 'System.TeamProject': 'Pagamentos', 'System.WorkItemType': 'User Story', 'System.Title': 'Ajustar a planilha', 'System.State': 'Active', 'System.Parent': 101 } },
  { id: 202, rev: 1, fields: { 'System.Id': 202, 'System.TeamProject': 'Pagamentos', 'System.WorkItemType': 'User Story', 'System.Title': 'Conferir o arredondamento', 'System.State': 'Closed', 'System.Parent': 101 } },
];

/** Os tipos cujos cards têm horas: aqui um bug tem, uma story não. */
const WITH_HOURS = new Set(['Bug']);

/** O que cada estado de um tipo de card significa, como diz o processo de cada projeto. */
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
  Issue: [
    { name: 'Active', category: 'InProgress' },
    { name: 'Closed', category: 'Completed' },
  ],
};

/**
 * O trabalho do time no pagamentos-api: as branches com o último commit (a da
 * Ana é da pessoa conectada), o que cada uma muda em relação a produção, os
 * pull requests e as pipelines do projeto.
 */
const TEAM_BRANCHES = [
  { name: 'main', aheadCount: 0, commit: { commitId: 'm0', comment: 'merge', author: { name: 'Bot', email: 'bot@x', date: '2026-12-11T09:00:00Z' } } },
  { name: 'develop', aheadCount: 12, commit: { commitId: 'd0', comment: 'Merge PR 7', author: { name: 'Bot', email: 'bot@x', date: '2026-12-11T09:30:00Z' } } },
  { name: 'feature/juros', aheadCount: 3, commit: { commitId: 'j1', comment: 'Juros por dia\n\ncorpo', author: { name: 'Bruno Lima', email: 'bruno@empresa-exemplo.com.br', date: '2026-12-11T08:00:00Z' } } },
  { name: 'feature/minha', aheadCount: 1, commit: { commitId: 'a1', comment: 'Minha mudança', author: { name: 'Ana Souza', email: 'ana@empresa-exemplo.com.br', date: '2026-12-10T08:00:00Z' } } },
  { name: 'feature/velha', aheadCount: 2, commit: { commitId: 'v1', comment: 'Velha', author: { name: 'Caio', email: 'caio@x', date: '2026-10-01T08:00:00Z' } } },
];
const TEAM_DIFFS = {
  'feature/juros': [{ item: { path: '/src', isFolder: true } }, { item: { path: '/src/Juros.cs' } }, { item: { path: '/src/Multa.cs' } }],
  'feature/minha': [{ item: { path: '/src/Juros.cs' } }],
};

/** Para onde um card de cada tipo pode ir: o bug segue regras (um processo XML); a história, não (herdado, sem lista). */
const TRANSITIONS = {
  Bug: {
    '': [{ to: 'New', actions: null }],
    New: [{ to: 'Active', actions: null }],
    Active: [
      { to: 'Closed', actions: null },
      { to: 'New', actions: ['Microsoft.VSTS.Actions.StopWork'] },
    ],
    Closed: [{ to: 'Active', actions: null }],
  },
};

const REPOSITORIES = [
  repository('r-1', PROJECTS[0], 'pagamentos-api'),
  repository('r-2', PROJECTS[0], 'pagamentos-web', 'refs/heads/develop'),
  repository('r-3', PROJECTS[1], 'aprovacoes'),
  { ...repository('r-4', PROJECTS[2], 'legado-desligado'), isDisabled: true },
];

/**
 * Liga o servidor. `busyOnce` faz o primeiro pedido a um caminho responder 429
 * com Retry-After; `page` é quantos projetos vão numa página.
 */
export function startFakeAzure({ port = 0, page = 2, busyOnce = [], acceptedTokens } = {}) {
  const calls = [];
  const busy = new Set(busyOnce);
  /** Cards criados por este Azure de mentira, numerados a partir de 201. */
  const created = [];
  /** Os pull requests e as execuções de pipeline deste servidor. */
  const pullRequests = [];
  const builds = [];
  /** A cópia dos cards deste servidor: o que o app muda fica aqui. */
  const cards = structuredClone(CARDS);
  /** Comentários nos cards, pelo número do card. */
  const comments = new Map();
  let commentNumber = 500;
  const cardById = (id) => [...cards, ...created].find((candidate) => candidate.id === Number(id));
  /** Outra pessoa muda um card no Azure: a revisão dele sobe. */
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
      // De quem é a organização é dito até para um estranho: é assim que o app acha o diretório.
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
      json(200, { count: TEAMS.length, value: url.searchParams.get('$mine') === 'true' ? TEAMS : [...TEAMS, ...OTHER_TEAMS] });
      return;
    }
    // O trabalho do time: as branches com o último commit, e o que cada uma muda.
    if (parts.length === 7 && parts.slice(2, 5).join('/') === '_apis/git/repositories' && parts[6] === 'stats') {
      json(200, { count: 0, value: [] });
      return;
    }
    if (parts.length === 8 && parts.slice(2, 5).join('/') === '_apis/git/repositories' && parts[6] === 'stats' && parts[7] === 'branches') {
      json(200, { count: TEAM_BRANCHES.length, value: parts[5] === 'pagamentos-api' ? TEAM_BRANCHES : [] });
      return;
    }
    if (parts.length === 8 && parts.slice(2, 5).join('/') === '_apis/git/repositories' && parts[6] === 'diffs' && parts[7] === 'commits') {
      json(200, { changes: TEAM_DIFFS[url.searchParams.get('targetVersion') ?? ''] ?? [] });
      return;
    }
    // Os pull requests de um projeto inteiro (de todo mundo) e as execuções de pipeline recentes.
    if (parts.length === 5 && parts.slice(2).join('/') === '_apis/git/pullrequests' && url.searchParams.get('searchCriteria.status') === 'all') {
      json(200, {
        value: [
          { pullRequestId: 7, status: 'completed', closedDate: '2026-12-11T07:00:00Z', title: 'Juros', sourceRefName: 'refs/heads/feature/juros', targetRefName: 'refs/heads/develop', createdBy: { displayName: 'Bruno Lima' }, repository: { name: 'pagamentos-api' } },
          { pullRequestId: 8, status: 'active', title: 'Juros p/ hml', sourceRefName: 'refs/heads/feature/juros', targetRefName: 'refs/heads/homologation', createdBy: { displayName: 'Bruno Lima' }, repository: { name: 'pagamentos-api' } },
          { pullRequestId: 3, status: 'completed', closedDate: '2026-09-01T07:00:00Z', title: 'Antigo', sourceRefName: 'refs/heads/x', targetRefName: 'refs/heads/develop', repository: { name: 'pagamentos-api' } },
        ],
      });
      return;
    }
    if (parts.length === 5 && parts.slice(2).join('/') === '_apis/build/builds' && request.method === 'GET') {
      json(200, {
        value: [
          { id: 51, status: 'inProgress', sourceBranch: 'refs/heads/feature/juros', startTime: '2026-12-11T08:05:00Z', definition: { name: 'pagamentos-api-ci' }, repository: { name: 'pagamentos-api' } },
          { id: 50, status: 'completed', result: 'failed', sourceBranch: 'refs/heads/feature/juros', startTime: '2026-12-11T07:05:00Z', definition: { name: 'pagamentos-api-ci' }, repository: { name: 'pagamentos-api' } },
          { id: 49, status: 'completed', result: 'succeeded', sourceBranch: 'refs/pull/7/merge', startTime: '2026-12-11T07:00:00Z', definition: { name: 'pagamentos-api-ci' }, repository: { name: 'pagamentos-api' } },
        ],
      });
      return;
    }
    if (key === '_apis/git/repositories') {
      json(200, { count: REPOSITORIES.length, value: REPOSITORIES });
      return;
    }
    // Os repositórios de um projeto.
    if (parts.length === 5 && parts.slice(2).join('/') === '_apis/git/repositories' && request.method === 'GET') {
      json(200, { value: REPOSITORIES.filter((repository) => repository.project.name === parts[1]) });
      return;
    }
    // Pull requests: procurar, abrir, ligar o "juntar sozinho" e conferir.
    if (parts.length >= 7 && parts[2] === '_apis' && parts[3] === 'git' && parts[4] === 'repositories' && parts[6] === 'pullrequests') {
      const repository = parts[5];
      const id = parts[7] ? Number(parts[7]) : undefined;
      if (request.method === 'GET' && id === undefined) {
        const source = url.searchParams.get('searchCriteria.sourceRefName');
        const target = url.searchParams.get('searchCriteria.targetRefName');
        json(200, { value: pullRequests.filter((pr) => pr.repo === repository && pr.sourceRefName === source && pr.targetRefName === target && pr.status === 'active') });
        return;
      }
      if (request.method === 'POST' && id === undefined) {
        const asked = JSON.parse(body || '{}');
        const pr = { ...asked, repo: repository, pullRequestId: 300 + pullRequests.length + 1, status: 'active', repository: { webUrl: `${url.origin}/${FAKE_ORG}/${parts[1]}/_git/${repository}` } };
        pullRequests.push(pr);
        json(201, pr);
        return;
      }
      const pr = pullRequests.find((candidate) => candidate.pullRequestId === id);
      if (!pr) {
        json(404, { message: 'TF401180: The requested pull request was not found.' });
        return;
      }
      // As conversas do pull request: uma nova, uma resposta, e o estado dela.
      if (parts[8] === 'threads') {
        pr.threads ??= [];
        const threadId = parts[9] ? Number(parts[9]) : undefined;
        const asked = JSON.parse(body || '{}');
        if (request.method === 'POST' && threadId === undefined) {
          const thread = { id: 70 + pr.threads.length + 1, status: asked.status, comments: asked.comments ?? [] };
          pr.threads.push(thread);
          json(200, thread);
          return;
        }
        const thread = pr.threads.find((candidate) => candidate.id === threadId);
        if (!thread) {
          json(404, { message: 'thread not found' });
          return;
        }
        if (request.method === 'POST' && parts[10] === 'comments') thread.comments.push(asked);
        if (request.method === 'PATCH') Object.assign(thread, asked);
        json(200, thread);
        return;
      }
      // O voto de um revisor: só num pull request ativo, como no Azure.
      if (parts[8] === 'reviewers' && parts[9] && request.method === 'PUT') {
        if (pr.status !== 'active') {
          json(409, { message: 'TF401181: The pull request cannot be edited due to its state.' });
          return;
        }
        const asked = JSON.parse(body || '{}');
        pr.reviewers ??= [];
        const reviewer = pr.reviewers.find((candidate) => candidate.id === parts[9]);
        if (reviewer) Object.assign(reviewer, asked);
        else pr.reviewers.push({ id: parts[9], ...asked });
        json(200, { id: parts[9], ...asked });
        return;
      }
      if (request.method === 'PATCH') Object.assign(pr, JSON.parse(body || '{}'));
      // Com o "juntar sozinho" ligado, ele entra na conferida seguinte.
      if (request.method === 'GET' && pr.autoCompleteSetBy) pr.status = 'completed';
      json(200, pr);
      return;
    }
    // Pipelines: a lista, cada uma, a prévia do YAML e uma execução.
    if (parts.length >= 4 && parts[2] === '_apis' && parts[3] === 'pipelines') {
      const id = parts[4] ? Number(parts[4]) : undefined;
      const project = parts[1];
      const mine = REPOSITORIES.filter((repository) => repository.project.name === project && !repository.isDisabled);
      if (id === undefined) {
        json(200, { value: mine.map((repository, index) => ({ id: 40 + index, name: `${repository.name}-ci` })) });
        return;
      }
      const repository = mine[id - 40];
      if (parts[5] === 'preview') {
        json(200, { finalYaml: 'stages:\n- stage: Build\n- stage: DeployDev\n  displayName: Deploy DEV\n- stage: DeployPrd\n  displayName: Deploy Produção\n' });
        return;
      }
      if (parts[5] === 'runs' && request.method === 'POST') {
        const build = { id: 900 + builds.length + 1, asked: JSON.parse(body || '{}'), checks: 0 };
        builds.push(build);
        json(200, { id: build.id, _links: { web: { href: `${url.origin}/${FAKE_ORG}/${project}/_build/results?buildId=${build.id}` } } });
        return;
      }
      json(200, { id, name: `${repository?.name}-ci`, configuration: { type: 'yaml', path: 'azure-pipelines.yml', repository: { id: repository?.id, type: 'azureReposGit' } } });
      return;
    }
    if (parts.length >= 6 && parts[2] === '_apis' && parts[3] === 'build' && parts[4] === 'builds') {
      const build = builds.find((candidate) => candidate.id === Number(parts[5]));
      if (!build) {
        json(404, { message: 'Build not found.' });
        return;
      }
      if (parts[6] === 'timeline') {
        const skipped = build.asked.stagesToSkip ?? [];
        json(200, {
          records: ['Build', 'DeployDev', 'DeployPrd'].map((name) => ({
            type: 'Stage',
            identifier: name,
            state: 'completed',
            result: skipped.includes(name) ? 'skipped' : 'succeeded',
          })),
        });
        return;
      }
      json(200, { id: build.id, status: 'completed', result: 'succeeded', _links: { web: { href: `${url.origin}/b/${build.id}` } } });
      return;
    }
    // Os cards da pessoa num projeto: só os ids, como o Azure DevOps responde a uma consulta.
    if (request.method === 'POST' && parts.length === 5 && parts.slice(2).join('/') === '_apis/wit/wiql') {
      const project = parts[1];
      const query = JSON.parse(body || '{}').query ?? '';
      // Cards que a pessoa criou com um título: para achar um cuja criação foi interrompida.
      if (query.includes('[System.CreatedBy] = @Me')) {
        const title = /\[System\.Title\] = '((?:[^']|'')*)'/.exec(query)?.[1]?.replace(/''/g, "'");
        const ids = created.filter((card) => card.fields['System.TeamProject'] === project && card.fields['System.Title'] === title).map((card) => card.id);
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      // Os avisos de homologação: os cards com a etiqueta do aviso.
      if (query.includes('[System.Tags] CONTAINS')) {
        const tag = /\[System\.Tags\] CONTAINS '((?:[^']|'')*)'/.exec(query)?.[1]?.replace(/''/g, "'") ?? '';
        const ids = created.filter((card) => card.fields['System.TeamProject'] === project && String(card.fields['System.Tags'] ?? '').includes(tag)).map((card) => card.id);
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      // O padrão do board: os cards mais novos da área do time.
      // Os cards de cima do board (Épicos, Features): os ancestrais conhecidos.
      // Na área do time só a Feature; o Épico e a Iniciativa dela vêm subindo pelos pais.
      if (query.includes('[System.AreaPath] UNDER') && query.includes("NOT IN GROUP 'Microsoft.RequirementCategory'")) {
        const ids = project === 'Pagamentos' ? [20] : [];
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      // A busca do "Fica dentro de": os cards de cima com as palavras no título, no projeto todo.
      if (query.includes("NOT IN GROUP 'Microsoft.RequirementCategory'") && query.includes('[System.Title] CONTAINS')) {
        const words = [...query.matchAll(/\[System\.Title\] CONTAINS '((?:[^']|'')*)'/g)].map((match) => match[1].toLowerCase());
        const ids = ANCESTORS.filter((card) => words.every((word) => String(card.fields['System.Title']).toLowerCase().includes(word))).map((card) => card.id);
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      // As Iniciativas e os Épicos abertos do projeto todo (o portfólio mora fora da área do time).
      if (query.includes("NOT IN GROUP 'Microsoft.FeatureCategory'")) {
        const ids = project === 'Pagamentos' ? [11] : [];
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      if (query.includes('[System.AreaPath] UNDER') && query.includes('[System.CreatedDate]')) {
        const ids = project === 'Pagamentos' ? [101, 102, 103] : [];
        json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id })) });
        return;
      }
      // Os filhos de alguns cards: uma consulta de ligações, que responde com pares pai → filho.
      if (query.includes('FROM WorkItemLinks')) {
        const parents = (/\[Source\]\.\[System\.Id\] IN \(([\d,]+)\)/.exec(query)?.[1] ?? '').split(',').map(Number);
        const links = CHILDREN.filter((child) => parents.includes(child.fields['System.Parent']));
        json(200, {
          queryType: 'oneHop',
          workItemRelations: [
            ...parents.map((id) => ({ rel: null, source: null, target: { id } })),
            ...links.map((child) => ({ rel: 'System.LinkTypes.Hierarchy-Forward', source: { id: child.fields['System.Parent'] }, target: { id: child.id } })),
          ],
        });
        return;
      }
      const ids = project === 'Pagamentos' ? [101, 102, 103] : [];
      json(200, { queryType: 'flat', workItems: ids.map((id) => ({ id, url: `${url.origin}/_apis/wit/workItems/${id}` })) });
      return;
    }
    if (key === '_apis/wit/workitems' && request.method === 'GET') {
      const ids = (url.searchParams.get('ids') ?? '').split(',').map(Number);
      // errorPolicy=omit: um card que não existe mais volta como null.
      json(200, { count: ids.length, value: ids.map((id) => cards.find((card) => card.id === id) ?? created.find((card) => card.id === id) ?? ANCESTORS.find((card) => card.id === id) ?? CHILDREN.find((card) => card.id === id) ?? null) });
      return;
    }
    // Um card, pelo número.
    if (request.method === 'GET' && parts.length === 5 && parts.slice(1, 4).join('/') === '_apis/wit/workitems') {
      const card = cardById(parts[4]);
      if (!card) {
        json(404, { message: `TF401232: Work item ${parts[4]} does not exist.` });
        return;
      }
      // Com as ligações: os filhos aparecem como Hierarchy-Forward, o pai como Hierarchy-Reverse.
      if (url.searchParams.get('$expand') === 'relations') {
        const relations = CHILDREN.filter((child) => child.fields['System.Parent'] === card.id).map((child) => ({
          rel: 'System.LinkTypes.Hierarchy-Forward',
          url: `${url.origin}/${FAKE_ORG}/_apis/wit/workItems/${child.id}`,
          attributes: { isLocked: false, name: 'Child' },
        }));
        json(200, { ...card, relations });
        return;
      }
      json(200, card);
      return;
    }
    // Uma mudança num card, só se ninguém o mudou desde que foi lido ("test" na revisão), dentro dos estados do tipo dele.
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
      // O pai na árvore: a ligação Hierarchy-Reverse que entra (a de antes sai por "remove").
      for (const change of changes.filter((each) => each.op === 'add' && each.path === '/relations/-')) {
        if (change.value?.rel === 'System.LinkTypes.Hierarchy-Reverse') card.fields['System.Parent'] = Number(String(change.value.url).split('/').pop());
      }
      for (const change of changes.filter((each) => each.op === 'add' && each.path.startsWith('/fields/'))) {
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
      for (const change of changes.filter((each) => each.op === 'add' && each.path.startsWith('/fields/'))) card.fields[change.path.replace('/fields/', '')] = change.value;
      card.rev += 1;
      card.fields['System.ChangedDate'] = new Date().toISOString();
      json(200, card);
      return;
    }
    // Os campos de um tipo de card: se ele tem horas.
    if (parts.length === 7 && parts.slice(2, 5).join('/') === '_apis/wit/workitemtypes' && parts[6] === 'fields') {
      const names = ['System.Title', 'System.State', ...(WITH_HOURS.has(parts[5]) ? ['Microsoft.VSTS.Scheduling.CompletedWork', 'Microsoft.VSTS.Scheduling.RemainingWork'] : [])];
      json(200, { count: names.length, value: names.map((referenceName) => ({ referenceName })) });
      return;
    }
    // Comentários num card: os mais recentes primeiro; um novo; um alterado.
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
    // Um projeto: o time padrão dele.
    if (parts.length === 4 && parts[1] === '_apis' && parts[2] === 'projects') {
      const project = PROJECTS.find((each) => each.name === parts[3] || each.id === parts[3]);
      if (!project) return json(404, { message: 'projeto não encontrado' });
      json(200, { ...project, defaultTeam: { name: `${project.name} Team` } });
      return;
    }
    // Para onde vão os cards novos de um time: a área dele e o tipo que o backlog dele adiciona.
    if (parts.length === 7 && parts.slice(3).join('/') === '_apis/work/teamsettings/teamfieldvalues') {
      json(200, { field: { referenceName: 'System.AreaPath' }, defaultValue: `${parts[1]}\\${parts[2]}`, values: [{ value: `${parts[1]}\\${parts[2]}`, includeChildren: true }] });
      return;
    }
    // As sprints do time: uma que já passou, a de agora e a próxima.
    if (parts.length === 7 && parts.slice(3).join('/') === '_apis/work/teamsettings/iterations') {
      const sprint = (name, timeFrame, start, finish) => ({ name, path: `${parts[1]}\\${name}`, attributes: { startDate: `${start}T00:00:00Z`, finishDate: `${finish}T00:00:00Z`, timeFrame } });
      json(200, { count: 3, value: [sprint('Sprint 41', 'past', '2026-11-24', '2026-12-05'), sprint('Sprint 42', 'current', '2026-12-08', '2026-12-19'), sprint('Sprint 43', 'future', '2026-12-22', '2027-01-02')] });
      return;
    }
    if (parts.length === 6 && parts.slice(3).join('/') === '_apis/work/backlogconfiguration') {
      json(200, { requirementBacklog: { name: 'Stories', defaultWorkItemType: { name: 'User Story' }, workItemTypes: [{ name: 'User Story' }] } });
      return;
    }
    // Um card novo. "validateOnly" só diz se ele seria aceito; um título com "RECUSAR" é recusado, como faria uma regra.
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
        'System.Tags': value('/fields/System.Tags') ?? '',
        'System.CreatedBy': { displayName: 'Ana Souza' },
        'System.CreatedDate': new Date().toISOString(),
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
    // Um tipo de card, com as transições de estado dele.
    if (request.method === 'GET' && parts.length === 6 && parts.slice(2, 5).join('/') === '_apis/wit/workitemtypes') {
      json(200, { name: parts[5], states: STATES[parts[5]] ?? [], transitions: TRANSITIONS[parts[5]] ?? null });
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

// Rodado sozinho: escuta, diz onde e fica no ar até ser parado.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fake = await startFakeAzure({ port: Number(process.env.FAKE_AZURE_PORT ?? 0) });
  console.log(fake.org);
}
