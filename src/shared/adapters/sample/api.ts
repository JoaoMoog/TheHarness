import { allCardsActions } from '../../application/tasks/all-cards';
import { solveActions } from '../../application/ai/agent-solve';
import { withSampleMessyBoard } from './messy-board';
import { withSampleLocalTask } from './local-tasks';
import type { CardPreview, MaestroApi, PromoteInput, RunPipelineInput, Snapshot } from '../../contracts/api';
import type { AgentActivity, AgentId, PipelineRun, Promotion, PromotionReview, Task } from '../../domain/model';
import { autoActions } from '../../application/tasks/auto';
import { reviewRequestActions } from '../../application/review/review-requests';
import { explainActions } from '../../application/review/explain';
import { newsActions } from '../../application/tasks/news';
import { freshnessActions } from '../../application/tasks/freshness';
import { teamActions } from '../../application/delivery/team';
import { pipelineHistoryActions } from '../../application/delivery/pipeline-history';
import { resolveLogLeak } from '../../domain/delivery/log-secrets';
import { noticeForTask } from '../../domain/delivery/homolog-notice';
import { riskActions } from '../../application/delivery/risk';
import { releaseContentsActions } from '../../application/delivery/release-contents';
import { taskCommitsActions } from '../../application/tasks/task-commits';
import { trailActions } from '../../application/tasks/trail';
import { pilotActions } from '../../application/tasks/pilot';
import { startActions } from '../../application/tasks/start';
import { codeReviewActions } from '../../application/review/code-review';
import { agentActions } from '../../application/ai/agents';
import { autopilotActions } from '../../application/ai/autopilot';
import { flowActions } from '../../application/ai/flows';
import { esteiraActions } from '../../application/ai/esteira';
import { resumeActions } from '../../application/ai/resume';
import { promotionActions } from '../../application/delivery/promotion';
import { rehearsalActions } from '../../application/delivery/rehearsal';
import { branchHealthActions } from '../../application/delivery/branch-health';
import { queueAhead } from '../../domain/delivery/rehearsal';
import { releaseActions } from '../../application/delivery/release';
import { RELEASE_ACTIVE } from '../../domain/delivery/release';
import { boardActions } from '../../application/tasks/board';
import { withDismissed } from '../../domain/control/room';
import { cardWritingActions } from '../../application/tasks/card-writing';
import { myDayActions } from '../../application/tasks/my-day';
import { planningActions } from '../../application/parallel/planning';
import { spokenCardsActions } from '../../application/tasks/spoken-cards';
import { cardResearchActions } from '../../application/tasks/card-research';
import { cardsAheadActions } from '../../application/tasks/cards-ahead';
import { dossierActions } from '../../application/tasks/dossier';
import { securityActions } from '../../application/quality/security';
import { qualityActions } from '../../application/quality/quality';
import { peopleActions } from '../../application/people/people';
import { chatActions } from '../../application/chat/chat';
import { reorganizeActions, reorganizeWriters } from '../../application/tasks/reorganize';
import { habitsActions } from '../../application/habits/habits';
import { withSampleDeliveries } from './deliveries';
import { withSampleVolume } from './volume';
import { specActions } from '../../application/ai/spec';
import { decisionActions } from '../../application/ai/decisions';
import { compareActions } from '../../application/ai/compare';
import { agentsMdActions } from '../../application/brain/agents-md';
import { vscodeAgentsActions } from '../../application/ai/vscode-agents';
import { codeSessionsActions } from '../../application/ai/code-sessions';
import { premortemActions } from '../../application/delivery/premortem';
import { runbookActions } from '../../application/delivery/runbook';
import { dbPackageActions } from '../../application/delivery/db-package';
import { hotspotsActions } from '../../application/delivery/hotspots';
import { forecastActions } from '../../application/tasks/forecast';
import { withPremortemWatch } from '../../domain/delivery/premortem';
import { sampleTimeline } from './timeline';
import { learningActions } from '../../application/learning/learning';
import { localAiActions, localAiRound } from '../../application/ai/local-ai';
import { voiceActions } from '../../application/checkin/voice';
import { cardActions } from '../../application/tasks/cards';
import { cardPreviewOf } from '../../domain/tasks/cards';
import { teamsActions } from '../../application/tasks/teams';
import { homologGroupActions } from '../../application/delivery/homolog-group';
import { followUpActions } from '../../application/tasks/follow-up';
import { threadActions } from '../../application/control/thread';
import { sampleMailMessages, sampleTeamsMessages } from './teams';
import { connectedActions } from '../../application/connections/connected';
import { repositoryBranches } from '../../application/connections/branches';
import { setSecretPresence } from '../../domain/connections/connected-state';
import { withAudit } from '../../domain/delivery/audit';
import { withRoomAlerts } from '../../domain/control/alerts';
import { inboxActions } from '../../application/control/inbox';
import { featuresOf } from '../../domain/connections/features';
import type { FeatureId } from '../../domain/connections/features';
import { advanceRun, environmentReached, initialStageStates } from '../../domain/delivery/pipeline';
import { focusTask } from '../../domain/tasks/focus-state';
import { withWorkLog } from '../../domain/tasks/work-log';
import { withFlowLog } from '../../domain/tasks/flow-time';
import { withDidLog } from '../../domain/habits/recipes';
import { setCardsProject } from '../../domain/connections/cards-project';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext, Changed } from '../../domain/tasks/transitions';
import { PRETEND_LOCAL_AI, createFakeServices, memoryImageStore } from './fake-services';
import { buildSampleSnapshot, cardOf } from './snapshot';
import { t } from '../../presentation/textos';
import { dayAndTime } from '../../presentation/format/dates';
import { studyActions } from '../../application/brain/study';
import { incidentActions } from '../../application/delivery/incidents';
import { warRoomActions } from '../../application/delivery/war-room';
import { hotfixActions } from '../../application/delivery/hotfix';
import { dbRevertActions } from '../../application/delivery/db-revert';
import { awsCostActions } from '../../application/delivery/aws-cost';
import { prEnvironmentsActions } from '../../application/delivery/pr-environments';
import { datadogActions } from '../../application/delivery/datadog';
import { databaseActions, withDatabasePassword } from '../../application/databases/databases';
import { bringBack } from '../../domain/tasks/archive';
import { cloudCheckActions } from '../../application/cloudformation/cloud-check';
import { SAMPLE_DBEAVER, sampleDatabaseLog, sampleDatabases } from './databases';
import { databasePasswordName } from '../../domain/databases/model';
import { servicesHealth } from '../../domain/delivery/datadog';
import { dependencyActions } from '../../application/delivery/dependencies';
import { estimateActions } from '../../application/tasks/estimates';
import { appActions } from '../../application/app/app-actions';
import { proofActions } from '../../application/proof/proof';
import type { ProofActions } from '../../application/proof/proof';
import { watchServices } from '../../application/proof/watched-services';
import { sampleProof } from './proof';
import { SAMPLE_DATADOG_ERRORS, SAMPLE_DATADOG_ERRORS_BEFORE, pretendAwsCost, sampleAwsCost, sampleDatadogMonitors, sampleDependencies, sampleIncidents } from './production';

/** O exemplo pode fazer tudo: o que ele mostra só depende do que está conectado nele. */
const EVERYTHING = new Proxy({} as Record<FeatureId, boolean>, { get: () => true });

export interface SampleApiOptions {
  now?: () => Date;
  /** Quanto tempo leva o trabalho de mentira. Os testes põem estes valores em zero. */
  agentDelayMs?: number;
  stageDelayMs?: number;
  /** A versão do app: com ela, o exemplo finge que há uma versão nova para baixar. */
  appVersion?: string;
  /** Um exemplo a mais (`?cenario=` no endereço): "entregas" traz Subidas no ar e o que a pessoa fez depois de cada uma; "volume", a Sala de um time grande; "sem-card", uma tarefa que ficou só no Maestro; "board", o board desatualizado para o "Reorganizar"; "rascunhos", os rascunhos de card prontos em "Para aprovar". */
  scenario?: string | null;
}

