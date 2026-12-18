import { ALL_FEATURES } from '../../domain/connections/features';
import { samplePipelineRuns, samplePipelinesOfTeam } from './pipelines';
import { withSampleUsage } from './usage';
import { withSampleSpend } from './spend';
import type { Snapshot } from '../../contracts/api';
import type {
  AuditEntry,
  BrainEvent,
  BrainNote,
  ReviewRequest,
  BrainNoteFile,
  CardAncestor,
  CardInfo,
  EnvironmentId,
  PendingItem,
  Pipeline,
  PipelineStage,
  Promotion,
  RepositoryDef,
  StageRunState,
  Task,
  WorkSpan,
} from '../../domain/model';
import { fileOf } from '../../domain/brain/brain-file';
import { sampleNotices, sampleTeam } from './team';
import type { BoardCard } from '../../domain/tasks/board-cards';
import { recoverAudit } from '../../domain/delivery/audit';
import { taskBranchName } from '../../domain/tasks/naming';
import type { PrEnvironment } from '../../domain/delivery/pr-environments';
import { variablesOf } from '../../domain/connections/variables';
import { SAMPLE_COPILOT_MODELS, SAMPLE_HEAD, fakeRemote } from './fake-services';
import { toLocalDateString } from '../../kernel/time';
import { messagePicture } from './picture';
import { sampleMeetings } from './meetings';
import { sampleAlerts, sampleDone } from './alerts';
import { sampleFlowLog, withSampleReviewFindings } from './learning';

/**
 * Dados inventados para o protótipo. Tudo tem data relativa a "agora", para as
 * telas sempre parecerem um dia normal de trabalho, seja quando for que abram.
 * Os nomes de pessoas e projetos são inventados.
 */

const PORTAL = 'portal';
const APPROVER = 'approver';

function moment(now: Date, dayOffset: number, hour: number, minute = 0): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute).toISOString();
}

/** Um ambiente de teste ligado há pouco (o Extrato em PDF, em homologação) e um do começo da semana, já desligado sozinho. */
function samplePrEnvironments(now: Date): PrEnvironment[] {
  const extrato = taskBranchName(4467, 'Extrato em PDF');
  const juros = taskBranchName(4412, 'Ajuste no cálculo de juros');
  return [
    {
      id: 'pre-extrato',
      repositoryId: 'portal-web',
      branch: extrato,
      name: 'pr-9902',
      title: 'Extrato em PDF',
      taskId: 't-4467',
      pullRequestId: 9902,
      status: 'up',
      startedAt: minutesAgo(now, 70),
      upAt: minutesAgo(now, 62),
      usedAt: minutesAgo(now, 25),
      hourlyCost: 0.42,
      runId: 4801,
      url: 'https://pr-9902.teste.pagamentos-mm.com.br',
    },
    {
      id: 'pre-juros',
      repositoryId: 'portal-api',
      branch: juros,
      name: 'pr-9850',
      title: 'Ajuste no cálculo de juros',
      taskId: 't-4412',
      pullRequestId: 9850,
      status: 'down',
      startedAt: minutesAgo(now, 60 * 30),
      upAt: minutesAgo(now, 60 * 30 - 9),
      usedAt: minutesAgo(now, 60 * 28),
      stoppedAt: minutesAgo(now, 60 * 26),
      stopReason: 'idle',
      hourlyCost: 0.28,
      runId: 4790,
      stopRunId: 4795,
    },
  ];
}

function minutesAgo(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}

function day(now: Date, dayOffset: number): string {
  return toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset));
}

/** Um horário mais tarde hoje, para que uma subida de "hoje" nunca esteja no passado. */
function laterToday(now: Date): string {
  const hour = Math.min(Math.max(now.getHours() + 2, 14), 23);
  return moment(now, 0, hour);
}

/** Repositórios do projeto Pagamentos MM que ninguém usa: o Portal deixa eles de fora. */
const UNUSED_PORTAL = ['portal-documentos', 'portal-legado-asp', 'portal-poc-2019', 'portal-scripts-antigos'];

function repository(
  now: Date,
  id: string,
  azureProject: string,
  folder: string,
  baseBranch: string,
): RepositoryDef {
  return {
    id,
    name: id,
    azureProject,
    localPath: `D:\\projetos\\${folder}\\${id}`,
    localBranch: baseBranch,
    fetchedAt: moment(now, -1, 8, 40),
    remoteUrl: fakeRemote(azureProject, id),
    baseBranch,
    environmentBranches: { dev: 'develop', hml: 'homologation', prod: baseBranch },
  };
}

/** O que a pessoa já ensinou à IA no exemplo. */
function sampleBrain(now: Date): BrainNote[] {
  return [
    {
      id: 'nt-1',
      text: 'A lista de centros de custo vem da API de cadastro do cliente; o approver-api só recebe o código do centro escolhido.',
      systemId: APPROVER,
      repositoryIds: ['approver-api'],
      paths: ['src/CentrosDeCusto'],
      kind: 'where',
      source: {
        kind: 'correction',
        taskId: 't-5133',
        findingId: 'pv-5133-3',
        said: 'A lista de centros de custo vem do approver-api, em src/CentrosDeCusto.',
      },
      trust: 'high',
      status: 'active',
      createdAt: minutesAgo(now, 35),
      updatedAt: minutesAgo(now, 35),
      uses: 0,
    },
    {
      id: 'nt-2',
      text: 'No Portal, todo PDF (extrato, comprovante, segunda via) é gerado no portal-api, na pasta Reports, com a biblioteca QuestPDF.',
      systemId: PORTAL,
      repositoryIds: ['portal-api'],
      paths: ['src/Reports'],
      kind: 'where',
      source: { kind: 'taught' },
      trust: 'high',
      status: 'active',
      createdAt: moment(now, -6, 15, 20),
      updatedAt: moment(now, -6, 15, 20),
      uses: 3,
      lastUsedAt: moment(now, -1, 10, 5),
    },
    {
      id: 'nt-3',
      text: 'Marina Duarte é a dona do produto no Portal de Pagamentos MM; Carlos Lima responde pelo Approver.',
      repositoryIds: [],
      paths: [],
      kind: 'who',
      source: { kind: 'taught' },
      trust: 'high',
      status: 'active',
      createdAt: moment(now, -9, 9, 30),
      updatedAt: moment(now, -9, 9, 30),
      uses: 5,
      lastUsedAt: minutesAgo(now, 40),
    },
    {
      id: 'nt-4',
      text: 'Pagamentos agendados recusados chegam no arquivo de retorno do banco (CNAB 240), que o portal-conciliacao processa toda noite.',
      systemId: PORTAL,
      repositoryIds: ['portal-conciliacao'],
      paths: [],
      kind: 'how-it-works',
      source: { kind: 'correction', taskId: 't-4540', said: 'Pagamentos recusados chegam por uma fila de mensagens do banco.' },
      trust: 'high',
      status: 'active',
      createdAt: moment(now, -3, 17, 0),
      updatedAt: moment(now, -3, 17, 0),
      uses: 1,
      lastUsedAt: moment(now, -2, 11, 0),
    },
    // O que o cérebro aprendeu sozinho esta semana.
    {
      id: 'nt-5',
      text: 'A homologação do Portal cai às 22h para o backup do banco.',
      kind: 'how-it-works',
      systemId: PORTAL,
      repositoryIds: [],
      paths: [],
      source: { kind: 'message', by: 'Marina Duarte', taskId: 't-4533' },
      trust: 'low',
      status: 'active',
      createdAt: moment(now, -2, 10, 15),
      updatedAt: moment(now, -2, 10, 15),
      uses: 1,
      lastUsedAt: moment(now, -1, 15, 0),
      goodUses: 1,
    },
    {
      id: 'nt-6',
      text: 'O total do relatório de pagamentos é calculado de novo no portal-web: mudar só no portal-api deixa a tela diferente do PDF.',
      kind: 'careful',
      systemId: PORTAL,
      repositoryIds: ['portal-web'],
      paths: ['src/relatorios'],
      source: { kind: 'code', taskId: 't-4467' },
      trust: 'medium',
      status: 'active',
      createdAt: moment(now, -1, 16, 40),
      updatedAt: moment(now, -1, 16, 40),
      uses: 0,
    },
    {
      id: 'nt-7',
      text: 'Pedidos de Carlos Lima como “Aprovação de compras” são do Approver.',
      kind: 'who',
      systemId: APPROVER,
      repositoryIds: [],
      paths: [],
      source: { kind: 'edit', taskId: 't-5133' },
      trust: 'high',
      status: 'active',
      createdAt: moment(now, -4, 11, 20),
      updatedAt: moment(now, -4, 11, 20),
      uses: 2,
      lastUsedAt: minutesAgo(now, 50),
    },
    {
      id: 'nt-8',
      text: 'Os PDFs do Portal agora são gerados no portal-web.',
      kind: 'how-it-works',
      systemId: PORTAL,
      repositoryIds: [],
      paths: [],
      source: { kind: 'message', by: 'Carlos Lima' },
      trust: 'low',
      status: 'review',
      review: { why: 'conflict', with: 'nt-2' },
      createdAt: minutesAgo(now, 180),
      updatedAt: minutesAgo(now, 180),
      uses: 0,
    },
    // O mesmo que nt-5, dito por outra pessoa: a IA local junta as duas numa só ("Simular uma rodada da IA local").
    {
      id: 'nt-10',
      text: 'A homologação do Portal fica fora do ar às 22h, por causa do backup do banco.',
      kind: 'how-it-works',
      systemId: PORTAL,
      repositoryIds: [],
      paths: [],
      source: { kind: 'message', by: 'Carlos Lima' },
      trust: 'low',
      status: 'active',
      createdAt: moment(now, -1, 9, 30),
      updatedAt: moment(now, -1, 9, 30),
      uses: 0,
    },
    {
      id: 'nt-9',
      text: 'O Approver usava uma fila do RabbitMQ para mandar as aprovações.',
      kind: 'how-it-works',
      systemId: APPROVER,
      repositoryIds: [],
      paths: [],
      source: { kind: 'code' },
      trust: 'medium',
      status: 'archived',
      createdAt: moment(now, -120, 9, 0),
      updatedAt: moment(now, -3, 3, 0),
      uses: 1,
      lastUsedAt: moment(now, -100, 10, 0),
    },
  ];
}

