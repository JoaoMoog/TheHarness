import { taskBranchName } from '../../domain/tasks/naming';
import type { Pipeline, PipelineRun, PipelineStage, StageRunState } from '../../domain/model';
import type { AzureBuildSummary } from '../../application/ports';

/**
 * As pipelines "do time" do exemplo: muitas, com muitas etapas (o fluxo de
 * pacote H e N até produção), em três projetos, e a última execução de cada
 * uma como o Azure a diria: rodando, esperando aprovação, falhou, cancelada,
 * terminou bem e nunca rodou. É o que a tela de Pipelines mostra de uma vez.
 */

const ORG = 'https://dev.azure.com/empresa';

function stage(id: string, label: string, technicalName: string, extra: Partial<PipelineStage> = {}): PipelineStage {
  return { id, label, technicalName, kind: 'build', ...extra };
}

/** O fluxo longo: compila, publica em dev, pacote H, homologação, aprovação, pacote N, produção e as voltas. */
const LONG_STAGES: PipelineStage[] = [
  stage('monitor', 'Criar monitor', 'create_dd_monitor'),
  stage('build', 'Build', 'build_and_publish'),
  stage('dev', 'Deploy em DEV', 'deploy_dev', { kind: 'deploy', environment: 'dev' }),
  stage('open-h', 'Abrir H', 'open_h'),
  stage('validated-h', 'H validado', 'validated_h', { kind: 'test' }),
  stage('uat', 'Deploy em UAT', 'deploy_uat', { kind: 'deploy', environment: 'hml' }),
  stage('evidence', 'Evidência de testes', 'test_evidence', { kind: 'test' }),
  stage('approval', 'Aprovação', 'approval'),
  stage('open-n', 'Abrir N', 'open_n'),
  stage('validated-n', 'N validado', 'validated_n', { kind: 'test' }),
  stage('prod', 'Deploy em PROD', 'deploy_prod', { kind: 'deploy', environment: 'prod' }),
  stage('close-n', 'Fechar N', 'close_n'),
];

/** Sem o monitor: as pipelines de front e de API comuns. */
const MEDIUM_STAGES = LONG_STAGES.filter((each) => each.id !== 'monitor');

interface Seed {
  id: string;
  azureId: number;
  systemId: string;
  project: string;
  stages: PipelineStage[];
  /** A última execução: até onde foi e como está. Sem isto, nunca rodou. */
  last?: {
    minutesAgo: number;
    branch: string;
    by: string;
    /** As etapas que terminaram, em ordem; a seguinte fica no estado `then`. */
    doneUpTo: string;
    then?: StageRunState | 'approval';
    status: AzureBuildSummary['status'];
  };
  /** As execuções de antes, só para o histórico. */
  before?: Array<{ minutesAgo: number; status: AzureBuildSummary['status']; branch: string; by: string }>;
}

const SEEDS: Seed[] = [
  {
    id: 'portal-rotina-noturna',
    azureId: 301,
    systemId: 'portal',
    project: 'Pagamentos MM',
    stages: LONG_STAGES,
    last: { minutesAgo: 12, branch: 'release/2026-12', by: 'Rafael Nunes', doneUpTo: 'evidence', then: 'approval', status: 'running' },
    before: [{ minutesAgo: 60 * 26, status: 'succeeded', branch: 'release/2026-11', by: 'Rafael Nunes' }],
  },
  {
    id: 'portal-notificacoes-lambda',
    azureId: 302,
    systemId: 'portal',
    project: 'Pagamentos MM',
    stages: MEDIUM_STAGES,
    last: { minutesAgo: 47, branch: 'feature/aviso-limite', by: 'Marina Duarte', doneUpTo: 'open-h', then: 'failed', status: 'failed' },
    before: [
      { minutesAgo: 60 * 5, status: 'succeeded', branch: 'develop', by: 'Marina Duarte' },
      { minutesAgo: 60 * 30, status: 'succeeded', branch: 'develop', by: 'Você' },
    ],
  },
  { id: 'portal-relatorios', azureId: 303, systemId: 'portal', project: 'Pagamentos MM', stages: MEDIUM_STAGES },
  {
    id: 'approver-datadog',
    azureId: 311,
    systemId: 'approver',
    project: 'Approver',
    stages: LONG_STAGES,
    last: { minutesAgo: 95, branch: 'develop', by: 'Você', doneUpTo: 'dev', status: 'succeeded' },
  },
  {
    id: 'approver-proxy-api',
    azureId: 312,
    systemId: 'approver',
    project: 'Approver',
    stages: MEDIUM_STAGES,
    last: { minutesAgo: 60 * 6, branch: 'develop', by: 'Carla Mendes', doneUpTo: 'build', then: 'failed', status: 'canceled' },
  },
  { id: 'approver-front-ci', azureId: 313, systemId: 'approver', project: 'Approver', stages: MEDIUM_STAGES },
  {
    id: 'transfer-motor-api',
    azureId: 321,
    systemId: 'portal',
    project: 'Transferências',
    stages: MEDIUM_STAGES,
    last: { minutesAgo: 4, branch: 'homologation', by: 'Bruno Lima', doneUpTo: 'validated-h', then: 'running', status: 'running' },
  },
  {
    id: 'transfer-mensageria-out',
    azureId: 322,
    systemId: 'portal',
    project: 'Transferências',
    stages: LONG_STAGES,
    last: { minutesAgo: 60 * 20, branch: 'main', by: 'Bruno Lima', doneUpTo: 'close-n', status: 'succeeded' },
  },
  {
    id: 'transfer-lambda-eventos',
    azureId: 323,
    systemId: 'portal',
    project: 'Transferências',
    stages: MEDIUM_STAGES,
    last: { minutesAgo: 60 * 50, branch: 'main', by: 'Bruno Lima', doneUpTo: 'prod', then: 'failed', status: 'failed' },
  },
  { id: 'transfer-payment-api', azureId: 324, systemId: 'portal', project: 'Transferências', stages: MEDIUM_STAGES },
];

