import type { Snapshot } from '../api';
import type {
  CapturedImage,
  EnvironmentId,
  PendingItem,
  Pipeline,
  PipelineStage,
  Promotion,
  RepositoryDef,
  StageRunState,
  Task,
} from '../domain';
import { taskBranchName } from '../rules/naming';
import { toLocalDateString } from '../rules/time';

/**
 * Made-up data for the prototype. Everything is dated relative to "now", so
 * the screens always look like a normal working day, whenever they are opened.
 * Names of people and projects are invented.
 */

const PORTAL = 'portal';
const APPROVER = 'approver';

function moment(now: Date, dayOffset: number, hour: number, minute = 0): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute).toISOString();
}

function minutesAgo(now: Date, minutes: number): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}

function day(now: Date, dayOffset: number): string {
  return toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset));
}

/** A time later today, so a "today" promotion is never already in the past. */
function laterToday(now: Date): string {
  const hour = Math.min(Math.max(now.getHours() + 2, 14), 23);
  return moment(now, 0, hour);
}

function repository(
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
    baseBranch,
    environmentBranches: { dev: 'develop', hml: 'homologation', prod: baseBranch },
  };
}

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

function pipeline(id: string, systemId: string, azureProject: string, stages = STANDARD_STAGES): Pipeline {
  return {
    id,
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

/**
 * A drawing that stands in for the piece of screen a message was picked from:
 * who wrote it, when, and the first lines. The real app stores a real print.
 */
function messagePicture(name: string, time: string, lines: string[]): CapturedImage {
  const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const initialsOf = name
    .split(' ')
    .map((word) => word.charAt(0))
    .slice(0, 2)
    .join('');
  const width = 560;
  const height = 64 + lines.length * 22;
  const text = lines
    .map((line, index) => `<text x="64" y="${58 + index * 22}" font-size="15" fill="#242424">${escape(line)}</text>`)
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, system-ui, sans-serif">` +
    `<rect width="${width}" height="${height}" fill="#f5f5f5"/>` +
    `<rect x="52" y="12" width="${width - 68}" height="${height - 24}" rx="6" fill="#ffffff"/>` +
    `<circle cx="28" cy="32" r="16" fill="#c7d1f5"/>` +
    `<text x="28" y="37" font-size="12" font-weight="600" text-anchor="middle" fill="#23439e">${escape(initialsOf)}</text>` +
    `<text x="64" y="34" font-size="13" font-weight="600" fill="#242424">${escape(name)}</text>` +
    `<text x="${72 + name.length * 7.4}" y="34" font-size="12" fill="#616161">${escape(time)}</text>` +
    text +
    `</svg>`;
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height };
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

/** A task as written below: its branches are named by the app's rule, not by hand. */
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
        { repositoryId: 'portal-api', unsentChanges: 3, changedFiles: 5 },
      ],
      review: { status: 'none' },
      promotions: promotions({}),
      clientValidation: 'not-sent',
      mixedChanges: { count: 3, author: 'Rafael Nunes' },
      documents: [],
      history: [
        { at: moment(now, -4, 17, 40), text: 'Você anotou onde parou.' },
        { at: moment(now, -5, 10, 5), text: 'Tarefa iniciada. Pasta criada com portal-api.' },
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
      stoppedAt: { note: 'PR aprovado na develop. Falta rodar a pipeline.', at: moment(now, -1, 18, 5) },
      lastActivityAt: moment(now, -1, 18, 5),
      repositories: [
        { repositoryId: 'portal-conciliacao', unsentChanges: 0, changedFiles: 3 },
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
  ];

  return seeds.map((seed) => {
    const branch = taskBranchName(seed.cardId, seed.title);
    return { ...seed, repositories: seed.repositories.map((entry) => ({ ...entry, branch })) };
  });
}

export function buildSampleSnapshot(now: Date): Snapshot {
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
      },
      {
        id: APPROVER,
        name: 'Approver',
        cards: { azureProject: 'Gestão de Demandas', board: 'Approver' },
        code: { azureProject: 'Approver' },
        pipelines: { azureProject: 'Approver' },
        repositoryIds: ['approver-api', 'approver-web'],
        pipelineIds: ['approver-api', 'approver-web'],
      },
    ],
    repositories: [
      repository('portal-api', 'Pagamentos MM', 'portal', 'main'),
      repository('portal-web', 'Pagamentos MM', 'portal', 'main'),
      repository('portal-conciliacao', 'Pagamentos MM', 'portal', 'main'),
      repository('approver-api', 'Approver', 'approver', 'master'),
      repository('approver-web', 'Approver', 'approver', 'master'),
    ],
    tasks: buildTasks(now),
    pending: buildPending(now),
    inbox: [
      {
        id: 'in-1',
        text: 'Oi! O relatório de pagamentos do mês está saindo sem os estornos. Consegue ver isso ainda essa semana? O financeiro fecha na sexta.',
        from: 'Marina Duarte',
        source: 'teams',
        receivedAt: minutesAgo(now, 40),
        systemId: PORTAL,
        suggestion: {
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
    ],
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
    aiUsage: { used: 46, allowance: 300 },
    connections: [
      { id: 'copilot', status: 'connected', account: 'voce@empresa.com.br', detail: 'Plano Business' },
      { id: 'azure', status: 'connected', account: 'voce@empresa.com.br', detail: 'dev.azure.com/empresa' },
      { id: 'folders', status: 'connected', detail: 'D:\\projetos' },
      { id: 'teams', status: 'manual', detail: '' },
    ],
    azureProjects: [
      { name: 'Gestão de Demandas', boards: ['Pagamentos', 'Approver', 'Plataforma'], repositories: [], pipelines: [] },
      {
        name: 'Pagamentos MM',
        boards: ['Pagamentos MM'],
        repositories: ['portal-api', 'portal-web', 'portal-conciliacao', 'portal-documentos'],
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
    ],
    problems: [],
    settings: {
      captureShortcut: 'Ctrl + Alt + A',
      pickShortcut: 'Ctrl + Alt + P',
      startWithSystem: true,
      maxTasksInProgress: 3,
      tasksFolder: 'D:\\tarefas',
    },
  };
}