/** O diário da semana: o que o cérebro aprendeu, juntou, arquivou e deixou de fora sozinho. */
function sampleBrainLog(now: Date, notes: readonly BrainNote[]): BrainEvent[] {
  const file = (id: string): BrainNoteFile => fileOf(notes.find((note) => note.id === id)!);
  const archived = file('nt-9');
  const event = (id: string, at: string, extra: Omit<BrainEvent, 'id' | 'at'>): BrainEvent => ({ id, at, ...extra });
  return [
    event('be-7', minutesAgo(now, 180), { action: 'review', by: 'judge', why: 'Discorda de uma nota em que confio mais: fica para você conferir.', noteId: 'nt-8', after: file('nt-8') }),
    event('be-6', moment(now, -1, 16, 40), { action: 'added', by: 'judge', why: 'Aprendi com a IA lendo o código.', noteId: 'nt-6', after: file('nt-6') }),
    event('be-8', moment(now, -1, 9, 30), { action: 'added', by: 'judge', why: 'Aprendi com a mensagem de Carlos Lima.', noteId: 'nt-10', after: file('nt-10') }),
    event('be-5', moment(now, -2, 10, 16), { action: 'discarded', by: 'judge', why: 'Não guardei: era coisa do dia ou do andamento da tarefa.', text: 'Hoje a homologação está mais lenta que o normal.' }),
    event('be-4', moment(now, -2, 10, 15), { action: 'added', by: 'judge', why: 'Aprendi com a mensagem de Marina Duarte.', noteId: 'nt-5', after: file('nt-5') }),
    event('be-3', moment(now, -2, 10, 15), { action: 'discarded', by: 'judge', why: 'Não guardei: tinha dado pessoal (CPF, telefone ou e-mail).' }),
    event('be-2', moment(now, -3, 3, 0), {
      action: 'archived',
      by: 'gardener',
      why: 'Ninguém usou nem confirmou em 90 dias: foi para as arquivadas.',
      noteId: 'nt-9',
      before: { ...archived, status: 'active' },
      after: archived,
    }),
    event('be-1', moment(now, -4, 11, 20), { action: 'added', by: 'judge', why: 'Aprendi com a sua mudança.', noteId: 'nt-7', after: file('nt-7') }),
  ];
}

/** Um card que chegou do Azure agora há pouco. */
const EXTRA_CARD: Partial<Record<string, (now: Date) => Partial<CardInfo>>> = {
  't-4533': (now) => ({ arrivedAt: minutesAgo(now, 25) }),
  // Cards da pessoa que ainda têm filhos abertos no Azure (dela e de outras pessoas): não fecham antes deles.
  't-3260': () => ({ openChildren: 3 }),
  // Uma história com tarefas de colegas ainda abertas dentro.
  't-5120': () => ({ openChildren: 2 }),
};

/** Uma tarefa que a IA já leu, com o que a pessoa disse sobre ela. */
const EXTRA: Partial<Record<string, (now: Date) => Partial<Task>>> = {
  // O que a IA já gastou em algumas tarefas: o "Custo por tarefa".
  't-4389': (now) => ({
    aiSpend: {
      byProvider: { copilot: 261.2 },
      byKind: {
        prevalidation: { credits: 28, runs: 1 },
        fix: { credits: 142, runs: 1 },
        review: { credits: 36, runs: 2 },
        'pull-request': { credits: 4.2, runs: 1 },
        'promotion-review': { credits: 51, runs: 1 },
      },
      firstAt: moment(now, -9, 10, 5),
      lastAt: moment(now, -6, 16, 40),
    },
  }),
  't-4521': (now) => ({
    // A Marina mudou o card hoje cedo: entrou um critério e o prazo ficou mais curto.
    cardChange: {
      since: minutesAgo(now, 70),
      at: minutesAgo(now, 70),
      before: {
        title: 'Limite do PIX por horário',
        summary: 'O cliente quer definir um valor máximo de PIX diferente para o período da noite, sem mudar o limite do dia.',
        acceptance: ['O cliente escolhe a hora de início e de fim do período da noite.', 'Um PIX acima do limite da noite é recusado com uma mensagem clara.'],
        priority: 1,
        dueOn: day(now, 4),
        state: 'Active',
      },
    },
    aiSpend: {
      byProvider: { copilot: 69 },
      byKind: { prevalidation: { credits: 22, runs: 1 }, reproduction: { credits: 47, runs: 1 } },
      byDay: { [day(now, -2)]: { credits: 22, runs: 1 }, [day(now, -1)]: { credits: 47, runs: 1 } },
      firstAt: moment(now, -2, 9, 15),
      lastAt: moment(now, -1, 14, 30),
    },
  }),
  't-5133': (now) => ({
    aiSpend: { byProvider: { copilot: 31.4 }, byKind: { prevalidation: { credits: 31.4, runs: 1 } }, byDay: { [day(now, 0)]: { credits: 31.4, runs: 1 } }, firstAt: minutesAgo(now, 38), lastAt: minutesAgo(now, 38) },
    prevalidation: {
      runId: 'pv-5133',
      status: 'done',
      startedAt: minutesAgo(now, 41),
      finishedAt: minutesAgo(now, 38),
      understanding:
        'Na lista de pedidos do Approver, incluir um filtro por centro de custo junto dos filtros que já existem, e mostrar só os pedidos do centro escolhido.',
      size: 'medium',
      sizeWhy: 'Mexe na tela e na API, sem mudança no banco de dados.',
      confidence: 'medium',
      findings: [
        {
          id: 'pv-5133-1',
          section: 'where',
          repository: 'approver-web',
          path: 'src/app/pedidos/filtros/filtros.component.ts',
          text: 'É onde ficam os filtros da lista; o novo entra aqui.',
          verdict: { kind: 'right' },
        },
        {
          id: 'pv-5133-2',
          section: 'where',
          repository: 'approver-api',
          path: 'src/Pedidos/PedidosController.cs',
          text: 'A consulta da lista precisa aceitar o centro de custo.',
        },
        {
          id: 'pv-5133-3',
          section: 'where',
          repository: 'approver-api',
          path: 'src/CentrosDeCusto',
          text: 'A lista de centros de custo vem do approver-api, em src/CentrosDeCusto.',
          verdict: {
            kind: 'wrong',
            correction: 'A lista de centros de custo vem da API de cadastro do cliente; o approver-api só recebe o código do centro escolhido.',
          },
          noteId: 'nt-1',
        },
        { id: 'pv-5133-4', section: 'changes', text: 'Adicionar o campo "Centro de custo" no componente de filtros, com a lista de centros.' },
        { id: 'pv-5133-5', section: 'changes', text: 'Mandar o código do centro na chamada da lista e filtrar na consulta do approver-api.' },
        { id: 'pv-5133-6', section: 'questions', text: 'Pode escolher mais de um centro de custo ao mesmo tempo?' },
        { id: 'pv-5133-7', section: 'questions', text: 'Quem não tem centro de custo vinculado também vê o filtro?', verdict: { kind: 'asked' } },
        {
          id: 'pv-5133-8',
          section: 'risks',
          text: 'A lista é paginada no servidor: o filtro precisa ir para a consulta, senão a contagem de páginas fica errada.',
        },
      ],
      usedNoteIds: ['nt-3'],
      similarTaskIds: ['t-4389'],
      credits: 31.4,
      model: 'auto',
      codeRead: [
        { repository: 'approver-web', branch: 'master', fetchedAt: moment(now, -1, 8, 40) },
        { repository: 'approver-api', branch: 'master', fetchedAt: moment(now, -1, 8, 40) },
      ],
    },
  }),
};