export function samplePipelinesOfTeam(): Pipeline[] {
  return SEEDS.map((seed) => ({
    id: seed.id,
    azureId: seed.azureId,
    name: seed.id,
    systemId: seed.systemId,
    repositoryId: seed.id,
    azureProject: seed.project,
    stages: seed.stages,
    explanation: 'Compila, publica em desenvolvimento e segue pelo pacote H (homologação) e pelo pacote N (produção), com a aprovação no meio.',
  }));
}

const ago = (now: Date, minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();

function stagesOf(seed: Seed): { stages: Record<string, StageRunState>; awaiting?: string } {
  const last = seed.last!;
  const upTo = seed.stages.findIndex((each) => each.id === last.doneUpTo);
  const stages: Record<string, StageRunState> = {};
  let awaiting: string | undefined;
  seed.stages.forEach((each, index) => {
    if (index <= upTo) stages[each.id] = 'done';
    else if (index === upTo + 1 && last.then) {
      if (last.then === 'approval') {
        stages[each.id] = 'waiting';
        awaiting = each.id;
      } else stages[each.id] = last.then;
    } else stages[each.id] = last.status === 'running' ? 'waiting' : 'skipped';
  });
  return { stages, ...(awaiting ? { awaiting } : {}) };
}

/** As execuções das pipelines do time, como a leitura do Azure as deixaria no retrato. */
export function samplePipelineRuns(now: Date): PipelineRun[] {
  const runs: PipelineRun[] = [];
  for (const seed of SEEDS) {
    if (!seed.last) continue;
    const { stages, awaiting } = stagesOf(seed);
    const id = seed.azureId * 100;
    runs.push({
      id: `az-run-${id}`,
      pipelineId: seed.id,
      branch: seed.last.branch,
      upToStageId: '',
      startedAt: ago(now, seed.last.minutesAgo),
      startedBy: seed.last.by,
      status: seed.last.status === 'canceled' ? 'failed' : seed.last.status,
      stages,
      azureRunId: id,
      number: `${now.toISOString().slice(0, 10).replace(/-/g, '')}.${(seed.azureId % 10) + 1}`,
      url: `${ORG}/${encodeURIComponent(seed.project)}/_build/results?buildId=${id}`,
      ...(seed.last.status === 'canceled' ? { canceled: true as const } : {}),
      ...(awaiting ? { awaitingApproval: awaiting } : {}),
    });
    (seed.before ?? []).forEach((older, index) => {
      const olderId = id - index - 1;
      runs.push({
        id: `az-run-${olderId}`,
        pipelineId: seed.id,
        branch: older.branch,
        upToStageId: '',
        startedAt: ago(now, older.minutesAgo),
        startedBy: older.by,
        status: older.status === 'canceled' ? 'failed' : older.status,
        stages: {},
        azureRunId: olderId,
        url: `${ORG}/${encodeURIComponent(seed.project)}/_build/results?buildId=${olderId}`,
      });
    });
  }
  // Rodadas da própria pessoa direto no Azure, fora do Maestro: uma na branch da
  // tarefa (o caminho do card a acha pela branch) e outra numa branch sem card.
  const org = `${ORG}/${encodeURIComponent('Pagamentos MM')}/_build/results?buildId=`;
  runs.push(
    { id: 'az-run-40101', pipelineId: 'portal-api', branch: taskBranchName(4521, 'Limite do PIX por horário'), upToStageId: '', startedAt: ago(now, 60 * 22), startedBy: 'Você', status: 'succeeded', stages: {}, azureRunId: 40101, url: `${org}40101` },
    { id: 'az-run-40102', pipelineId: 'portal-web', branch: 'fix/filtro-do-extrato', upToStageId: '', startedAt: ago(now, 60 * 24 * 4), startedBy: 'Você', status: 'succeeded', stages: {}, azureRunId: 40102, url: `${org}40102` },
  );
  return runs;
}

/** O que o Azure de mentira diz da lista de execuções (a mesma do retrato, no formato da lista). */
export function sampleBuildSummaries(now: Date, project: string, pipelineIds: readonly number[]): AzureBuildSummary[] {
  const byAzure = new Map(SEEDS.map((seed) => [seed.id, seed]));
  return samplePipelineRuns(now).flatMap((run) => {
    const seed = byAzure.get(run.pipelineId);
    if (!seed || seed.project !== project || !pipelineIds.includes(seed.azureId)) return [];
    return [
      {
        id: run.azureRunId!,
        pipelineId: seed.azureId,
        status: run.canceled ? 'canceled' : run.status,
        branch: run.branch,
        startedAt: run.startedAt,
        by: run.startedBy,
        url: run.url!,
        ...(run.number ? { number: run.number } : {}),
      } satisfies AzureBuildSummary,
    ];
  });
}