/** O primeiro dia do mês que vem, quando a cota do Copilot renova. */
const firstOfNextMonth = (now: Date): string => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
/** "0.20.0" vira "0.21.0": a versão de mentira do exemplo. */
const nextMinor = (version: string): string => {
  const [major = 0, minor = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  return `${major}.${minor + 1}.0`;
};

/**
 * Responde ao contrato do app a partir da memória, para o protótipo reagir aos
 * cliques do jeito que o app de verdade vai reagir: nada aqui chega ao Azure, ao
 * git ou à IA.
 *
 * O que uma pessoa faz com os próprios dados passa por `domain/tasks/transitions`, as
 * mesmas funções que o app de verdade usa. O que precisaria do mundo lá fora (um
 * número de card, uma revisão, uma pipeline) é de mentira aqui.
 */
/** A revisão da IA do exemplo: pontos de atenção, nada que segure a subida. */
function sampleReview(at: string): PromotionReview {
  return {
    runId: `rv-${at}`,
    status: 'done',
    startedAt: at,
    finishedAt: at,
    verdict: 'attention',
    summary: 'A mudança faz o que a tarefa pede: a conferência do valor passou a considerar o desconto. Vale cobrir o caso do desconto maior que o valor.',
    findings: [
      { severity: 'warning', repository: 'portal-api', path: 'src/Pedidos/Validacao.cs', line: 48, text: 'Um desconto maior que o valor deixa o total negativo e passa pela conferência.' },
      { severity: 'suggestion', repository: 'portal-api', path: 'tests/Pedidos/ValidacaoTests.cs', text: 'Um teste para o desconto igual ao valor do pedido.' },
    ],
    changedFiles: 2,
    credits: 2.4,
    model: 'anthropic.claude-opus-5-5',
  };
}

export function createSampleApi(options: SampleApiOptions = {}): MaestroApi {
  const now = options.now ?? (() => new Date());
  const agentDelayMs = options.agentDelayMs ?? 1400;
  const stageDelayMs = options.stageDelayMs ?? 1600;

  let snapshot: Snapshot =
    options.scenario === 'entregas'
      ? withSampleDeliveries(buildSampleSnapshot(now()), now())
      : options.scenario === 'volume'
        ? withSampleVolume(buildSampleSnapshot(now()), now())
        : options.scenario === 'sem-card'
          ? withSampleLocalTask(buildSampleSnapshot(now()), now())
          : options.scenario === 'board'
            ? withSampleMessyBoard(buildSampleSnapshot(now()), now())
            : buildSampleSnapshot(now());
  let sequence = 0;
  const listeners = new Set<() => void>();

  const nextId = (prefix: string): string => `${prefix}-new-${++sequence}`;
  const stamp = (): string => now().toISOString();
  const minutesBefore = (at: Date, minutes: number): string => new Date(at.getTime() - minutes * 60_000).toISOString();
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  // Definida mais abaixo (depende dos agentes); a esteira anda a cada mudança.
  let esteira: ReturnType<typeof esteiraActions> | undefined;
  function update(patch: Partial<Snapshot>): void {
    const before = snapshot;
    // "Pôr à prova" é dono do próprio estado, como no app.
    const proofNow = proof?.current();
    const next = { ...snapshot, ...patch, ...(proofNow !== undefined ? { proof: proofNow } : {}) };
    // O histórico se escreve sozinho, como no app: cada mudança de uma subida vira um registro.
    snapshot = withAudit(before, patch.connections ? { ...next, features: featuresOf(next.connections, EVERYTHING) } : next, context());
    // Um alerta que aparece na Sala pela primeira vez vai para a caixa de avisos, e o tempo em cada tarefa, como no app.
    snapshot = withDidLog(before, withFlowLog(before, withWorkLog(before, withRoomAlerts(before, snapshot, context()), context().now), context().now), context().now);
    // Os sinais do pré-mortem das Subidas vigiadas, como no app.
    snapshot = withPremortemWatch(snapshot, context());
    // A esteira anda quando algo muda nas tarefas, nas execuções ou nos pedidos, como no app.
    if (snapshot.tasks !== before.tasks || snapshot.runs !== before.runs || snapshot.chatRequests !== before.chatRequests) queueMicrotask(() => void esteira?.tick());
    // Aqui, o que o organizador escreve também aparece na tela Agentes.
    if (snapshot.tasks !== before.tasks) {
      const known = new Set(before.tasks.map((task) => task.id));
      const written = snapshot.tasks.filter((task) => !known.has(task.id) && task.origin?.draftBy === 'ai');
      if (written.length > 0) snapshot = { ...snapshot, agentActivity: [...written.map(organizerDid), ...snapshot.agentActivity] };
    }
    for (const listener of listeners) listener();
    // Ligado, ou uma conexão voltou: o que espera na fila do Automático pode seguir.
    if (snapshot.settings.automatic !== before.settings.automatic || snapshot.features.organize !== before.features.organize) {
      queueMicrotask(() => automatic.kick());
    }
  }

  const context = (): ChangeContext => ({ now: stamp(), newId: nextId });

  // Conectar, pré-validação, segundo cérebro e Automático rodam o mesmo código do app de verdade, com o lado de fora de mentira.
  // "experimentos" (Testes Internos) não está no computador: dá para ver o "Clonar".
  const fakes = createFakeServices({ delayMs: options.agentDelayMs ?? 900, projects: () => snapshot.azureProjects,
    notCloned: ['experimentos', 'portal-legado-asp', 'portal-poc-2019', 'portal-scripts-antigos', 'portal-documentos'],
    awsWay: () => snapshot.variables.find((each) => each.name === 'AWS_ENTRADA')?.value,
    // As conversas do Teams de mentira: as mesmas mensagens, fixas desde a primeira vez que alguém pergunta.
    teamsMessages: () => (teamsSample ??= sampleTeamsMessages(new Date(stamp()))),
    // E os e-mails do Outlook de mentira, que chegam junto (18/12).
    mailMessages: () => (mailSample ??= sampleMailMessages(new Date(stamp()))),
    // Os avisos de conexão do exemplo: a cota do Copilot perto do fim, um pool com agente desligado e fila,
    // e um pool todo desligado sem ninguém esperando (só informação, sem aviso).
    copilotQuota: { remainingPercent: 14, resetAt: firstOfNextMonth(now()), unlimited: false, overageAllowed: false },
    agentPools: [
      { name: 'agentes-windows', online: 1, offline: 2, waiting: 3 },
      { name: 'linux-docker', online: 2, offline: 0 },
      { name: 'build-legado', online: 0, offline: 2, waiting: 0 },
    ],
    ...(options.appVersion ? { newerVersion: nextMinor(options.appVersion) } : {}),
    // Os agentes do VS Code do exemplo: o Copilot esperando um ok no card 4521.
    vscodeAgents: true,
    // As sessões do Copilot no VS Code do exemplo, pelo relógio do exemplo.
    codeSessions: () => now(),
    volume: options.scenario === 'volume',
  });
  // A AWS de mentira só tem o Cost Explorer: os alarmes do exemplo já vêm prontos (sampleIncidents).
  // Vigiados como no app: o exemplo também mostra o que já rodou e segura o que o ensaio segura.
  let proof: ProofActions | undefined;
  proof = proofActions({ read: () => snapshot, write: (next) => update(next), context, services: () => services });
  const services = watchServices({ ...fakes, images: memoryImageStore(), health: pretendAwsCost(() => new Date(stamp()), (options.agentDelayMs ?? 900) * 0.5) }, proof.hooks);
  let teamsSample: ReturnType<typeof sampleTeamsMessages> | undefined;
  let mailSample: ReturnType<typeof sampleMailMessages> | undefined;
  const { dispose: _stop, ...connected } = connectedActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    progressEveryMs: 0,
  });
  const automatic = autoActions({ read: () => snapshot, write: (next) => update(next), context, services, connected });
  // Parado e prazos e o modo foco, como no app: o card de outro time vem do Azure de mentira.
  const followUp = followUpActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // "O fio": uma coisa por vez, trocar de tarefa sem perder onde parou, as tarefas de hoje.
  const thread = threadActions({ read: () => snapshot, write: (next) => update(next), context, services, sendToCards: () => sendToCards() });
  // O grupo de homologação, como no app: o post vai para o Teams de mentira, e quem testa responde um pouco depois.
  const homolog = homologGroupActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    writeTestPlan: (taskId) => agents.beginTestPlan(taskId).done,
    recordConsent: (input) => release.recordConsent(input),
  });
  // O agente do Teams, como no app: as mensagens de mentira viram pedidos.
  const teams = teamsActions({
    homolog,
    // O piloto do card: a resposta que a tarefa esperava e o recado sobre um card que já existe.
    pilot: { received: (batch) => pilot.teamsReceived(batch), followUp: (taskId, batch) => pilot.followUp(taskId, batch) },
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    received: (inboxId) => automatic.received(inboxId),
    createCard: (taskId) => cards.createCard(taskId),
  });
  // Os cards chegam do mesmo jeito que no app, vindos do Azure de mentira.
  const cards = cardActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    arrived: (taskIds) => automatic.cardsArrived(taskIds),
    // O exemplo não guarda nada no disco.
    kept: async () => undefined,
  });

  // A IA local, de mentira: os arquivos dela e o "Testar" se comportam como no app.
  const localAi = localAiActions({ read: () => snapshot, write: (next) => update(next), services });
  // O Cérebro lendo os projetos: o exemplo começa com todos já lidos; "Ler de novo" lê como no app.
  const study = studyActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // Conhecida desde o começo: nada muda o retrato até alguma coisa acontecer.
  // Os alarmes de produção e as bibliotecas de cada repositório também: o exemplo abre com eles já vistos.
  snapshot = {
    ...snapshot,
    localAi: PRETEND_LOCAL_AI,
    incidents: sampleIncidents(now()),
    awsCost: sampleAwsCost(now()),
    dependencies: sampleDependencies(now(), snapshot.repositories),
    // Os serviços no Datadog, já lidos: o exemplo abre com a Sala mostrando a saúde deles.
    datadog: {
      readAt: minutesBefore(now(), 2),
      site: 'datadoghq.com',
      env: 'prod',
      services: servicesHealth({ monitors: sampleDatadogMonitors(now()), errors: SAMPLE_DATADOG_ERRORS, errorsBefore: SAMPLE_DATADOG_ERRORS_BEFORE }),
      logs: 'ok',
    },
    // Os bancos de dados: um de homologação liberado para os agentes, um de produção e um trazido do DBeaver.
    databases: sampleDatabases(now()),
    databaseLog: sampleDatabaseLog(now()),
    // Pôr à prova: o que já rodou, o ensaio do Teams ligado e um post segurado.
    proof: sampleProof(now()),
  };
  // "Ler agora" no Datadog: o mesmo código do app, com o Datadog de mentira.
  const datadog = datadogActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // Os bancos de dados, com o banco de mentira: o mesmo código do app.
  const databases = databaseActions({ read: () => snapshot, write: (next) => update(next), context, services });

  // O card de mentira recebe as mesmas escritas que um de verdade: o estado, as horas e o "onde parei".
  const board = boardActions({ read: () => snapshot, write: (next) => update(next), context, services, kept: async () => undefined });
  // "Validar com IA" e "Pode iniciar", com a IA, o Git e o Azure de mentira.
  const agents = agentActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // "Conferir CloudFormation": o mesmo código do app, com a IA e a AWS de mentira.
  const cloud = cloudCheckActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // "Deixar os agentes fazerem": o mesmo fluxo do app, com a IA de mentira.
  const flows = flowActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    begin: {
      prevalidator: (taskId) => connected.beginPrevalidation(taskId),
      reproducer: (taskId) => agents.beginReproduction(taskId),
      fixer: (taskId, run) => agents.beginFix(taskId, { draft: true, ...(run.kind === 'bug' ? { why: 'bug' as const } : {}) }),
      tester: (taskId) => agents.beginTestPlan(taskId),
      cloudformation: (taskId) => cloud.beginCloudCheck(taskId),
    },
    stop: (taskId, agent) =>
      agent === 'prevalidator'
        ? connected.cancelPrevalidation(taskId)
        : agent === 'cloudformation'
          ? cloud.stopCloudCheck(taskId)
          : agents.stopAgentWork(taskId, agent === 'reproducer' ? 'reproduction' : agent === 'tester' ? 'testPlan' : 'fix'),
  });
  // "Resolver com o agente": a branch e a pendência antes de começar, e o fluxo a partir dela.
  const solve = solveActions({ read: () => snapshot, write: (next) => update(next), context, runAgentFlow: flows.runAgentFlow });
  // O que parou quando o app fechou: "Retomar" e "Deixar assim" no Agora.
  const resume = resumeActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    begin: {
      flow: (taskId) => flows.continueAgentFlow(taskId),
      prevalidation: (taskId) => connected.beginPrevalidation(taskId),
      reproduction: (taskId) => agents.beginReproduction(taskId),
      fix: (taskId, options) => agents.beginFix(taskId, options),
      testPlan: (taskId) => agents.beginTestPlan(taskId),
      cloudCheck: (taskId, ask) => cloud.beginCloudCheck(taskId, ask),
      dataAnalysis: (taskId, ask) => databases.beginAnalysis(taskId, ask),
    },
  });
  const sendToCards = (): void => void board.send();
  const cardWriting = cardWritingActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const myDay = myDayActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // Avisar quem pediu, o roteiro da demo, a wiki e as perguntas ao histórico: o mesmo código do app, com a IA e o Azure de mentira.
  // Fatiar o card grande, o plano da semana e o primeiro dia de quem chega.
  const planning = planningActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // "Criar card falando": a fala vira rascunho de cards; só o "Criar" da pessoa escreve no Azure.
  const spokenCards = spokenCardsActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    async addRequest(text, systemId) {
      const item = apply(change.addInboxItem(snapshot, { text, source: 'conversation', ...(systemId ? { systemId } : {}) }, context()));
      automatic.received(item.id);
      return item;
    },
    refreshCards: () => cards.refreshCards().finally(sendToCards),
    linkCard: (taskId, cardId) => cards.linkCard(taskId, cardId),
    history: () => estimates.history(),
  });
  // A busca do agente no modal de criar card, com os serviços de mentira.
  const research = cardResearchActions({ read: () => snapshot, write: (next) => update(next), context, services, history: () => estimates.history() });
  const prEnv = prEnvironmentsActions({ read: () => snapshot, write: (next) => update(next), context, services });
  /** A pipeline de mentira termina na segunda conferida: confere até o ambiente parar num lugar. */
  async function pumpPrEnvironments(): Promise<void> {
    for (let round = 0; round < 4 && (snapshot.prEnvironments ?? []).some((env) => env.status === 'creating' || env.status === 'stopping'); round += 1) {
      await wait(stageDelayMs / 2);
      await prEnv.tick();
    }
  }
  const people = peopleActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // Aprender: o mesmo código do app.
  const learning = learningActions({ read: () => snapshot, write: (next) => update(next), context });
  // A Subida para produção roda o mesmo código do app: o Git e o Azure é que são de mentira.
  const rehearsals = rehearsalActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const branchHealth = branchHealthActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const { refreshRun, retryFlakyRun } = promotionActions({ read: () => snapshot, write: (next) => update(next), context, services, failureExplained: (runId) => void agents.fixBrokenBuild(runId) });
  // A esteira: o mesmo código do app, com a IA, o Git, a dev e as pipelines de mentira.
  const lanes = esteiraActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    beginPlan: (taskId) => connected.beginPrevalidation(taskId),
    beginCode: (taskId) => agents.beginFix(taskId, { hold: true, draft: true }),
    stopWork: (taskId, station) => (station === 'plan' ? connected.cancelPrevalidation(taskId) : agents.stopAgentWork(taskId, 'fix')),
    sendHeldFix: (taskId) => agents.sendHeldFix(taskId),
    runPipeline: (input) => runPipelineHere(input),
  });
  esteira = lanes;
  // Os pull requests para revisar: "Revisar com a IA" roda o mesmo código do app, com o Git e a IA de mentira.
  const reviewRequests = reviewRequestActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const explanations = explainActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const news = newsActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const freshness = freshnessActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const team = teamActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const pipelineHistory = pipelineHistoryActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const risk = riskActions({ read: () => snapshot, services });
  // A especificação, o pré-mortem, os arquivos quentes e a previsão: o mesmo código do app, com o Git, o Azure e a IA de mentira.
  const spec = specActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const premortem = premortemActions({ read: () => snapshot, write: (next) => update(next), context, services, assessRisk: (input) => risk.assessRisk(input) });
  const runbook = runbookActions({ read: () => snapshot, write: (next) => update(next), context, services, assessRisk: (input) => risk.assessRisk(input) });
  const dbPackage = dbPackageActions({ read: () => snapshot, services, now: () => context().now });
  const hotspots = hotspotsActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const forecast = forecastActions({ read: () => snapshot, context, services });
  const decisions = decisionActions({ read: () => snapshot, services });
  const compare = compareActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const agentsMd = agentsMdActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const vscode = vscodeAgentsActions({ read: () => snapshot, write: (next) => update(next), services });
  vscode.start();
  const contents = releaseContentsActions({ read: () => snapshot, services, now: () => context().now });
  const commits = taskCommitsActions({ read: () => snapshot, services, now: () => context().now });
  const trail = trailActions({ read: () => snapshot, write: (next) => update(next), context, services, taskCommits: (taskId) => commits.taskCommits(taskId) });
  const start = startActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // Qualidade antes da homologação: critérios em testes, quem é afetado, o tamanho do PR e a lista de pronto.
  const quality = qualityActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // Depois da revisão antes do PR, a mudança é conferida (tamanho e quem é afetado): só Git e Cérebro.
  const codeReview = codeReviewActions({ read: () => snapshot, write: (next) => update(next), context, services, reviewed: (taskId) => void quality.checkChange(taskId).catch(() => undefined) });
  const release = releaseActions({ read: () => snapshot, write: (next) => update(next), context, services, refreshRun });
  // Os agentes automáticos: os botões deles ("Usar a resolução da IA", "Responder no card") rodam o código do app.
  const inbox = inboxActions({ read: () => snapshot, write: (next) => update(next), context, services, undoTask: (taskId) => automatic.undoTask(taskId), sendToCards });
  const autopilot = autopilotActions({ read: () => snapshot, write: (next) => update(next), context, services, agents, freshness, sendToCards });
  // Erro em produção vira card, a estimativa pelo histórico e o agente de dependências: o mesmo código do app.
  const incidents = incidentActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    createCard: (taskId) => cards.createCard(taskId),
    runBugFlow: (taskId) => flows.runAgentFlow(taskId, 'bug'),
  });
  // "Reorganizar o board": o Maestro como PO; as mudanças viram pedidos "Para aprovar" e só o ok da pessoa as aplica.
  // "Todo o board" (Tarefas): ler os cards de todo mundo e pôr responsável, só pelo "Confirmar" da pessoa.
  const allCardsApi = allCardsActions({ read: () => snapshot, services, refreshCards: () => cards.refreshCards() });
  const reorganizeHost = {
    read: () => snapshot,
    write: (next: Snapshot) => update(next),
    context,
    services,
    cardStatus: (cardId: number) => board.cardStatus(cardId),
    setCardState: (cardId: number, state: string, rev: number) => board.setCardState(cardId, state, rev),
    createSpokenCards: (draft: Parameters<typeof spokenCards.createSpokenCards>[0]) => spokenCards.createSpokenCards(draft),
    refreshCards: () => cards.refreshCards(),
  };
  const chat = chatActions({ read: () => snapshot, write: (next) => update(next), context, services, commentOnCard: (taskId, text) => cardWriting.commentOnCard(taskId, text), makeIncidentCard: (incidentId) => incidents.makeIncidentCard(incidentId), concludeTask: (taskId) => board.concludeTask(taskId), tellRequester: (taskId) => people.tellRequester(taskId, 'told'), publishAgentsMd: (repositoryId, text) => agentsMd.publishAgentsMd(repositoryId, text), reorganize: reorganizeWriters(reorganizeHost), sendHours: (entries) => myDay.sendHours(entries), linkArtifacts: (taskId, links) => trail.linkArtifacts(taskId, links), createDraft: (request) => cardsAhead.approveDraft(request), updateStory: (request) => cardsAhead.updateStory(request), sendLane: (taskId) => lanes.sendLane(taskId) });
  // O piloto do card (18/12): a próxima etapa pronta, as respostas do Teams, o conserto da homologação e o resumo para aprovar.
  const pilot = pilotActions({ read: () => snapshot, write: (next) => update(next), context, services, approve: (id) => chat.approveChatRequest(id), refuse: (id) => chat.refuseChatRequest(id), openEditor: (taskId) => start.openTaskInEditor(taskId), startSolve: (taskId) => solve.startSolve(taskId) });
  const reorganize = reorganizeActions({ ...reorganizeHost, approve: (requestId) => chat.approveChatRequest(requestId) });
  // As sessões do Copilot no VS Code: as de mentira do exemplo, ligadas com o mesmo código do app.
  const codeSessions = codeSessionsActions({ read: () => snapshot, write: (next) => update(next), context, services, approve: (requestId) => chat.approveChatRequest(requestId) });
  // Cards que chegam prontos: os rascunhos e o card em dia, logo depois das sessões do exemplo.
  const cardsAhead = cardsAheadActions({ read: () => snapshot, write: (next) => update(next), context, services, spoken: spokenCards, linkSession: (sessionId, cardId) => codeSessions.decideCodeSession({ sessionId, link: { cardId } }) });
  // Só com `?cenario=rascunhos`: os outros exemplos (e os testes deles) contam o que espera na caixa.
  void codeSessions
    .tick()
    .then(() => (options.scenario === 'rascunhos' ? cardsAhead.tick() : undefined))
    .catch(() => undefined);
  // O caminho do card: o estado sugerido e a conferência de produção, uma vez ao abrir o exemplo.
  void trail.tick();
  void pilot.tick();
  const habits = habitsActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // A sala de guerra, o hotfix, a volta do banco e o custo da AWS: o mesmo código do app, com a AWS e o Azure de mentira.
  const warRoom = warRoomActions({ read: () => snapshot, write: (next) => update(next), context, services, createCard: (taskId) => cards.createCard(taskId) });
  const hotfix = hotfixActions({ read: () => snapshot, write: (next) => update(next), context, services, createCard: (taskId) => cards.createCard(taskId) });
  const dbRevert = dbRevertActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const awsCost = awsCostActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const estimates = estimateActions({ read: () => snapshot, write: (next) => update(next), context, services });
  const dependencies = dependencyActions({ read: () => snapshot, write: (next) => update(next), context, services });
  // O próprio app, como no app de verdade: segredo barrado, levar os ajustes, avisos de conexão e a atualização (de mentira).
  const appTools = appActions({ read: () => snapshot, write: (next) => update(next), context, services, appVersion: options.appVersion ?? '' });
  void appTools.seedConnectionWatch().catch(() => undefined);
  // A estimativa das tarefas do exemplo, pelas regras, logo que ele abre (a IA de mentira não entra sozinha).
  void estimates.tick({ ai: false }).catch(() => undefined);
  /** Quem testa responde no grupo de mentira um pouco depois do post: uma ponderação, uma falha e, depois da correção, o aprovado. */
  function pretendTesterAnswer(taskId: string): void {
    const post = snapshot.tasks.find((task) => task.id === taskId)?.homologPost;
    if (!post?.messageId) return;
    const answer = (id: string, text: string, after: number): void => {
      setTimeout(() => {
        void homolog.received([{ id, chatId: post.chatId, chatName: post.chatName, from: 'Paula Reis', text, at: stamp(), replyTo: post.messageId! }]);
      }, after);
    };
    answer(`${post.messageId}-r1`, 'Testei os casos 1 a 4. O filtro por mês demora uns 5 segundos para carregar, mas funciona.', agentDelayMs * 2);
    answer(`${post.messageId}-r2`, 'O caso 3 falhou: no celular o PDF abre em branco.', agentDelayMs * 4);
    answer(`${post.messageId}-r3`, 'Corrigiram e testei de novo no celular: aprovado, pode seguir para produção!', agentDelayMs * 7);
  }

  let pumping = false;
  /** Confere as Subidas em andamento até todas pararem num lugar (no ar, falha, conflito ou agendada). */
  async function pumpReleases(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      const moving = (): boolean => snapshot.releases.some((each) => RELEASE_ACTIVE.includes(each.status) && each.status !== 'scheduled' && each.status !== 'armed' && each.status !== 'missed' && each.status !== 'conflict' && each.status !== 'waiting-pipeline') || snapshot.releases.some((each) => each.rollback?.status === 'pr-open' || each.rollback?.status === 'pipeline-running');
      for (let round = 0; round < 20 && moving(); round += 1) {
        await release.settled();
        await wait(stageDelayMs);
        await release.tick();
        await hotfix.tick();
      }
    } finally {
      pumping = false;
    }
  }
  const voice = voiceActions({ services, ready: () => localAi.voiceReady() });

  /** O que o organizador fez, para a tela Agentes. */
  function organizerDid(task: Task): AgentActivity {
    const whose = task.requestedBy ? `o pedido de ${task.requestedBy}` : 'um pedido';
    return { id: nextId('act'), agentId: 'organizer', at: stamp(), summary: `Leu ${whose} e escreveu a tarefa “${task.title}”.`, outcome: 'ok' };
  }

  /** Como o card da tarefa ficaria no Azure: a mesma regra do app, com a área do board como destino. */
  function previewOf(task: Pick<Task, 'title' | 'summary' | 'acceptance' | 'systemId' | 'priority'>): CardPreview {
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId) ?? snapshot.systems[0];
    const project = system?.cards.azureProject ?? '';
    const board = system?.cards.board ?? '';
    const account = snapshot.connections.find((connection) => connection.id === 'azure')?.account;
    return cardPreviewOf(task, { type: 'User Story', areaPath: `${project}\\${board}` }, account, { project, board });
  }

  /** Pega o próximo retrato do app a partir de uma transição e devolve o que ela produziu. */
  function apply<T>(changed: Changed<T>): T {
    update(changed.snapshot);
    return changed.result;
  }

  function updateTask(taskId: string, change: (task: Task) => Task): void {
    update({ tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  }

  function findTask(taskId: string): Task {
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    return task;
  }

  const withHistory = (task: Task, text: string): Task => ({
    ...task,
    lastActivityAt: stamp(),
    history: [{ at: stamp(), text }, ...task.history],
  });

  function recordAgentWork(agentId: AgentId, summary: string, taskId?: string, outcome: 'ok' | 'attention' = 'ok'): void {
    const activity: AgentActivity = { id: nextId('act'), agentId, at: stamp(), summary, outcome, taskId };
    update({
      agentActivity: [activity, ...snapshot.agentActivity],
      aiUsage: { ...snapshot.aiUsage, used: snapshot.aiUsage.used + 1 },
    });
  }

  function setPromotion(taskId: string, environment: PromoteInput['environment'], promotion: Promotion): void {
    updateTask(taskId, (task) => ({ ...task, promotions: { ...task.promotions, [environment]: promotion } }));
  }

  async function runPipelineHere({ pipelineId, branch, upToStageId, taskId, skipStageIds }: RunPipelineInput): Promise<PipelineRun> {
    const pipeline = snapshot.pipelines.find((candidate) => candidate.id === pipelineId);
    if (!pipeline) throw new Error(`Unknown pipeline "${pipelineId}".`);
    const skipped = new Set(skipStageIds ?? []);
    const states = initialStageStates(pipeline, upToStageId);
    for (const id of skipped) if (states[id]) states[id] = 'skipped';
    const first = pipeline.stages.find((stage) => states[stage.id] === 'waiting' || states[stage.id] === 'running');
    for (const stage of pipeline.stages) if (states[stage.id] === 'running' && stage.id !== first?.id) states[stage.id] = 'waiting';
    if (first) states[first.id] = 'running';
    const run: PipelineRun = {
      id: nextId('run'),
      pipelineId,
      branch,
      upToStageId,
      startedAt: stamp(),
      startedBy: 'Você',
      status: 'running',
      stages: states,
      taskId,
    };
    update({ runs: [run, ...snapshot.runs] });

    const environment = environmentReached(pipeline, upToStageId);
    if (taskId && environment) {
      const current = findTask(taskId).promotions[environment];
      if (current.status === 'waiting-pipeline' || current.status === 'pipeline-failed') {
        setPromotion(taskId, environment, { ...current, status: 'pipeline-running', updatedAt: stamp() });
      }
    }
    void simulateRun(run.id);
    return run;
  }

  async function simulateRun(runId: string): Promise<void> {
    for (;;) {
      await wait(stageDelayMs);
      const run = snapshot.runs.find((candidate) => candidate.id === runId);
      const pipeline = run && snapshot.pipelines.find((candidate) => candidate.id === run.pipelineId);
      if (!run || !pipeline || run.status !== 'running') return;

      const advanced = advanceRun(run, pipeline);
      update({ runs: snapshot.runs.map((candidate) => (candidate.id === runId ? advanced : candidate)) });
      if (advanced.status !== 'succeeded') continue;

      const environment = environmentReached(pipeline, advanced.upToStageId);
      if (advanced.taskId && environment) {
        updateTask(advanced.taskId, (task) => {
          if (task.promotions[environment].status !== 'pipeline-running') return task;
          const published: Task = {
            ...task,
            promotions: { ...task.promotions, [environment]: { ...task.promotions[environment], status: 'live', updatedAt: stamp() } },
            stage: environment === 'hml' ? 'homologation' : environment === 'prod' ? 'done' : task.stage,
          };
          const where = { dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção' }[environment];
          return withHistory(published, `Publicado em ${where}.`);
        });
      }
      return;
    }
  }

  return {
    getSnapshot: () => snapshot,
    ...followUp,
    ...thread,

    chooseLocalAiFiles: localAi.chooseLocalAiFiles,
    cancelLocalAi: localAi.cancelLocalAi,
    removeLocalAi: localAi.removeLocalAi,
    downloadLocalAi: localAi.downloadLocalAi,
    testLocalAi: localAi.testLocalAi,
    studyBrain: study.studyAgain,
    makeIncidentCard: incidents.makeIncidentCard,
    ignoreIncident: incidents.ignoreIncident,
    openWarRoom: warRoom.openWarRoom,
    addIncidentNote: warRoom.addIncidentNote,
    incidentStatusSent: warRoom.incidentStatusSent,
    closeIncident: warRoom.closeIncident,
    makeIncidentActionCards: warRoom.makeIncidentActionCards,
    startHotfix: hotfix.startHotfix,
    async shipHotfix(input) {
      await hotfix.shipHotfix(input);
      void pumpReleases();
    },
    bringBackHotfix: hotfix.bringBackHotfix,
    suggestDbRevert: dbRevert.suggestDbRevert,
    saveDbRevert: dbRevert.saveDbRevert,
    rollbackDatabaseDone: dbRevert.rollbackDatabaseDone,
    refreshAwsCost: awsCost.refreshAwsCost,
    estimateTask: estimates.estimateTask,
    checkDependencies: dependencies.checkDependencies,
    updateDependencies: dependencies.updateDependencies,
    allowSecretFindings: appTools.allowSecretFindings,
    dismissSecretScan: appTools.dismissSecretScan,
    exportSettings: appTools.exportSettings,
    previewSettingsImport: appTools.previewSettingsImport,
    importSettings: appTools.importSettings,
    checkForUpdates: appTools.checkForUpdates,
    installUpdate: appTools.installUpdate,
    refreshConnectionWatch: appTools.refreshConnectionWatch,
    setTokenExpiry: appTools.setTokenExpiry,
    ...voice,
    // O app faz isso sozinho enquanto o computador descansa; o protótipo, quando alguém pede.
    async pretendLocalAiRound() {
      await localAiRound({ read: () => snapshot, write: (next) => update(next), services, context, now }, AbortSignal.timeout(60_000));
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async addInboxItem(input) {
      const item = apply(change.addInboxItem(snapshot, input, context()));
      automatic.received(item.id);
      return item;
    },

    async editInboxItem(id, patch) {
      const before = snapshot.inbox.find((item) => item.id === id);
      update(change.editInboxItem(snapshot, id, patch));
      automatic.edited(id, before);
    },

    makeTask: automatic.makeTask,
    undoTask: automatic.undoTask,
    markAlertsRead: inbox.markAlertsRead,
    markAlertUnread: inbox.markAlertUnread,
    muteAlertGroup: inbox.muteAlertGroup,
    undoDone: inbox.undoDone,
    editTask: automatic.editTask,

    async discardInboxItem(id) {
      update(change.discardInboxItem(snapshot, id));
    },

    async convertInboxItem(id, draft) {
      // O exemplo finge que o Azure respondeu com o próximo número de card.
      const cardId = Math.max(0, ...snapshot.tasks.map((task) => task.cardId ?? 0)) + 1;
      const task = apply(change.convertInboxItem(snapshot, id, draft, context(), { cardId }));
      const withCard: Task = { ...task, card: cardOf(cardId, task.stage) };
      updateTask(task.id, () => withCard);
      return withCard;
    },

    async attachRequestToTask(inboxId, taskId) {
      return apply(change.attachRequestToTask(snapshot, inboxId, taskId, context()));
    },

    async detachPending(pendingId) {
      return apply(change.detachPending(snapshot, pendingId));
    },

    async addPending(taskId, input) {
      return apply(change.addPending(snapshot, taskId, input, context()));
    },

    async setPendingDone(pendingId, done) {
      update(change.setPendingDone(snapshot, pendingId, done, context()));
    },

    async removePending(pendingId) {
      update(change.removePending(snapshot, pendingId));
    },

    async moveTask(taskId, stage) {
      update(change.moveTask(snapshot, taskId, stage, context()));
    },

    async startTask(input) {
      const started = await start.startTask(input);
      // Com CRITERIOS_VIRAM_TESTES=ao-comecar, os critérios de aceite viram testes assim que a tarefa começa.
      quality.taskStarted(input.taskId);
      return started;
    },
    openTaskInEditor: start.openTaskInEditor,

    async saveStoppedNote(taskId, note) {
      update(change.saveStoppedNote(snapshot, taskId, note, context()));
      sendToCards();
    },

    async focusTask(taskId, how = 'click') {
      update(focusTask(snapshot, taskId, how, context()));
      sendToCards();
    },

    previewConclude: board.previewConclude,
    cardStatus: board.cardStatus,
    setCardState: board.setCardState,
    allCards: allCardsApi.allCards,
    allCardsFacets: allCardsApi.allCardsFacets,
    assignCards: allCardsApi.assignCards,
    concludeTask: board.concludeTask,
    undoCardMove: board.undoCardMove,
    completeCard: cardWriting.completeCard,
    askCardAuthor: cardWriting.askCardAuthor,
    commentOnCard: cardWriting.commentOnCard,
    sendHours: myDay.sendHours,
    draftHandoff: myDay.draftHandoff,
    handOff: myDay.handOff,
    tellRequester: people.tellRequester,
    makeDemoScript: people.makeDemoScript,
    proposeWiki: people.proposeWiki,
    publishWiki: people.publishWiki,
    dismissWiki: people.dismissWiki,
    askHistory: people.askHistory,
    understandCommand: people.understandCommand,
    writeSpec: spec.writeSpec,
    saveSpec: spec.saveSpec,
    approveSpec: spec.approveSpec,
    dropSpec: spec.dropSpec,
    premortemFor: premortem.premortemFor,
    runbookFor: runbook.runbookFor,
    dbPackageFor: dbPackage.dbPackageFor,
    saveRunbook: runbook.saveRunbook,
    markRunbookStep: runbook.markRunbookStep,
    readHotspots: hotspots.readHotspots,
    wantReviewer: hotspots.wantReviewer,
    forecastCard: forecast.forecastCard,
    async timeMachine(day) {
      // O app de exemplo não grava nada: a linha do tempo é inventada a partir da Sala de agora.
      return sampleTimeline(snapshot, now(), day);
    },
    chatAsk: chat.chatAsk,
    requestFromChat: chat.requestFromChat,
    editChatRequest: chat.editChatRequest,
    approveChatRequest: chat.approveChatRequest,
    refuseChatRequest: chat.refuseChatRequest,
    ...habits,
    async bringBackArchived(taskId) {
      // O app de exemplo não tem arquivo em disco: a tarefa só volta a estar inteira.
      update({ tasks: snapshot.tasks.map((task) => (task.id === taskId && task.archivedAt ? bringBack(task, {}, new Date()) : task)) });
    },
    adoptLesson: learning.adoptLesson,
    dismissLesson: learning.dismissLesson,
    dropLesson: learning.dropLesson,
    judgeBugOrigin: learning.judgeBugOrigin,
    understandSpokenCards: spokenCards.understandSpokenCards,
    searchSpokenParents: spokenCards.searchSpokenParents,
    createSpokenCards: spokenCards.createSpokenCards,
    saveAttachment: spokenCards.saveAttachment,
    researchCard: research.researchCard,
    commentOnExistingCard: research.commentOnExistingCard,
    draftOfRequest: cardsAhead.draftOfRequest,
    reorganizeStart: reorganize.reorganizeStart,
    reorganizeAnswer: reorganize.reorganizeAnswer,
    reorganizeSubmit: reorganize.reorganizeSubmit,
    reorganizeRemember: reorganize.reorganizeRemember,
    proposeSlices: planning.proposeSlices,
    saveSlices: planning.saveSlices,
    createSlices: planning.createSlices,
    dismissSlices: planning.dismissSlices,
    makeWeekPlan: planning.makeWeekPlan,
    assignPlanCard: planning.assignPlanCard,
    makeFirstDay: planning.makeFirstDay,
    async startPrEnvironment(key) {
      const result = await prEnv.startPrEnvironment(key);
      if (result.ok) void pumpPrEnvironments();
      return result;
    },
    async stopPrEnvironment(id) {
      await prEnv.stopPrEnvironment(id);
      void pumpPrEnvironments();
    },
    keepPrEnvironment: prEnv.keepPrEnvironment,
    retryFlakyRun,
    async resolveLogLeak(runId) {
      update(resolveLogLeak(snapshot, runId, context().now));
    },
    attachDossier: dossierActions({ read: () => snapshot, write: (next) => update(next), context, services }).attachDossier,
    ...securityActions({ read: () => snapshot, write: (next) => update(next), context, services }),
    async sendCardChanges(taskId) {
      await board.send(taskId);
      await homolog.sendCardNotes(taskId);
    },
    async dismissApprovals(keys) {
      for (const key of keys) {
        const id = /^chat-request:(.+)@/.exec(key)?.[1];
        if (id) await chat.refuseChatRequest(id);
        const pending = /^vscode:(.+)@[^@]+$/.exec(key)?.[1];
        if (pending) await vscode.answerVsCodeAgent(pending, false).catch(() => undefined);
      }
      update(withDismissed(snapshot, keys.filter((key) => !key.startsWith('chat-request:') && !key.startsWith('vscode:'))));
    },

    requestReview: codeReview.requestReview,
    suggestTestCommands: codeReview.suggestTestCommands,
    writeAcceptanceTests: quality.writeAcceptanceTests,
    stopAcceptanceTests: quality.stopAcceptanceTests,
    placeAcceptanceTests: quality.placeAcceptanceTests,
    checkChange: quality.checkChange,
    markImpactChecked: quality.markImpactChecked,
    tickDoneItem: quality.tickDoneItem,
    suggestSplit: quality.suggestSplit,

    async rehearse(input) {
      await rehearsals.rehearse(input);
    },
    async plantDefects(taskId) {
      await rehearsals.plantDefects(taskId);
    },
    checkReach: (taskIds) => branchHealth.checkReach(taskIds),
    findDeadBranches: () => branchHealth.findDeadBranches(),
    askDeleteBranches: (input) => branchHealth.askDeleteBranches(input),

    async promote({ taskId, environment, scheduledFor, noticeOverride, queue, pipelines }: PromoteInput) {
      if (pipelines) setPromotion(taskId, environment, { ...findTask(taskId).promotions[environment], pipelines });
      // A fila da homologação: com alguém na frente, espera; na vez, o ensaio da junção decide se sobe.
      if (queue && environment === 'hml' && !scheduledFor) {
        const at = stamp();
        if (queueAhead(snapshot, taskId).length > 0) {
          setPromotion(taskId, 'hml', { ...findTask(taskId).promotions.hml, status: 'scheduled', scheduledFor: at, queued: at, updatedAt: at });
          updateTask(taskId, (task) => withHistory(task, t.subidas.queue.history.joined));
          return;
        }
        const rehearsal = await rehearsals.rehearse({ taskIds: [taskId], environment: 'hml' });
        if (rehearsal && (rehearsal.status === 'conflict' || rehearsal.status === 'failed')) {
          setPromotion(taskId, 'hml', { ...findTask(taskId).promotions.hml, status: 'not-started', queued: undefined, problem: t.subidas.queue.stopped(rehearsal.status), updatedAt: stamp() });
          updateTask(taskId, (task) => withHistory(task, t.subidas.queue.history.stopped(rehearsal.status)));
          return;
        }
      }
      const where = { dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção' }[environment];
      // Os avisos de homologação do time valem aqui como no app: com motivo sobe, sem motivo espera o aviso acabar.
      const notice = environment === 'hml' ? noticeForTask(snapshot, findTask(taskId), scheduledFor ?? stamp()) : undefined;
      const held = notice && findTask(taskId).promotions.hml.noticeOverride?.noticeId !== notice.id ? notice : undefined;
      if (held && noticeOverride?.trim()) {
        setPromotion(taskId, 'hml', { ...findTask(taskId).promotions.hml, noticeOverride: { noticeId: held.id, reason: noticeOverride.trim(), at: stamp() } });
        updateTask(taskId, (task) => withHistory(task, t.team.notice.history.overridden(noticeOverride.trim())));
      } else if (held && !scheduledFor) {
        setPromotion(taskId, 'hml', { status: 'scheduled', scheduledFor: held.end });
        updateTask(taskId, (task) => withHistory(task, t.team.notice.history.waiting(dayAndTime(held.end, new Date()).toLowerCase())));
        return;
      }
      const kept = findTask(taskId).promotions[environment].noticeOverride;
      const override = kept ? { noticeOverride: kept } : {};
      if (scheduledFor) {
        setPromotion(taskId, environment, { status: 'scheduled', scheduledFor, ...override, ...(pipelines ? { pipelines } : {}) });
        updateTask(taskId, (task) => withHistory(task, `Subida para ${where} agendada.`));
        return;
      }
      const pullRequestId = 9900 + snapshot.tasks.length + ++sequence;
      // O exemplo mostra a revisão da IA já feita, com pontos de atenção que não seguram a subida.
      setPromotion(taskId, environment, { status: 'pr-open', pullRequestId, updatedAt: stamp(), aiReview: sampleReview(stamp()), ...override, ...(pipelines ? { pipelines } : {}) });
      updateTask(taskId, (task) => withHistory(task, `Pull Request para ${where} aberto.`));
    },

    async promoteAnyway(taskId, environment) {
      const current = findTask(taskId).promotions[environment];
      if (current.status !== 'review-blocked') return;
      setPromotion(taskId, environment, { ...current, status: 'pr-open', updatedAt: stamp(), ...(current.aiReview ? { aiReview: { ...current.aiReview, overriddenAt: stamp() } } : {}) });
      updateTask(taskId, (task) => withHistory(task, t.prReview.history.overridden(t.environment[environment])));
    },

    async reviewPromotionAgain(taskId, environment) {
      const current = findTask(taskId).promotions[environment];
      if (!current.aiReview) return;
      setPromotion(taskId, environment, { ...current, status: current.status === 'review-blocked' ? 'reviewing' : current.status, aiReview: { ...current.aiReview, status: 'running', progress: t.prReview.running } });
      await wait(agentDelayMs);
      const now = findTask(taskId).promotions[environment];
      setPromotion(taskId, environment, { ...now, status: now.status === 'reviewing' ? 'pr-open' : now.status, aiReview: sampleReview(stamp()) });
      recordAgentWork('code-reviewer', t.agents.did.reviewed(findTask(taskId).title, t.prReview.verdict.attention), taskId);
    },

    async sendTestScript(taskId) {
      // Com o grupo de homologação escolhido e o Teams conectado, o roteiro vai para o grupo, como no app.
      if (homolog.groupChatId() && snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected')) {
        await homolog.postToHomologGroup(taskId);
        pretendTesterAnswer(taskId);
        return;
      }
      const { title } = findTask(taskId);
      await wait(agentDelayMs);
      updateTask(taskId, (task) =>
        withHistory(
          {
            ...task,
            clientValidation: 'waiting',
            clientValidationSince: stamp(),
            documents: [
              { id: nextId('doc'), kind: 'test-script', title: `Roteiro de teste — ${title}`, updatedAt: stamp() },
              { id: nextId('doc'), kind: 'client-message', title: 'Mensagem para o grupo de homologação', updatedAt: stamp() },
              ...task.documents,
            ],
          },
          'Roteiro de teste enviado ao cliente.',
        ),
      );
      recordAgentWork('writer', 'Escreveu o roteiro de teste e a mensagem para o cliente.', taskId);
    },

    recordConsent: release.recordConsent,

    async createRelease(input) {
      const created = await release.createRelease(input);
      void pumpReleases();
      return created;
    },

    acceptReleaseGuard: release.acceptReleaseGuard,
    cancelRelease: release.cancelRelease,

    async rollbackRelease(releaseId) {
      await release.rollbackRelease(releaseId);
      void pumpReleases();
    },

    async rescheduleRelease(input) {
      await release.rescheduleRelease(input);
      void pumpReleases();
    },

    async recordClientValidation(taskId, result) {
      updateTask(taskId, (task) =>
        withHistory(
          {
            ...task,
            clientValidation: result,
            clientValidationSince: stamp(),
            stage: result === 'approved' ? 'ready' : 'doing',
          },
          result === 'approved' ? 'Cliente aprovou o teste em homologação.' : 'Cliente reprovou o teste em homologação.',
        ),
      );
    },

    runPipeline: runPipelineHere,


    async savePipelineStages(pipelineId, stages) {
      update(change.savePipelineStages(snapshot, pipelineId, stages));
    },

    async saveRepository(repository) {
      update(change.saveRepository(snapshot, repository));
    },

    repositoryBranches: (repositoryIds) => repositoryBranches(snapshot, services, repositoryIds),

    async saveSystem(system) {
      update(change.saveSystem(snapshot, system));
    },

    async saveSettings(patch) {
      update(change.saveSettings(snapshot, patch));
      // Ligou ou desligou o acompanhamento das sessões do VS Code: lê (ou some) já.
      if ('codeSessions' in patch) void codeSessions.tick();
    },

    async setCardsProject(project) {
      update(setCardsProject(snapshot, project));
    },

    ...connected,
    async connect(id, input) {
      await connected.connect(id, input);
      if (id === 'teams' || id === 'calendar') void teams.refreshTeams().catch(() => undefined);
      if (id === 'datadog') void datadog.refreshDatadog().catch(() => undefined);
    },
    async disconnect(id) {
      await connected.disconnect(id);
      if (id === 'datadog' && snapshot.datadog) update({ ...snapshot, datadog: undefined });
    },
    refreshTeams: teams.refreshTeams,
    homologGroups: homolog.homologGroups,
    async postToHomologGroup(taskId) {
      await homolog.postToHomologGroup(taskId);
      pretendTesterAnswer(taskId);
    },
    refreshDatadog: datadog.refreshDatadog,
    checkForReal: proof.checkForReal,
    setRehearsal: proof.setRehearsal,
    clearRehearsed: proof.clearRehearsed,
    saveDatabase: databases.saveDatabase,
    removeDatabase: databases.removeDatabase,
    testDatabase: databases.testDatabase,
    findDbeaverConnections: databases.findDbeaverConnections,
    importDbeaverConnections: async (picked) => {
      const brought = await databases.importDbeaverConnections(picked);
      // O exemplo não tem cofre: a senha do DBeaver de mentira conta como guardada.
      for (const each of snapshot.databases ?? []) {
        const saved = SAMPLE_DBEAVER.some((found) => found.hasPassword && found.host === each.host && found.user === each.user);
        if (each.from === 'dbeaver' && !each.passwordKept && saved) update(withDatabasePassword(snapshot, databasePasswordName(each.id), true));
      }
      return brought;
    },
    runDatabaseQuery: databases.runDatabaseQuery,
    databaseTables: databases.databaseTables,
    databaseColumns: databases.databaseColumns,
    analyzeWithDatabase: databases.analyzeWithDatabase,
    stopDataAnalysis: databases.stopDataAnalysis,
    checkCloudFormation: cloud.checkCloudFormation,
    stopCloudCheck: cloud.stopCloudCheck,
    resumeInterrupted: resume.resumeInterrupted,
    leaveInterrupted: resume.leaveInterrupted,
    validateWithAi: agents.validateWithAi,
    startFix: agents.startFix,
    writeTestPlan: agents.writeTestPlan,
    attachTestPlan: agents.attachTestPlan,
    reviewWithAi: reviewRequests.reviewWithAi,
    voteOnReview: reviewRequests.voteOnReview,
    explain: explanations.explain,
    refreshNews: news.refreshNews,
    seenNews: news.seenNews,
    seenCardChange: news.seenCardChange,
    updateTaskBranch: freshness.updateTaskBranch,
    refreshTeam: team.refreshTeam,
    refreshPipelineRuns: pipelineHistory.refreshPipelineRuns,
    createHomologNotice: team.createHomologNotice,
    endHomologNotice: team.endHomologNotice,
    assessRisk: risk.assessRisk,
    releaseContents: contents.releaseContents,
    taskCommits: commits.taskCommits,
    async sendTaskChanges(taskId) {
      const sent = await freshness.sendTaskChanges(taskId);
      // O exemplo não tem Git para contar de novo: o que foi enviado deixa de faltar.
      updateTask(taskId, (task) => ({ ...task, repositories: task.repositories.map((entry) => ({ ...entry, unsentChanges: 0 })) }));
      return sent;
    },
    stopAgentWork: agents.stopAgentWork,
    runAgentFlow: flows.runAgentFlow,
    startLanes: lanes.startLanes,
    laneAction: lanes.laneAction,
    setLanePipeline: lanes.setLanePipeline,
    ...solve,
    whoTakesCard: decisions.whoTakesCard,
    compareModels: compare.compareModels,
    proposeAgentsMd: agentsMd.proposeAgentsMd,
    sendAgentsMd: agentsMd.sendAgentsMd,
    answerVsCodeAgent: vscode.answerVsCodeAgent,
    refreshCodeSessions: codeSessions.refreshCodeSessions,
    decideCodeSession: codeSessions.decideCodeSession,
    commentCodeSession: codeSessions.commentCodeSession,
    proposeRealTime: codeSessions.proposeRealTime,
    decideTrailLink: trail.decideTrailLink,
    proposeCardLinks: trail.proposeCardLinks,
    proposeCloseCard: trail.proposeCloseCard,
    setRunbookRef: trail.setRunbookRef,
    pilotBriefing: pilot.pilotBriefing,
    pilotUseAnswer: pilot.pilotUseAnswer,
    proposeHomologFix: pilot.proposeHomologFix,
    pilotRedo: pilot.pilotRedo,
    pilotHandled: pilot.pilotHandled,
    pilotDependency: pilot.pilotDependency,
    forgetDraftHabit: pilot.forgetDraftHabit,
    setTeamsApprovals: pilot.setTeamsApprovals,
    sendApprovalsNow: pilot.sendApprovalsNow,
    stopAgentFlow: flows.stopAgentFlow,
    continueAgentFlow: flows.continueAgentFlow,
    cardMessageAction: autopilot.cardMessageAction,
    useBranchResolution: autopilot.useBranchResolution,
    sendReviewReplies: autopilot.sendReviewReplies,

    refreshCards: () => cards.refreshCards().finally(sendToCards),
    linkCard: cards.linkCard,
    deleteTask: cards.deleteTask,

    async setSecret(name, value) {
      // O exemplo não guarda nada: só anota que um valor foi dado.
      const kept = value !== null && value.trim() !== '';
      update(withDatabasePassword(setSecretPresence(snapshot, name, kept), name, kept));
    },

    async previewCard(taskId) {
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      await wait(agentDelayMs / 3);
      return previewOf(task);
    },

    async createCard(taskId) {
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task || task.cardId !== undefined) return;
      await wait(agentDelayMs / 3);
      // O exemplo finge que o Azure respondeu com o próximo número de card.
      const cardId = Math.max(0, ...snapshot.tasks.map((each) => each.cardId ?? 0)) + 1;
      updateTask(taskId, (current) => ({
        ...current,
        cardId,
        card: cardOf(cardId, current.stage),
        history: [{ at: stamp(), text: t.cardBlock.created(cardId) }, ...current.history],
      }));
    },
  };
}