/** O card que uma tarefa do exemplo segue, no estado que a coluna dela indica. */
export function cardOf(cardId: number, stage: Task['stage']): CardInfo {
  const [state, category] = (
    {
      todo: ['New', 'proposed'],
      doing: ['Active', 'in-progress'],
      homologation: ['Em homologação', 'in-progress'],
      ready: ['Resolved', 'resolved'],
      done: ['Closed', 'completed'],
    } as const
  )[stage];
  const path = CARD_PATHS[cardId];
  return {
    url: `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${cardId}`,
    state,
    category,
    type: CARD_TYPES[cardId] ?? 'User Story',
    ...(path ? { path } : {}),
  };
}

/** Um card acima dos da pessoa no exemplo: Iniciativa, Épico, Feature. */
const above = (id: number, type: string, title: string): CardAncestor => ({
  id,
  type,
  title,
  url: `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${id}`,
});

const PIX_INITIATIVE = above(3001, 'Initiative', 'Pagamentos instantâneos 2027');
const PIX_EPIC = above(3100, 'Epic', 'PIX empresarial');
const BILLING_EPIC = above(3150, 'Epic', 'Cobrança registrada');
const PORTAL_INITIATIVE = above(3002, 'Initiative', 'Portal do cliente');
const SELF_SERVICE_EPIC = above(3300, 'Epic', 'Autoatendimento');

/**
 * As Iniciativas e os Épicos do board do exemplo, de todas as colunas (18/12):
 * os de cima das tarefas da pessoa e outros sem tarefa dela, abertos e prontos.
 */
export function sampleBoardCards(): BoardCard[] {
  const board = (card: CardAncestor, state: string, column: string, area: string, parentId?: number, closed?: true): BoardCard => ({
    ...card,
    project: 'Gestão de Demandas',
    state,
    column,
    area: `Gestão de Demandas${area ? `\\${area}` : ''}`,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(closed ? { closed } : {}),
  });
  return [
    board(PIX_INITIATIVE, 'Active', '0.4', ''),
    board(PIX_EPIC, 'Active', '0.6', 'Pagamentos', 3001),
    board(BILLING_EPIC, 'New', 'Backlog', 'Pagamentos', 3001),
    board(PORTAL_INITIATIVE, 'Active', 'Have doing', ''),
    board(SELF_SERVICE_EPIC, 'Active', '0.2', 'Approver', 3002),
    board(above(3003, 'Initiative', 'Open Finance'), 'New', 'Backlog', ''),
    board(above(3004, 'Initiative', 'Antifraude nas transferências'), 'Active', '0.0', ''),
    board(above(3005, 'Initiative', 'Novo app do lojista'), 'Active', '0.8', ''),
    board(above(3160, 'Epic', 'Boleto híbrido'), 'New', 'Backlog', 'Pagamentos', 3001),
    board(above(3430, 'Epic', 'Consentimento de dados'), 'New', 'Backlog', '', 3003),
    board(above(3420, 'Epic', 'Regras de risco em tempo real'), 'Active', '0.2', '', 3004),
    board(above(3006, 'Initiative', 'Migração do legado de cartões'), 'Done', 'Have done', '', undefined, true),
    board(above(3007, 'Initiative', 'LGPD 2026'), 'Done', 'Done', '', undefined, true),
    // As Features e as histórias de quem não é você: o board inteiro, não só o que fica acima das suas tarefas.
    board(above(3431, 'Feature', 'Tela de consentimento'), 'Active', '0.2', 'Pagamentos', 3430),
    { ...board(above(5301, 'User Story', 'Pedir o consentimento ao abrir a conta'), 'Active', 'Doing', 'Pagamentos', 3431), assignedTo: 'Marina Costa' },
    board(above(5302, 'User Story', 'Revogar o consentimento pelo app'), 'New', 'Backlog', 'Pagamentos', 3431),
    board(above(3421, 'Feature', 'Score por transação'), 'Active', '0.4', '', 3420),
    { ...board(above(5303, 'User Story', 'Calcular o score em menos de 200 ms'), 'Done', 'Done', '', 3421, true), assignedTo: 'Rafael Souza' },
    board(above(3161, 'Feature', 'Boleto com QR Code'), 'New', 'Backlog', 'Pagamentos', 3160),
    board(above(5304, 'User Story', 'Gerar o QR Code no boleto'), 'New', 'Backlog', 'Pagamentos', 3161),
    { ...board(above(5305, 'Bug', 'QR Code some na segunda via'), 'Active', 'Doing', 'Pagamentos', 3161), assignedTo: 'Rafael Souza' },
  ];
}

/** O tipo dos cards do exemplo que não são User Story. */
const CARD_TYPES: Partial<Record<number, string>> = { 3260: 'Feature', 4540: 'Bug' };

/** Onde cada card do exemplo fica na árvore do Azure: a maioria tem Iniciativa, Épico e Feature; um não tem pai. */
const CARD_PATHS: Partial<Record<number, CardAncestor[]>> = {
  4521: [PIX_INITIATIVE, PIX_EPIC, above(3210, 'Feature', 'Limites e segurança do PIX')],
  4533: [PIX_INITIATIVE, PIX_EPIC, above(3210, 'Feature', 'Limites e segurança do PIX')],
  4498: [PIX_INITIATIVE, BILLING_EPIC, above(3260, 'Feature', 'Boletos')],
  4540: [PIX_INITIATIVE, BILLING_EPIC, above(3260, 'Feature', 'Boletos')],
  3260: [PIX_INITIATIVE, BILLING_EPIC],
  4467: [PORTAL_INITIATIVE, SELF_SERVICE_EPIC, above(3310, 'Feature', 'Extratos e relatórios')],
  5133: [PORTAL_INITIATIVE, SELF_SERVICE_EPIC, above(3310, 'Feature', 'Extratos e relatórios')],
  4389: [PORTAL_INITIATIVE, SELF_SERVICE_EPIC, above(3310, 'Feature', 'Extratos e relatórios')],
  5098: [PORTAL_INITIATIVE, SELF_SERVICE_EPIC, above(3320, 'Feature', 'Acesso seguro')],
  5120: [above(3400, 'Epic', 'Aprovações'), above(3410, 'Feature', 'Fluxo de aprovação')],
};

const STANDARD_STAGES: PipelineStage[] = [
  { id: 'build', technicalName: 'Build', label: 'Compilar', kind: 'build' },
  { id: 'test', technicalName: 'UnitTests', label: 'Testar', kind: 'test' },
  { id: 'dev', technicalName: 'Deploy_DEV', label: 'Publicar em Desenvolvimento', kind: 'deploy', environment: 'dev' },
  { id: 'hml', technicalName: 'Deploy_UAT', label: 'Publicar em Homologação', kind: 'deploy', environment: 'hml' },
  { id: 'prod', technicalName: 'Deploy_PRD', label: 'Publicar em Produção', kind: 'deploy', environment: 'prod' },
];

const QUALITY_STAGE: PipelineStage = {
  id: 'quality',
  technicalName: 'SonarAnalysis',
  label: 'Analisar qualidade',
  kind: 'test',
};

let pretendAzureId = 100;

function pipeline(id: string, systemId: string, azureProject: string, stages = STANDARD_STAGES): Pipeline {
  return {
    id,
    // O "Azure" de mentira roda qualquer uma: a Subida para produção vai até o fim no protótipo.
    azureId: (pretendAzureId += 1),
    name: id,
    systemId,
    repositoryId: id,
    azureProject,
    stages,
    explanation:
      'Compila o serviço, roda os testes e publica um ambiente por vez. Você escolhe a branch e até qual etapa a execução vai.',
  };
}

