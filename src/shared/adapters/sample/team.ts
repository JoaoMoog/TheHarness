import type { FoundBranch, TeamActivity, TeamBuild, TeamCard, TeamPullRequest } from '../../domain/delivery/team';
import { TEAM_DAYS, assembleBranches } from '../../domain/delivery/team';
import type { HomologNotice } from '../../domain/delivery/homolog-notice';
import { taskBranchName } from '../../domain/tasks/naming';

/**
 * O time do exemplo: quatro colegas e a própria pessoa, cada um com a sua
 * branch. A Ana já está em homologação mexendo no mesmo arquivo de juros que a
 * tarefa #4521 muda; o Rafael mexe na mesma pasta de pedidos do portal-web.
 */

const ago = (now: Date, minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();
const ORG = 'https://dev.azure.com/empresa';

interface Seed extends FoundBranch {
  repository: string;
  project: string;
  pullRequest?: { id: number; target: string; status: 'active' | 'completed'; title: string };
  merged?: Array<{ id: number; target: string }>;
  pipeline?: { name: string; status: TeamBuild['status']; minutesAgo: number };
}

function seeds(now: Date): Seed[] {
  const mine = taskBranchName(4521, 'Limite do PIX por horário');
  return [
    {
      repository: 'portal-api',
      project: 'Pagamentos MM',
      branch: 'feature/4533-juros-boleto-atrasado',
      author: 'Ana Ribeiro',
      authorEmail: 'ana.ribeiro@empresa.com.br',
      lastCommitAt: ago(now, 75),
      lastCommit: 'Juros proporcionais por dia de atraso',
      commit: 'a4b19c2e7d',
      ahead: 6,
      files: ['src/Boletos/Juros.cs', 'src/Boletos/Multa.cs', 'tests/Boletos/MultaTests.cs'],
      merged: [
        { id: 9852, target: 'develop' },
        { id: 9860, target: 'homologation' },
      ],
      pipeline: { name: 'portal-api-ci', status: 'succeeded', minutesAgo: 50 },
    },
    {
      repository: 'portal-web',
      project: 'Pagamentos MM',
      branch: 'feature/comprovante-qrcode',
      author: 'Rafael Nunes',
      authorEmail: 'rafael.nunes@empresa.com.br',
      lastCommitAt: ago(now, 22),
      lastCommit: 'QR code do PIX no comprovante',
      commit: 'c71d0e9a33',
      ahead: 4,
      files: ['src/Comprovante/QrCode.tsx', 'src/Comprovante/Compartilhar.tsx', 'src/Pedidos/Resumo.cs'],
      pullRequest: { id: 9821, target: 'develop', status: 'active', title: 'Tela de comprovante com QR code AB#4529' },
      pipeline: { name: 'portal-web-ci', status: 'running', minutesAgo: 6 },
    },
    {
      repository: 'approver-api',
      project: 'Approver',
      branch: 'bugfix/4540-aprovacao-duplicada',
      author: 'Carla Mendes',
      authorEmail: 'carla.mendes@empresa.com.br',
      lastCommitAt: ago(now, 180),
      lastCommit: 'Evita aprovar duas vezes o mesmo pedido',
      commit: 'e2f8a01b55',
      ahead: 2,
      files: ['src/Aprovacao/Fluxo.cs', 'tests/Aprovacao/FluxoTests.cs'],
      merged: [{ id: 4398, target: 'develop' }],
      pullRequest: { id: 4410, target: 'homologation', status: 'active', title: 'Aprovação duplicada' },
      pipeline: { name: 'approver-api-ci', status: 'failed', minutesAgo: 170 },
    },
    {
      repository: 'portal-conciliacao',
      project: 'Pagamentos MM',
      branch: 'feature/conciliacao-pix',
      author: 'Bruno Teixeira',
      authorEmail: 'bruno.teixeira@empresa.com.br',
      lastCommitAt: ago(now, 26 * 60),
      lastCommit: 'Concilia o PIX recebido com o extrato do banco #4537',
      commit: '5b3c8d1f90',
      ahead: 9,
      files: ['src/Conciliacao/Pix.cs', 'src/Conciliacao/Extrato.cs', 'db/migrations/2026_12_conciliacao_pix.sql'],
      merged: [{ id: 9801, target: 'develop' }],
      pipeline: { name: 'portal-conciliacao-ci', status: 'succeeded', minutesAgo: 25 * 60 },
    },
    {
      repository: 'portal-api',
      project: 'Pagamentos MM',
      branch: 'chore/atualiza-pacotes',
      author: 'Bruno Teixeira',
      authorEmail: 'bruno.teixeira@empresa.com.br',
      lastCommitAt: ago(now, 3 * 24 * 60),
      lastCommit: 'Atualiza os pacotes do NuGet',
      commit: '9d0e2c4a71',
      ahead: 1,
      files: ['src/Portal.Api.csproj', 'Directory.Packages.props'],
    },
    {
      repository: 'portal-api',
      project: 'Pagamentos MM',
      branch: mine,
      author: 'Você',
      authorEmail: 'voce@empresa.com.br',
      mine: true,
      lastCommitAt: ago(now, 95),
      lastCommit: 'Valida o valor do PIX no período da noite',
      commit: '1f2e3d4c5b',
      ahead: 5,
      files: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs', 'db/migrations/2026_12_juros_diarios.sql', 'tests/Boletos/JurosTests.cs'],
      merged: [{ id: 9871, target: 'develop' }],
      pipeline: { name: 'portal-api-ci', status: 'succeeded', minutesAgo: 2 * 24 * 60 },
    },
    {
      repository: 'portal-web',
      project: 'Pagamentos MM',
      branch: mine,
      author: 'Você',
      authorEmail: 'voce@empresa.com.br',
      mine: true,
      lastCommitAt: ago(now, 100),
      lastCommit: 'Campos de início e fim do período da noite',
      commit: '6a7b8c9d0e',
      ahead: 3,
      files: ['src/Pedidos/Validacao.cs', 'tests/Pedidos/ValidacaoTests.cs'],
      merged: [{ id: 9872, target: 'develop' }],
    },
    {
      // Trabalho da pessoa feito fora do Maestro, sem card: aparece em "Isso é de qual card?".
      repository: 'portal-web',
      project: 'Pagamentos MM',
      branch: 'fix/filtro-do-extrato',
      author: 'Você',
      authorEmail: 'voce@empresa.com.br',
      mine: true,
      lastCommitAt: ago(now, 60 * 24 * 4 + 30),
      lastCommit: 'Corrige o filtro de datas do extrato',
      commit: '3c4d5e6f7a',
      ahead: 2,
      files: ['src/Extrato/Filtro.tsx'],
      pullRequest: { id: 9877, target: 'develop', status: 'active', title: 'Corrige o filtro de datas do extrato' },
    },
  ];
}

const urlOf = (project: string, repository: string, id: number): string => `${ORG}/${encodeURIComponent(project)}/_git/${repository}/pullrequest/${id}`;

/** As branches de um repositório, como o Azure as diria. */
export function sampleFoundBranches(now: Date, repository: string): FoundBranch[] {
  return seeds(now)
    .filter((seed) => seed.repository === repository)
    .map(({ repository: _repository, project: _project, pullRequest: _pr, merged: _merged, pipeline: _pipeline, ...branch }) => branch);
}

/** Os pull requests recentes de um projeto. */
export function samplePullRequests(now: Date, project: string): TeamPullRequest[] {
  return seeds(now)
    .filter((seed) => seed.project === project)
    .flatMap((seed) => [
      ...(seed.merged ?? []).map((pr): TeamPullRequest => ({ id: pr.id, repository: seed.repository, source: seed.branch, target: pr.target, status: 'completed', title: seed.lastCommit, url: urlOf(seed.project, seed.repository, pr.id), author: seed.author, closedAt: ago(now, 120) })),
      ...(seed.pullRequest ? [{ id: seed.pullRequest.id, repository: seed.repository, source: seed.branch, target: seed.pullRequest.target, status: seed.pullRequest.status, title: seed.pullRequest.title, url: urlOf(seed.project, seed.repository, seed.pullRequest.id), author: seed.author }] : []),
    ]);
}

/** As pipelines recentes de um projeto. */
export function sampleBuilds(now: Date, project: string): TeamBuild[] {
  return seeds(now)
    .filter((seed) => seed.project === project && seed.pipeline)
    .map((seed) => ({ repository: seed.repository, branch: seed.branch, name: seed.pipeline!.name, status: seed.pipeline!.status, at: ago(now, seed.pipeline!.minutesAgo), url: `${ORG}/${encodeURIComponent(seed.project)}/_build/results?buildId=7${seed.commit.length}${seed.pipeline!.minutesAgo}` }));
}

const CARDS_AT = `${ORG}/Gest%C3%A3o%20de%20Demandas/_workitems/edit`;
const feature = (id: number, title: string) => ({ id, type: 'Feature', title, url: `${CARDS_AT}/${id}` });
const epic = (id: number, title: string) => ({ id, type: 'Epic', title, url: `${CARDS_AT}/${id}` });

/**
 * Os cards em que o time do exemplo está: Ana e Bruno na Feature "PIX no
 * portal", Rafael também (o pull request dele cita o card), Carla na
 * aprovação de pedidos, e Marina só com um card (ainda sem commit).
 */
export function sampleTeamCards(now: Date): TeamCard[] {
  const pix = [epic(4400, 'Pagamentos instantâneos'), feature(4501, 'PIX no portal')];
  const boletos = [epic(4400, 'Pagamentos instantâneos'), feature(4502, 'Boletos com juros diários')];
  const approval = [epic(4300, 'Aprovador 2.0'), feature(4310, 'Aprovação de pedidos')];
  const card = (id: number, type: string, title: string, state: string, who: string, email: string, minutes: number, path: TeamCard['path']): TeamCard => ({
    id,
    project: 'Gestão de Demandas',
    // O board de cada card: a aprovação é do Approver; o resto, de Pagamentos.
    area: path === approval ? 'Gestão de Demandas\\Approver' : 'Gestão de Demandas\\Pagamentos',
    type,
    title,
    state,
    category: 'in-progress',
    url: `${CARDS_AT}/${id}`,
    changedAt: ago(now, minutes),
    assignedTo: who,
    assignedToEmail: email,
    path,
  });
  return [
    card(4533, 'User Story', 'Juros proporcionais no boleto atrasado', 'Active', 'Ana Ribeiro', 'ana.ribeiro@empresa.com.br', 60, boletos),
    card(4529, 'User Story', 'Comprovante do PIX com QR code', 'Active', 'Rafael Nunes', 'rafael.nunes@empresa.com.br', 30, pix),
    card(4537, 'User Story', 'Conciliação do PIX com o extrato', 'Active', 'Bruno Teixeira', 'bruno.teixeira@empresa.com.br', 26 * 60, pix),
    card(4540, 'Bug', 'Aprovação duplicada do mesmo pedido', 'Active', 'Carla Mendes', 'carla.mendes@empresa.com.br', 170, approval),
    card(4544, 'User Story', 'Limite do PIX por faixa de horário', 'Active', 'Marina Duarte', 'marina.duarte@empresa.com.br', 40, pix),
  ];
}

/** O time já montado, como o app o deixa no retrato. */
export function sampleTeam(now: Date, repositories: ReadonlyArray<{ id: string; name: string; azureProject: string; baseBranch: string; environmentBranches: Record<'dev' | 'hml' | 'prod', string> }>): TeamActivity {
  const projects = [...new Set(repositories.map((repository) => repository.azureProject))];
  const pullRequests = projects.flatMap((project) => samplePullRequests(now, project));
  const builds = projects.flatMap((project) => sampleBuilds(now, project));
  return {
    checkedAt: ago(now, 2),
    days: TEAM_DAYS,
    branches: repositories.flatMap((repository) => assembleBranches(repository, sampleFoundBranches(now, repository.name), pullRequests, builds)).sort((a, b) => b.lastCommitAt.localeCompare(a.lastCommitAt)),
    problems: [],
    cards: sampleTeamCards(now),
  };
}

/** O aviso do exemplo: amanhã, das 14h às 18h do dia seguinte, a homologação da sprint com o cliente. */
export function sampleNotices(now: Date): HomologNotice[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 14, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 18, 0);
  return [
    {
      id: '5188',
      cardId: 5188,
      project: 'Gestão de Demandas',
      start: start.toISOString(),
      end: end.toISOString(),
      reason: 'Homologação da sprint 42 com o financeiro',
      by: 'Marina Duarte',
      createdAt: ago(now, 3 * 60),
      url: `${ORG}/Gest%C3%A3o%20de%20Demandas/_workitems/edit/5188`,
      type: 'Issue',
    },
  ];
}