function stageStates(states: Record<string, StageRunState>): Record<string, StageRunState> {
  return states;
}

function buildPending(now: Date): PendingItem[] {
  return [
    {
      id: 'pe-1',
      taskId: 't-4521',
      text: 'No aviso de limite, trocar o texto para “Limite da noite atingido”.',
      from: 'Marina Duarte',
      source: 'teams',
      createdAt: minutesAgo(now, 50),
      images: [messagePicture('Marina Duarte', '10:32', ['No aviso de limite, trocar o texto para', '“Limite da noite atingido”.'])],
    },
    {
      id: 'pe-2',
      taskId: 't-5120',
      text: 'Mostrar o total selecionado antes de aprovar.',
      from: 'Carlos Lima',
      source: 'meeting',
      createdAt: moment(now, -1, 10, 0),
    },
    {
      id: 'pe-3',
      taskId: 't-4521',
      text: 'Mostrar o horário do período da noite na tela de confirmação.',
      from: 'Marina Duarte',
      source: 'teams',
      createdAt: moment(now, -1, 15, 10),
    },
    {
      id: 'pe-4',
      taskId: 't-4467',
      text: 'Logo da empresa maior no cabeçalho do PDF.',
      from: 'Marina Duarte',
      source: 'teams',
      createdAt: moment(now, -2, 11, 0),
      images: [messagePicture('Marina Duarte', '11:00', ['Logo da empresa maior no cabeçalho do PDF.'])],
    },
    {
      id: 'pe-5',
      taskId: 't-4467',
      text: 'Trocar o nome do arquivo para extrato-mês-ano.pdf.',
      from: 'Marina Duarte',
      source: 'teams',
      createdAt: moment(now, -3, 16, 0),
      doneAt: moment(now, -2, 9, 30),
    },
  ];
}

const NOT_STARTED: Promotion = { status: 'not-started' };

function promotions(overrides: Partial<Record<EnvironmentId, Promotion>>): Record<EnvironmentId, Promotion> {
  return { dev: NOT_STARTED, hml: NOT_STARTED, prod: NOT_STARTED, ...overrides };
}

/** Uma tarefa como está escrita abaixo: os nomes das branches dela vêm da regra do app, não são escritos à mão. */
type TaskSeed = Omit<Task, 'repositories'> & { repositories: Array<Omit<Task['repositories'][number], 'branch'>> };

function buildTasks(now: Date): Task[] {
  const seeds: TaskSeed[] = [
    {
      id: 't-4521',
      cardId: 4521,
      title: 'Limite do PIX por horário',
      systemId: PORTAL,
      requestedBy: 'Marina Duarte',
      summary:
        'O cliente quer definir um valor máximo de PIX diferente para o período da noite, sem mudar o limite do dia.',
      acceptance: [
        'O cliente escolhe a hora de início e de fim do período da noite.',
        'Um PIX acima do limite da noite é recusado com uma mensagem clara.',
        'O limite do dia continua funcionando como hoje.',
      ],
      priority: 1,
      dueOn: day(now, 2),
      stage: 'doing',
      stoppedAt: {
        note: 'Validação do valor pronta. Falta subir para homologação e avisar a Marina.',
        at: minutesAgo(now, 95),
      },
      lastActivityAt: minutesAgo(now, 95),
      repositories: [
        { repositoryId: 'portal-api', unsentChanges: 0, changedFiles: 6 },
        { repositoryId: 'portal-web', unsentChanges: 0, changedFiles: 4 },
      ],
      review: {
        status: 'approved',
        at: moment(now, -1, 16, 10),
        summary: 'Revisados 10 arquivos. Nada que impeça a subida.',
        // O portal-web não diz como se testa: o aviso traz o campo para dizer, com sugestões do repositório.
        tests: [
          { repository: 'portal-api', status: 'passed', command: 'dotnet test', seconds: 48 },
          { repository: 'portal-web', status: 'not-run', reason: 'no-command' },
        ],
      },
      promotions: promotions({
        dev: { status: 'live', pullRequestId: 9871, updatedAt: moment(now, -2, 11, 30) },
        hml: { status: 'scheduled', scheduledFor: laterToday(now) },
      }),
      clientValidation: 'not-sent',
      documents: [],
      history: [
        { at: moment(now, -1, 16, 10), text: 'Revisão concluída sem pendências.' },
        { at: moment(now, -2, 11, 30), text: 'Publicado em Desenvolvimento.' },
        { at: moment(now, -6, 9, 15), text: 'Tarefa iniciada. Pasta criada com portal-api e portal-web.' },
      ],
    },
    {
      id: 't-4498',
      cardId: 4498,
      title: 'Erro ao gerar segunda via de boleto',
      systemId: PORTAL,
      requestedBy: 'Carlos Lima',
      summary: 'A segunda via de alguns boletos vencidos sai com o valor dos juros errado.',
      acceptance: [
        'A segunda via mostra o mesmo valor que o banco cobra.',
        'Boletos sem atraso continuam saindo iguais.',
      ],
      priority: 1,
      stage: 'doing',
      stoppedAt: {
        note: 'Reproduzi o erro. A causa parece ser o arredondamento dos juros por dia.',
        at: moment(now, -4, 17, 40),
      },
      lastActivityAt: moment(now, -4, 17, 40),
      repositories: [
        {
          repositoryId: 'portal-api',
          unsentChanges: 3,
          changedFiles: 5,
          freshness: { checkedAt: moment(now, 0, 8, 30), base: 'develop', behind: 3, conflicts: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs'] },
        },
      ],
      review: { status: 'none' },
      promotions: promotions({}),
      clientValidation: 'not-sent',
      mixedChanges: { count: 3, author: 'Rafael Nunes' },
      documents: [],
      // O "Enviar" parou: a procura de segredos achou uma senha e uma chave no que ia sair (só o começo de cada uma fica guardado).
      secretScan: {
        at: moment(now, 0, 9, 12),
        where: 'send',
        blocked: true,
        findings: [
          { repository: 'portal-api', file: 'src/Boletos/appsettings.Development.json', line: 14, kind: 'connection-string', preview: 'Bol3…(16)', fingerprint: '5f1c2a90' },
          { repository: 'portal-api', file: 'src/Boletos/Integracao/BancoClient.cs', line: 37, kind: 'aws-key', preview: 'AKIA…(20)', fingerprint: '9b07e4d3' },
        ],
      },
      history: [
        { at: moment(now, 0, 9, 12), text: 'Envio parado no envio da branch: possível segredo no código.' },
        { at: moment(now, -4, 17, 40), text: 'Você anotou onde parou.' },
        { at: moment(now, -4, 8, 50), text: 'Tarefa iniciada. Pasta criada com portal-api.' },
      ],
    },
    {
      id: 't-4540',
      cardId: 4540,
      title: 'Arquivo de retorno processado duas vezes',
      systemId: PORTAL,
      requestedBy: 'Equipe de conciliação',
      summary: 'Quando o banco reenvia o arquivo de retorno, os pagamentos são baixados em dobro.',
      acceptance: [
        'Um arquivo já processado é ignorado.',
        'O sistema avisa quando recebe um arquivo repetido.',
      ],
      priority: 2,
      dueOn: day(now, 5),
      stage: 'doing',
      // Esperando uma pessoa, sem card: a cobrança já foi copiada uma vez.
      waitingOn: { who: 'Rafael Souza', what: 'liberar a fila de retorno do banco em homologação', since: moment(now, -3, 9, 30), nudgedAt: moment(now, -1, 16, 0) },
      stoppedAt: { note: 'PR aprovado na develop. Falta rodar a pipeline.', at: moment(now, -1, 18, 5) },
      lastActivityAt: moment(now, -1, 18, 5),
      repositories: [
        {
          repositoryId: 'portal-conciliacao',
          unsentChanges: 0,
          changedFiles: 3,
          freshness: { checkedAt: moment(now, 0, 8, 30), base: 'develop', behind: 8, conflicts: [] },
        },
      ],
      review: {
        status: 'approved',
        at: moment(now, -1, 15, 20),
        summary: 'Revisados 3 arquivos. Sugestão de um teste a mais, já incluído.',
      },
      promotions: promotions({ dev: { status: 'waiting-pipeline', pullRequestId: 9902, updatedAt: moment(now, -1, 18, 5) } }),
      clientValidation: 'not-sent',
      documents: [],
      history: [
        { at: moment(now, -1, 18, 5), text: 'Pull Request para Desenvolvimento aprovado.' },
        { at: moment(now, -1, 15, 20), text: 'Revisão concluída sem pendências.' },
        { at: moment(now, -3, 9, 0), text: 'Tarefa iniciada. Pasta criada com portal-conciliacao.' },
      ],
    },
    {
      id: 't-5120',
      cardId: 5120,
      title: 'Aprovação em lote',
      systemId: APPROVER,
      requestedBy: 'Carlos Lima',
      summary: 'Quem aprova quer selecionar vários pedidos e aprovar todos de uma vez.',
      acceptance: [
        'É possível marcar vários pedidos e aprovar com um clique.',
        'Se um pedido falhar, os outros são aprovados e a falha é mostrada.',
      ],
      priority: 2,
      dueOn: day(now, 8),
      stage: 'doing',
      // Travada pelo time do Approver Core: o card deles é vigiado, e acabou de andar.
      waitingOn: {
        who: 'Paula Ribeiro',
        what: 'o endpoint de aprovação em lote na API do Approver Core',
        since: moment(now, -2, 10, 0),
        card: {
          id: 7310,
          project: 'Approver Core',
          type: 'User Story',
          title: 'Endpoint de aprovação em lote',
          url: 'https://dev.azure.com/empresa/Approver%20Core/_workitems/edit/7310',
          state: 'Code Review',
          category: 'in-progress',
          assignedTo: 'Paula Ribeiro',
          checkedAt: minutesAgo(now, 3),
          moved: { from: 'Active', to: 'Code Review', at: minutesAgo(now, 25) },
        },
      },
      stoppedAt: {
        note: 'Tela pronta. Falta tratar o caso de aprovar mais de 50 pedidos.',
        at: moment(now, -1, 11, 45),
      },
      lastActivityAt: moment(now, -1, 11, 45),
      repositories: [
        { repositoryId: 'approver-api', unsentChanges: 0, changedFiles: 7 },
        { repositoryId: 'approver-web', unsentChanges: 0, changedFiles: 9 },
      ],
      review: { status: 'outdated', at: moment(now, -2, 14, 0), summary: 'Revisão feita antes das últimas alterações.' },
      promotions: promotions({}),
      clientValidation: 'not-sent',
      documents: [],
      history: [
        { at: moment(now, -1, 11, 45), text: 'Novas alterações enviadas depois da revisão.' },
        { at: moment(now, -2, 14, 0), text: 'Revisão concluída sem pendências.' },
        { at: moment(now, -7, 9, 30), text: 'Tarefa iniciada. Pasta criada com approver-api e approver-web.' },
      ],
    },
    {
      id: 't-4467',
      cardId: 4467,
      title: 'Extrato em PDF',
      systemId: PORTAL,
      requestedBy: 'Marina Duarte',
      summary: 'O cliente quer baixar o extrato de pagamentos do mês em PDF, com o logotipo da empresa.',
      acceptance: [
        'O botão “Baixar PDF” aparece na tela de extrato.',
        'O PDF mostra os mesmos pagamentos da tela.',
        'O arquivo abre no celular e no computador.',
      ],
      priority: 2,
      dueOn: day(now, 3),
      stage: 'homologation',
      stoppedAt: { note: 'No ar em homologação. Esperando o retorno da Marina.', at: moment(now, -3, 15, 0) },
      lastActivityAt: moment(now, -3, 15, 0),
      repositories: [
        { repositoryId: 'portal-web', unsentChanges: 0, changedFiles: 8 },
        { repositoryId: 'portal-api', unsentChanges: 0, changedFiles: 2 },
      ],
      review: { status: 'approved', at: moment(now, -5, 10, 0), summary: 'Revisados 10 arquivos. Sem pendências.' },
      promotions: promotions({
        dev: { status: 'live', pullRequestId: 9820, updatedAt: moment(now, -5, 14, 0) },
        hml: { status: 'live', pullRequestId: 9844, updatedAt: moment(now, -3, 14, 30) },
        prod: { status: 'scheduled', scheduledFor: moment(now, 2, 10) },
      }),
      clientValidation: 'waiting',
      clientValidationSince: moment(now, -3, 15, 0),
      documents: [
        { id: 'd-4467-1', kind: 'test-script', title: 'Roteiro de teste — Extrato em PDF', updatedAt: moment(now, -3, 14, 45) },
        { id: 'd-4467-2', kind: 'client-message', title: 'Mensagem para o grupo de homologação', updatedAt: moment(now, -3, 14, 50) },
      ],
      history: [
        { at: moment(now, -3, 15, 0), text: 'Roteiro de teste enviado ao cliente.' },
        { at: moment(now, -3, 14, 30), text: 'Publicado em Homologação.' },
        { at: moment(now, -5, 14, 0), text: 'Publicado em Desenvolvimento.' },
      ],
    },
    {
      id: 't-5098',
      cardId: 5098,
      title: 'Novo layout da tela de login',
      systemId: APPROVER,
      requestedBy: 'Marina Duarte',
      summary: 'A tela de login passa a seguir o novo padrão visual da empresa.',
      acceptance: ['A tela segue o novo padrão visual.', 'O login continua funcionando como hoje.'],
      priority: 3,
      stage: 'ready',
      stoppedAt: { note: 'Cliente aprovou. Pull Request para produção aberto.', at: moment(now, -1, 9, 20) },
      lastActivityAt: moment(now, -1, 9, 20),
      repositories: [
        { repositoryId: 'approver-web', unsentChanges: 0, changedFiles: 5 },
      ],
      review: { status: 'approved', at: moment(now, -8, 10, 0), summary: 'Revisados 5 arquivos. Sem pendências.' },
      promotions: promotions({
        dev: { status: 'live', pullRequestId: 9760, updatedAt: moment(now, -8, 15, 0) },
        hml: { status: 'live', pullRequestId: 9788, updatedAt: moment(now, -6, 11, 0) },
        prod: { status: 'pr-open', pullRequestId: 9911, updatedAt: moment(now, -1, 9, 20) },
      }),
      clientValidation: 'approved',
      clientValidationSince: moment(now, -6, 11, 30),
      documents: [
        { id: 'd-5098-1', kind: 'test-script', title: 'Roteiro de teste — Tela de login', updatedAt: moment(now, -6, 11, 20) },
      ],
      history: [
        { at: moment(now, -1, 9, 20), text: 'Pull Request para Produção aberto.' },
        { at: moment(now, -2, 16, 0), text: 'Cliente aprovou o teste em homologação.' },
        { at: moment(now, -6, 11, 0), text: 'Publicado em Homologação.' },
      ],
    },
    {
      id: 't-5133',
      cardId: 5133,
      title: 'Filtro por centro de custo',
      systemId: APPROVER,
      requestedBy: 'Carlos Lima',
      summary: 'Na lista de pedidos, permitir filtrar pelo centro de custo.',
      acceptance: ['O filtro aparece junto dos outros.', 'A lista mostra só os pedidos do centro de custo escolhido.'],
      priority: 2,
      dueOn: day(now, 6),
      stage: 'todo',
      lastActivityAt: moment(now, -2, 10, 0),
      repositories: [],
      review: { status: 'none' },
      promotions: promotions({}),
      clientValidation: 'not-sent',
      documents: [],
      history: [{ at: moment(now, -2, 10, 0), text: 'Card criado a partir de um pedido de Carlos Lima.' }],
    },
    {
      id: 't-4533',
      cardId: 4533,
      title: 'Aviso de pagamento recusado',
      systemId: PORTAL,
      requestedBy: 'Marina Duarte',
      summary: 'Avisar o usuário por e-mail quando um pagamento agendado for recusado pelo banco.',
      acceptance: ['O e-mail explica o motivo da recusa.', 'O aviso sai no mesmo dia da recusa.'],
      priority: 3,
      stage: 'todo',
      lastActivityAt: moment(now, -3, 9, 0),
      repositories: [],
      review: { status: 'none' },
      promotions: promotions({}),
      clientValidation: 'not-sent',
      documents: [],
      history: [{ at: moment(now, -3, 9, 0), text: 'Card criado a partir de um pedido de Marina Duarte.' }],
    },
    {
      id: 't-4412',
      cardId: 4412,
      title: 'Ajuste no cálculo de juros',
      systemId: PORTAL,
      requestedBy: 'Carlos Lima',
      summary: 'Os juros de pagamentos em atraso passam a ser calculados por dia corrido.',
      acceptance: ['O valor bate com a planilha do financeiro.'],
      priority: 2,
      stage: 'done',
      lastActivityAt: moment(now, -5, 16, 0),
      repositories: [
        { repositoryId: 'portal-api', unsentChanges: 0, changedFiles: 4 },
      ],
      review: { status: 'approved', at: moment(now, -12, 10, 0), summary: 'Revisados 4 arquivos. Sem pendências.' },
      promotions: promotions({
        dev: { status: 'live', pullRequestId: 9701, updatedAt: moment(now, -12, 15, 0) },
        hml: { status: 'live', pullRequestId: 9715, updatedAt: moment(now, -9, 11, 0) },
        prod: { status: 'live', pullRequestId: 9733, updatedAt: moment(now, -5, 16, 0) },
      }),
      clientValidation: 'approved',
      clientValidationSince: moment(now, -9, 12, 0),
      documents: [
        { id: 'd-4412-1', kind: 'test-script', title: 'Roteiro de teste — Cálculo de juros', updatedAt: moment(now, -9, 11, 30) },
        { id: 'd-4412-2', kind: 'database-package', title: 'Pacote de banco — nova coluna de juros', updatedAt: moment(now, -10, 9, 0) },
      ],
      history: [
        { at: moment(now, -5, 16, 0), text: 'Publicado em Produção. Card concluído.' },
        { at: moment(now, -7, 10, 0), text: 'Cliente aprovou o teste em homologação.' },
      ],
    },
    {
      id: 't-4389',
      cardId: 4389,
      title: 'Filtro por período na lista de pedidos',
      systemId: APPROVER,
      requestedBy: 'Carlos Lima',
      summary: 'Na lista de pedidos, permitir filtrar pela data do pedido.',
      acceptance: ['O filtro aparece junto dos outros.', 'A contagem de páginas considera o filtro.'],
      priority: 2,
      stage: 'done',
      lastActivityAt: moment(now, -21, 15, 0),
      stoppedAt: { note: 'O filtro foi para a consulta do approver-api, por causa da paginação.', at: moment(now, -24, 17, 30) },
      repositories: [
        { repositoryId: 'approver-web', unsentChanges: 0, changedFiles: 2 },
        { repositoryId: 'approver-api', unsentChanges: 0, changedFiles: 1 },
      ],
      review: { status: 'approved', at: moment(now, -25, 10, 0), summary: 'Revisados 3 arquivos. Sem pendências.' },
      promotions: promotions({
        dev: { status: 'live', pullRequestId: 9688, updatedAt: moment(now, -25, 15, 0) },
        hml: { status: 'live', pullRequestId: 9690, updatedAt: moment(now, -24, 11, 0) },
        prod: { status: 'live', pullRequestId: 9694, updatedAt: moment(now, -21, 15, 0) },
      }),
      clientValidation: 'approved',
      clientValidationSince: moment(now, -23, 12, 0),
      documents: [],
      history: [{ at: moment(now, -21, 15, 0), text: 'Publicado em Produção. Card concluído.' }],
    },
    // A Feature dos boletos é da pessoa: as histórias dela ficam dentro, e ela só fecha quando todas fecharem.
    {
      id: 't-3260',
      cardId: 3260,
      title: 'Boletos',
      systemId: PORTAL,
      summary: 'Segunda via e arquivo de retorno dos boletos, sem erro de valor nem baixa em dobro.',
      acceptance: [],
      priority: 2,
      stage: 'doing',
      lastActivityAt: moment(now, -1, 18, 5),
      repositories: [],
      review: { status: 'none' },
      promotions: promotions({}),
      clientValidation: 'not-sent',
      documents: [],
      history: [],
    },
  ];

  return seeds.map((seed) => {
    const branch = taskBranchName(seed.cardId, seed.title);
    const task: Task = { ...seed, repositories: seed.repositories.map((entry) => ({ ...entry, branch })) };
    return seed.cardId === undefined ? task : { ...task, card: { ...cardOf(seed.cardId, seed.stage), ...EXTRA_CARD[seed.id]?.(now) }, ...EXTRA[seed.id]?.(now) };
  });
}

/**
 * O histórico de exemplo: para cada lugar onde uma tarefa está no ar, o pull
 * request aberto pela pessoa e, um pouco depois, a pipeline que terminou.
 */
function sampleAudit(snapshot: Snapshot): AuditEntry[] {
  const person = 'voce@empresa.com.br';
  return recoverAudit(snapshot).flatMap((landed): AuditEntry[] => {
    const opened = new Date(new Date(landed.at).getTime() - 40 * 60_000).toISOString();
    const pr = 9600 + Math.abs([...landed.id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 300);
    const links = [{ label: `PR ${pr} · ${landed.repositories?.[0] ?? ''}`, url: `https://dev.azure.com/empresa/_git/pr/${pr}` }];
    return [
      { ...landed, id: `${landed.id}-live`, how: 'azure', from: 'pipeline-running', links },
      { ...landed, id: `${landed.id}-pr`, at: opened, status: 'pr-open', from: 'not-started', how: 'person', by: person, links, approvals: undefined },
    ];
  });
}

export function buildSampleSnapshot(now: Date): Snapshot {
  const snapshot = buildSampleSnapshotWithoutAudit(now);
  const full: Snapshot = withSampleSpend({ ...snapshot, audit: sampleAudit(snapshot), team: sampleTeam(now, snapshot.repositories), boardCards: { checkedAt: minutesAgo(now, 2), cards: sampleBoardCards() }, homologNotices: sampleNotices(now), pipelineRuns: { checkedAt: minutesAgo(now, 1), runs: samplePipelineRuns(now) } }, now);
  return withSampleUsage({ ...full, alerts: sampleAlerts(full, now), doneForYou: sampleDone(full, now) }, now);
}

function buildSampleSnapshotWithoutAudit(now: Date): Snapshot {
  const done = (ids: string[]): Record<string, StageRunState> =>
    Object.fromEntries(ids.map((id): [string, StageRunState] => [id, 'done']));

  return {
    isSampleData: true,
    systems: [
      {
        id: PORTAL,
        name: 'Portal de Pagamentos MM',
        cards: { azureProject: 'Gestão de Demandas', board: 'Pagamentos' },
        code: { azureProject: 'Pagamentos MM' },
        pipelines: { azureProject: 'Pagamentos MM' },
        repositoryIds: ['portal-api', 'portal-web', 'portal-conciliacao'],
        pipelineIds: ['portal-api', 'portal-web', 'portal-conciliacao'],
        aiAllowed: true,
      },
      {
        id: APPROVER,
        name: 'Approver',
        cards: { azureProject: 'Gestão de Demandas', board: 'Approver' },
        code: { azureProject: 'Approver' },
        pipelines: { azureProject: 'Approver' },
        repositoryIds: ['approver-api', 'approver-web'],
        pipelineIds: ['approver-api', 'approver-web'],
        aiAllowed: true,
      },
    ],
    repositories: [
      repository(now, 'portal-api', 'Pagamentos MM', 'portal', 'main'),
      repository(now, 'portal-web', 'Pagamentos MM', 'portal', 'main'),
      repository(now, 'portal-conciliacao', 'Pagamentos MM', 'portal', 'main'),
      repository(now, 'approver-api', 'Approver', 'approver', 'master'),
      repository(now, 'approver-web', 'Approver', 'approver', 'master'),
      // O projeto tem repositórios que ninguém usa mais: conhecidos, fora do sistema e nunca clonados.
      ...UNUSED_PORTAL.map((id) => ({ ...repository(now, id, 'Pagamentos MM', 'portal', 'main'), localPath: '', localBranch: undefined, fetchedAt: undefined })),
    ],
    tasks: withSampleReviewFindings(buildTasks(now)),
    pending: buildPending(now),
    inbox: [
      {
        id: 'in-1',
        text: 'Oi! O relatório de pagamentos do mês está saindo sem os estornos. Consegue ver isso ainda essa semana? O financeiro fecha na sexta.',
        from: 'Marina Duarte',
        source: 'teams',
        receivedAt: minutesAgo(now, 40),
        systemId: PORTAL,
        chat: { name: 'Marina Duarte', id: '19:marina', url: 'https://teams.microsoft.com/l/chat/19%3Amarina/0' },
        // As perguntas rápidas do Copilot: urgente ficou com pouca certeza ("ainda essa semana"), então o Maestro pergunta.
        triage: {
          model: 'copilot-decision-mini',
          isRequest: { value: true, certainty: 0.97 },
          cardType: { value: 'Bug', certainty: 0.89 },
          urgent: { value: true, certainty: 0.64 },
          system: { value: PORTAL, certainty: 0.93 },
        },
        suggestion: {
          cardType: 'Bug',
          effort: 'quick',
          title: 'Relatório mensal de pagamentos não mostra os estornos',
          summary:
            'O relatório de pagamentos do mês deixa os estornos de fora. O financeiro precisa deles para fechar o mês.',
          acceptance: [
            'Os estornos do mês aparecem no relatório, cada um na sua linha.',
            'O total do relatório já desconta os estornos.',
          ],
          systemId: PORTAL,
          dueOn: day(now, 3),
        },
      },
      {
        id: 'in-2',
        text: 'Precisamos que o aprovador veja o histórico de quem já aprovou antes dele. Pode entrar na próxima sprint.',
        from: 'Carlos Lima',
        source: 'teams',
        receivedAt: moment(now, -1, 17, 20),
        systemId: APPROVER,
      },
      {
        id: 'in-3',
        text: 'Cliente pediu para exportar a lista de pagamentos pendentes em Excel.',
        from: 'Reunião de alinhamento',
        source: 'meeting',
        receivedAt: moment(now, -2, 10, 30),
      },
    ],
    pipelines: [
      pipeline('portal-api', PORTAL, 'Pagamentos MM'),
      pipeline('portal-web', PORTAL, 'Pagamentos MM'),
      pipeline('portal-conciliacao', PORTAL, 'Pagamentos MM', [
        ...STANDARD_STAGES.slice(0, 2),
        QUALITY_STAGE,
        ...STANDARD_STAGES.slice(2),
      ]),
      pipeline('approver-api', APPROVER, 'Approver'),
      pipeline('approver-web', APPROVER, 'Approver'),
      // As do time, com o fluxo longo (pacote H e N): veja ./pipelines.
      ...samplePipelinesOfTeam(),
    ],
    releases: [],
    audit: [],
    runs: [
      {
        id: 'run-5',
        pipelineId: 'portal-conciliacao',
        branch: 'homologation',
        upToStageId: 'hml',
        startedAt: minutesAgo(now, 25),
        startedBy: 'Rafael Nunes',
        status: 'running',
        stages: stageStates({ build: 'done', test: 'done', quality: 'running', dev: 'waiting', hml: 'waiting', prod: 'skipped' }),
      },
      {
        id: 'run-4',
        pipelineId: 'approver-web',
        branch: 'develop',
        upToStageId: 'dev',
        startedAt: moment(now, -1, 16, 40),
        startedBy: 'Você',
        status: 'failed',
        stages: stageStates({ build: 'done', test: 'failed', dev: 'waiting', hml: 'skipped', prod: 'skipped' }),
        taskId: 't-5120',
        failure: {
          status: 'done',
          at: moment(now, -1, 16, 52),
          step: 'npm test',
          cause: 'test',
          summary: 'O teste "aprova em lote só os pedidos selecionados" falhou: esperava 3 aprovados e vieram 5',
          suggestion: 'Em AprovacaoLote.tsx, a seleção ainda inclui os pedidos filtrados fora da tela. Confira o filtro antes de enviar a lista.',
          log: [
            '> approver-web@2.14.0 test',
            '> vitest run',
            ' ✓ src/pedidos/lista.test.tsx (12 tests)',
            ' ✗ src/aprovacao/AprovacaoLote.test.tsx > aprova em lote só os pedidos selecionados',
            "   AssertionError: expected [ 'P-101', 'P-102', 'P-103', 'P-104', 'P-105' ] to have a length of 3 but got 5",
            '    ❯ src/aprovacao/AprovacaoLote.test.tsx:48:31',
            ' Test Files  1 failed | 23 passed (24)',
            '      Tests  1 failed | 211 passed (212)',
            '##[error]Bash exited with code 1.',
          ],
        },
        // O setup dos testes imprimiu a connection string de homologação: o Maestro achou ao ler o log.
        logLeak: {
          at: moment(now, -1, 16, 52),
          step: 'npm test',
          leaks: [
            {
              line: 214,
              kind: 'connection-string',
              preview: 'Xk…(11)',
              fingerprint: '5a1c9e07',
              excerpt: 'DATABASE_URL=postgres://approver:Xk••••••••@db-hml.approver.interno:5432/approver',
            },
          ],
        },
      },
      {
        id: 'run-3',
        pipelineId: 'portal-api',
        branch: 'develop',
        upToStageId: 'dev',
        startedAt: moment(now, -2, 11, 10),
        startedBy: 'Você',
        status: 'succeeded',
        stages: stageStates({ ...done(['build', 'test', 'dev']), hml: 'skipped', prod: 'skipped' }),
        taskId: 't-4521',
      },
      {
        id: 'run-2',
        pipelineId: 'portal-web',
        branch: 'homologation',
        upToStageId: 'hml',
        startedAt: moment(now, -3, 14, 10),
        startedBy: 'Você',
        status: 'succeeded',
        stages: stageStates({ ...done(['build', 'test', 'dev', 'hml']), prod: 'skipped' }),
        taskId: 't-4467',
      },
      {
        id: 'run-1',
        pipelineId: 'portal-api',
        branch: 'main',
        upToStageId: 'prod',
        startedAt: moment(now, -5, 15, 30),
        startedBy: 'Você',
        status: 'succeeded',
        stages: stageStates(done(['build', 'test', 'dev', 'hml', 'prod'])),
        taskId: 't-4412',
      },
    ],
    reviewRequests: sampleReviewRequests(now),
    prEnvironments: samplePrEnvironments(now),
    agentActivity: [
      {
        id: 'act-5',
        agentId: 'organizer',
        at: minutesAgo(now, 38),
        summary: 'Leu o pedido da Marina e sugeriu o card “Relatório mensal de pagamentos não mostra os estornos”.',
        outcome: 'ok',
      },
      {
        id: 'act-4',
        agentId: 'code-reviewer',
        at: moment(now, -1, 16, 10),
        taskId: 't-4521',
        summary: 'Revisou 10 arquivos. Nada que impeça a subida.',
        outcome: 'ok',
      },
      {
        id: 'act-3',
        agentId: 'release-reviewer',
        at: moment(now, -1, 10, 30),
        taskId: 't-4498',
        summary: 'Encontrou 3 alterações de outra tarefa misturadas na branch.',
        outcome: 'attention',
      },
      {
        id: 'act-2',
        agentId: 'writer',
        at: moment(now, -3, 14, 45),
        taskId: 't-4467',
        summary: 'Escreveu o roteiro de teste com 7 passos e a mensagem para o cliente.',
        outcome: 'ok',
      },
      {
        id: 'act-1',
        agentId: 'pipeline-explainer',
        at: moment(now, -4, 9, 50),
        summary: 'Leu a pipeline portal-conciliacao e sugeriu nomes simples para as 6 etapas.',
        outcome: 'ok',
      },
    ],
    aiUsage: { used: 312, allowance: 1900 },
    connections: [
      { id: 'copilot', status: 'connected', account: 'voce-empresa', method: 'gh', detail: 'Plano Business', checkedAt: minutesAgo(now, 50) },
      { id: 'bedrock', status: 'disconnected', detail: '' },
      {
        id: 'azure',
        status: 'connected',
        account: 'voce@empresa.com.br',
        method: 'az',
        detail: 'dev.azure.com/empresa',
        checkedAt: minutesAgo(now, 50),
        cardsReadAt: minutesAgo(now, 5),
      },
      { id: 'calendar', status: 'connected', account: 'voce@empresa.com.br', method: 'm365', detail: '', checkedAt: minutesAgo(now, 50) },
      { id: 'folders', status: 'connected', detail: 'D:\\projetos', checkedAt: minutesAgo(now, 50) },
      { id: 'teams', status: 'disconnected', detail: '' },
      { id: 'datadog', status: 'connected', account: 'datadoghq.com · Empresa', method: 'datadog-token', detail: '38 ferramentas do MCP para os agentes', checkedAt: minutesAgo(now, 50) },
    ],
    azureProjects: [
      { name: 'Gestão de Demandas', boards: ['Pagamentos', 'Approver', 'Plataforma'], repositories: [], pipelines: [] },
      {
        name: 'Pagamentos MM',
        boards: ['Pagamentos MM'],
        repositories: ['portal-api', 'portal-web', 'portal-conciliacao', 'portal-documentos', ...UNUSED_PORTAL.filter((id) => id !== 'portal-documentos')],
        pipelines: ['portal-api', 'portal-web', 'portal-conciliacao', 'portal-rotina-noturna'],
      },
      {
        name: 'Approver',
        boards: ['Approver'],
        repositories: ['approver-api', 'approver-web'],
        pipelines: ['approver-api', 'approver-web'],
      },
      { name: 'Arquitetura de Referência', boards: [], repositories: ['modelos'], pipelines: [] },
      { name: 'Testes Internos', boards: ['Testes'], repositories: ['experimentos'], pipelines: ['experimentos'] },
      // Um projeto antigo com muitos repositórios, quase todos esquecidos: ao conectar, a pessoa escolhe quais usar.
      {
        name: 'Plataforma Legada',
        boards: ['Legado'],
        repositories: [
          'legado-api',
          'legado-web',
          'legado-batch',
          'legado-relatorios',
          'legado-poc-2019',
          'legado-poc-2020',
          'legado-scripts',
          'legado-migracao-banco',
          'legado-app-antigo',
          'legado-testes-carga',
          'legado-docs',
          'legado-infra',
        ],
        pipelines: ['legado-api', 'legado-web'],
      },
    ],
    problems: [],
    features: ALL_FEATURES,
    settings: {
      // Como no time de exemplo: um projeto do Azure só para os cards de todos os sistemas.
      cardsProject: 'Gestão de Demandas',
      // A lista do Copilot já veio (o Copilot está conectado): cada agente mostra o modelo sugerido; o do especialista em teste a pessoa trocou.
      modelCatalogs: { copilot: { fetchedAt: minutesAgo(now, 50), models: SAMPLE_COPILOT_MODELS } },
      agentModels: { copilot: { tester: { model: 'claude-sonnet-4.6', effort: 'high' } } },
      // O portal tem ambiente de teste por PR: a pipeline do time cria e apaga; o custo por hora é o que o time estimou.
      prEnvironments: {
        repos: [
          { repositoryId: 'portal-web', pipelineId: 'portal-web', hourlyCost: 0.42, urlPattern: 'https://{nome}.teste.pagamentos-mm.com.br' },
          { repositoryId: 'portal-api', pipelineId: 'portal-api', hourlyCost: 0.28, urlPattern: 'https://api-{nome}.teste.pagamentos-mm.com.br' },
        ],
        idleHours: 2,
        maxHours: 8,
        endOfDay: 19,
        monthlyCap: 50,
      },
      captureShortcut: 'Ctrl + Alt + A',
      startWithSystem: true,
      maxTasksInProgress: 3,
      tasksFolder: 'D:\\tarefas',
      automatic: false,
      followBranch: true,
      cardNotes: true,
      sound: false,
      workday: { start: '09:00', end: '18:00' },
      learnAlone: true,
      learnFromMessages: true,
      localAi: { search: true, gardener: true, voice: true },
      speechVoice: '',
      conversation: { sendAlone: true },
      releaseFreeze: { weekdays: [], monthEndDays: 0, dates: [], windows: [], periods: [] },
      releaseScheduler: { enabled: true, project: '', pool: '', mergeWaitMinutes: 60 },
      agents: {},
      consent: 1,
    },
    variables: variablesOf(
      {
        AZURE_DEVOPS_ORG: { value: 'https://dev.azure.com/empresa', source: 'connect' },
        AZURE_TENANT_ID: { value: 'a1b2c3d4-0000-4000-8000-00000000c0de', source: 'connect' },
        PASTA_REPOSITORIOS: { value: 'D:\\projetos', source: 'connect' },
        COPILOT_LIMITE_CREDITOS: { value: '40', source: 'you' },
        // O orçamento da IA no mês, para o painel de Custos.
        IA_ORCAMENTO_MES: { value: '75', source: 'you' },
        // A lista de pronto avisa no exemplo, para a demonstração subir para homologação sem marcar tudo antes.
        PRONTO_ANTES_HML: { value: 'avisar', source: 'you' },
        // O app que a TI da empresa registrou para o calendário, como a pessoa o colou.
        M365_CLIENT_ID: { value: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f', source: 'you' },
        // De onde vêm as atualizações, como a TI preencheu: o app não tem origem embutida.
        ATUALIZACOES: { value: 'github:empresa/maestro', source: 'you' },
      },
      new Set(),
    ),
    brain: sampleBrain(now),
    brainLog: sampleBrainLog(now, sampleBrain(now)),
    // Os repositórios do exemplo já foram lidos pelo Cérebro (e pela IA) há algumas horas, no commit de sempre.
    brainStudy: ['portal-api', 'portal-web', 'portal-conciliacao', 'approver-api', 'approver-web'].map((repositoryId, index) => {
      const at = new Date(now.getTime() - (2 + index) * 60 * 60 * 1000).toISOString();
      return { repositoryId, state: 'done' as const, head: SAMPLE_HEAD, at, aiAt: at, aiHead: SAMPLE_HEAD };
    }),
    // Nela há 40 minutos, desde a reunião anterior.
    focus: { taskId: 't-4521', since: minutesAgo(now, 40), how: 'branch' },
    workLog: sampleWorkLog(now),
    // Por onde as tarefas passaram: "Onde o trabalho espera" (Inteligência › Aprender).
    flowLog: sampleFlowLog(withSampleReviewFindings(buildTasks(now)), now),
    meetings: { readAt: minutesAgo(now, 4), items: sampleMeetings(now) },
  };
}

/**
 * O tempo em cada tarefa nos últimos dias: quando cada uma foi a atual. Nada
 * passa de "agora" menos os 40 minutos da tarefa atual.
 */
function sampleWorkLog(now: Date): WorkSpan[] {
  const plan: Array<[number, number, number, string]> = [
    [-4, 9, 11.5, 't-4498'],
    [-4, 13, 17.7, 't-4498'],
    [-3, 9.2, 12, 't-4540'],
    [-3, 13.5, 17, 't-5120'],
    [-2, 9, 11.5, 't-4521'],
    [-2, 14, 17.5, 't-4467'],
    [-1, 9.1, 12.2, 't-4521'],
    [-1, 13.3, 15.8, 't-3260'],
    [-1, 16, 18, 't-4540'],
    [0, 9, 10.5, 't-4498'],
    [0, 10.6, 12, 't-3260'],
    [0, 13, 15, 't-4540'],
  ];
  const limit = now.getTime() - 41 * 60_000;
  return plan.flatMap(([offset, from, to, taskId]) => {
    const at = (hours: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, Math.floor(hours), Math.round((hours % 1) * 60)).getTime();
    const start = at(from);
    const end = Math.min(at(to), limit);
    return end - start >= 5 * 60_000 ? [{ taskId, from: new Date(start).toISOString(), to: new Date(end).toISOString() }] : [];
  });
}

/** Os pull requests de colegas em que você é revisor, no exemplo: um já lido pela IA, outro esperando. */
export function sampleReviewRequests(now: Date): ReviewRequest[] {
  return [
    {
      id: 'portal-web#9821',
      pullRequestId: 9821,
      repository: 'portal-web',
      project: 'Pagamentos MM',
      title: 'Tela de comprovante com QR code',
      description: 'Mostra o QR code do PIX no comprovante e permite compartilhar.',
      author: 'Rafael Nunes',
      createdAt: moment(now, -1, 14, 10),
      url: 'https://dev.azure.com/empresa/Pagamentos%20MM/_git/portal-web/pullrequest/9821',
      source: 'feature/comprovante-qrcode',
      target: 'develop',
      vote: 'none',
      required: true,
      commit: 'a1b2c3d',
      ai: {
        status: 'done',
        at: moment(now, -1, 14, 25),
        commit: 'a1b2c3d',
        verdict: 'attention',
        summary: 'Adiciona o QR code ao comprovante e um botão de compartilhar. A mudança é pequena e segue o padrão das outras telas.',
        findings: [
          { severity: 'warning', text: 'O QR code é gerado de novo a cada render; vale guardar com useMemo.', repository: 'portal-web', path: 'src/comprovante/Comprovante.tsx', line: 58 },
          { severity: 'suggestion', text: 'Falta um teste para o botão de compartilhar quando o navegador não tem Web Share.', repository: 'portal-web', path: 'src/comprovante/Comprovante.test.tsx' },
        ],
      },
    },
    {
      id: 'approver-api#4410',
      pullRequestId: 4410,
      repository: 'approver-api',
      project: 'Approver',
      title: 'Aprovação por alçada de valor',
      author: 'Eduarda Costa',
      createdAt: minutesAgo(now, 50),
      url: 'https://dev.azure.com/empresa/Approver/_git/approver-api/pullrequest/4410',
      source: 'feature/alcada-valor',
      target: 'develop',
      vote: 'none',
      commit: 'f9e8d7c',
    },
  ];
}
