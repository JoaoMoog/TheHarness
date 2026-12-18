import { allCardsActions } from './tasks/all-cards';
import { solveActions } from './ai/agent-solve';
import { withTokens } from '../domain/costs/spend-log';
import type { TokenTally } from '../domain/costs/spend-log';
import type { MaestroApi, Snapshot } from '../contracts/api';
import type { AppProblem, BrainNote, ConnectionId, NoteKind } from '../domain/model';
import { fileOf } from '../domain/brain/brain-file';
import { brainPages } from '../domain/brain/brain-pages';
import { resolveLogLeak } from '../domain/delivery/log-secrets';
import { withAudit } from '../domain/delivery/audit';
import { seedAlerts, withRoomAlerts } from '../domain/control/alerts';
import type { AlertDraft } from '../domain/control/alerts';
import type { DatabaseQueryLog } from '../domain/databases/model';
import { inboxActions } from './control/inbox';
import { featuresOf } from '../domain/connections/features';
import { VARIABLES } from '../domain/connections/variables';
import { repositoryBranches } from './connections/branches';
import { brainFromOutside, checked, logSince, markMissing, suggestNote, tendNotes, withCounts, withUnreadable } from '../domain/brain/brain-state';
import { interruptAll, setSecretPresence } from '../domain/connections/connected-state';
import { focusTask, recoverFocus } from '../domain/tasks/focus-state';
import { withWorkLog } from '../domain/tasks/work-log';
import { withFlowLog } from '../domain/tasks/flow-time';
import { withDidLog } from '../domain/habits/recipes';
import { setCardsProject } from '../domain/connections/cards-project';
import * as change from '../domain/tasks/transitions';
import type { ChangeContext, Changed } from '../domain/tasks/transitions';
import { autoActions } from './tasks/auto';
import { teamsActions } from './tasks/teams';
import { followUpActions } from './tasks/follow-up';
import { threadActions } from './control/thread';
import { createMemoryBrainStore } from './brain/brain-store';
import { studyActions } from './brain/study';
import { archiveOld, bringBack } from '../domain/tasks/archive';
import type { BrainLoaded, BrainStore } from './brain/brain-store';
import { agentActions } from './ai/agents';
import { autopilotActions } from './ai/autopilot';
import { flowActions } from './ai/flows';
import { esteiraActions } from './ai/esteira';
import { resumeActions } from './ai/resume';
import { promotionActions } from './delivery/promotion';
import { rehearsalActions } from './delivery/rehearsal';
import { branchHealthActions } from './delivery/branch-health';
import { homologGroupActions } from './delivery/homolog-group';
import { releaseActions } from './delivery/release';
import { healthActions } from './delivery/health';
import { incidentActions } from './delivery/incidents';
import { warRoomActions } from './delivery/war-room';
import { hotfixActions } from './delivery/hotfix';
import { dbRevertActions } from './delivery/db-revert';
import { awsCostActions } from './delivery/aws-cost';
import { prEnvironmentsActions } from './delivery/pr-environments';
import { datadogActions } from './delivery/datadog';
import { appActions } from './app/app-actions';
import { usageActions } from './connections/usage';
import { proofActions } from './proof/proof';
import type { ProofActions } from './proof/proof';
import { watchServices } from './proof/watched-services';
import type { WatchHooks } from './proof/watched-services';
import { databaseActions, withDatabasePassword } from './databases/databases';
import { cloudCheckActions } from './cloudformation/cloud-check';
import type { CloudEvidence } from '../domain/cloudformation/model';
import { dependencyActions } from './delivery/dependencies';
import { estimateActions } from './tasks/estimates';
import { boardActions } from './tasks/board';
import { withDismissed } from '../domain/control/room';
import { cardWritingActions } from './tasks/card-writing';
import { myDayActions } from './tasks/my-day';
import { cardActions } from './tasks/cards';
import { reviewRequestActions } from './review/review-requests';
import { explainActions } from './review/explain';
import { planningActions } from './parallel/planning';
import { spokenCardsActions } from './tasks/spoken-cards';
import { cardResearchActions } from './tasks/card-research';
import { cardsAheadActions } from './tasks/cards-ahead';
import { dossierActions } from './tasks/dossier';
import { securityActions } from './quality/security';
import { qualityActions } from './quality/quality';
import { peopleActions } from './people/people';
import { chatActions } from './chat/chat';
import { reorganizeActions, reorganizeWriters } from './tasks/reorganize';
import { habitsActions } from './habits/habits';
import { learningActions } from './learning/learning';
import { newsActions } from './tasks/news';
import { freshnessActions } from './tasks/freshness';
import { teamActions } from './delivery/team';
import { pipelineHistoryActions } from './delivery/pipeline-history';
import { riskActions } from './delivery/risk';
import { releaseContentsActions } from './delivery/release-contents';
import { taskCommitsActions } from './tasks/task-commits';
import { trailActions } from './tasks/trail';
import { pilotActions } from './tasks/pilot';
import { startActions } from './tasks/start';
import { codeReviewActions } from './review/code-review';
import { connectedActions } from './connections/connected';
import { localAiActions, localAiRound } from './ai/local-ai';
import { voiceActions } from './checkin/voice';
import { toPersisted, toSnapshot } from './persisted';
import type { PersistedState } from './persisted';
import type { RoomFrame } from '../domain/control/time-machine';
import { TIMELINE_EVERY_MS, dayOf, frameKey, frameOf, timelineDay } from '../domain/control/time-machine';
import { withPremortemWatch } from '../domain/delivery/premortem';
import { specActions } from './ai/spec';
import { decisionActions } from './ai/decisions';
import { compareActions } from './ai/compare';
import { vscodeAgentsActions } from './ai/vscode-agents';
import { CODE_SESSIONS_EVERY_MS, codeSessionsActions } from './ai/code-sessions';
import { agentsMdActions } from './brain/agents-md';
import { premortemActions } from './delivery/premortem';
import { runbookActions } from './delivery/runbook';
import { dbPackageActions } from './delivery/db-package';
import { hotspotsActions } from './delivery/hotspots';
import { forecastActions } from './tasks/forecast';
import type { Services } from './ports';

export { NotAvailableError } from './ports';

/**
 * A resposta do app de verdade ao contrato que as telas falam: os pedidos, as
 * pendências e as tarefas da própria pessoa, guardados onde quer que o `Store`
 * os guarde.
 *
 * Ele roda igual no app de computador (o armazenamento é um arquivo no
 * computador) e num navegador (o armazenamento é a memória), para que toda tela
 * possa ser testada com ele sem o app de computador.
 *
 * O que precisa de uma conexão que ainda não existe (cards no Azure, branches,
 * pipelines, a IA) é recusado aqui. As telas não oferecem essas coisas enquanto
 * elas não estão disponíveis; veja `domain/connections/features`.
 */

/** Onde o motor guarda o que precisa sobreviver até amanhã. */
export interface Store {
  /**
   * O que foi guardado, já no formato de hoje, e tudo o que deu errado ao ler.
   * `readOnly` quando o arquivo é de uma versão mais nova do app: aí nada é
   * gravado de volta, nunca.
   */
  load(): Promise<{ state: PersistedState; problems: AppProblem[]; readOnly?: boolean }>;
  save(state: PersistedState): Promise<void>;
  /**
   * Guarda à parte o que os agentes fizeram nas tarefas concluídas há muito
   * tempo (`domain/tasks/archive`). Resolve só quando está no disco: as
   * tarefas emagrecem no arquivo principal depois disso. Sem isto, nada é arquivado.
   */
  archive?(entries: ReadonlyArray<{ taskId: string; at: string; fields: Record<string, unknown> }>): Promise<void>;
  /** Os campos guardados de uma tarefa, ou `null` quando não há. */
  readArchive?(taskId: string): Promise<Record<string, unknown> | null>;
  /** Guarda um retrato da Sala na linha do tempo (a máquina do tempo, `domain/control/time-machine`). Os de mais de 90 dias saem. */
  appendTimeline?(frame: RoomFrame): Promise<void>;
  /** Os dias com retrato e os retratos de um dia (o mais novo, sem `day`), com o último do dia anterior. */
  readTimeline?(day?: string): Promise<{ days: string[]; day?: string; frames: RoomFrame[]; before?: RoomFrame }>;
}

export interface EngineOptions {
  store: Store;
  now?: () => Date;
  /** Um id novo, nunca usado antes, começando com `prefix`. */
  newId?: (prefix: string) => string;
  /** Chamado quando guardar os dados falha, para a pessoa ficar sabendo. */
  onSaveFailed?: (error: unknown) => void;
  /**
   * No máximo uma gravação neste tempo (o app de computador usa `SAVE_EVERY_MS`);
   * as mudanças do meio vão juntas na seguinte. Sem isto, grava logo.
   */
  saveEveryMs?: number;
  /** O Azure, os repositórios e a IA. Sem eles, o que precisa deles é recusado. */
  services?: Services;
  /** Os nomes dos segredos que o app de computador guarda. O motor nunca vê os valores. */
  secretsKept?: Iterable<string>;
  /** Onde o Cérebro fica guardado: as notas e o diário. Sem isso, ele fica na memória. */
  brain?: BrainStore;
  /** A versão deste app, para o arquivo de ajustes exportado. */
  appVersion?: string;
  /**
   * Baixar sozinho, pouco depois de abrir, o modelo da voz quando ele falta (e a
   * voz está ligada em Ajustes), para o microfone já funcionar na primeira vez.
   * Só o app instalado faz isso; os testes nunca.
   */
  prepareVoice?: boolean;
}

/** Quanto o app espera, depois de abrir, para começar a baixar a voz: o começo do dia fica leve. */
const PREPARE_VOICE_MS = 30_000;

export interface Engine extends MaestroApi {
  /** Resolve quando tudo o que mudou até agora está guardado em segurança. */
  flush(): Promise<void>;
  /** Mostra, ou para de mostrar, algo errado no próprio app. */
  setProblem(problem: AppProblem, present: boolean): void;
  /** Diz se um segredo está guardado, depois que o app de computador o guardou ou esqueceu. */
  setSecretPresence(name: string, kept: boolean): void;
  /** Para tudo o que está em andamento: o app está fechando. */
  dispose(): void;
  /**
   * O jardineiro, enquanto o computador está parado: confere se os arquivos que
   * as notas citam ainda estão lá, promove, arquiva e junta notas, tira palavras
   * antigas do diário e escreve de novo as páginas da pasta. Com `localAi` (o
   * app diz quando a IA local pode trabalhar), ele também transforma notas em
   * vetores e faz o modelo do jardineiro olhar pares de notas; o `signal` para
   * isso na hora.
   */
  tendBrain(options?: { signal?: AbortSignal; localAi?: boolean }): Promise<void>;
  /**
   * Guarda na caixa de avisos um aviso que o app de computador vai mostrar no
   * Windows. Falso quando o grupo dele está silenciado: aí ele fica só na caixa.
   */
  recordAlert(draft: AlertDraft): boolean;
  /** Uma consulta que um agente fez a um banco (pelas ferramentas de banco): vai para o registro e para "O que o Maestro fez". */
  recordDatabaseQuery(entry: Omit<DatabaseQueryLog, 'id' | 'at'>): void;
  /** O que uma ferramenta da AWS do especialista em CloudFormation viu: vai para a conferência em andamento da tarefa. */
  recordCloudEvidence(taskId: string, entry: CloudEvidence): void;
  /** Os tokens de uma sessão da IA (quanto veio do cache): vão para o livro de custos do dia. */
  recordTokens(tokens: TokenTally): void;
  /**
   * Um agente anotou o que aprendeu enquanto trabalhava: vira uma nota do
   * Cérebro que espera alguém aprovar (desligado em Ajustes, nada é guardado).
   */
  suggestBrainNote(input: AgentLesson): { kept: boolean; why?: string };
  /**
   * Os ganchos de "Pôr à prova", para o que roda fora dos serviços do motor (o
   * CloudFormation do especialista, as skills, o servidor MCP):
   * contar o uso real e, com o ensaio ligado, segurar o que escreveria lá fora.
   */
  proofHooks(): WatchHooks;
}

/** O que um agente aprendeu trabalhando numa tarefa, nas palavras dele. */
export interface AgentLesson {
  taskId?: string;
  /** O nome do agente, para dizer quem anotou. */
  agent?: string;
  text: string;
  kind?: NoteKind;
  /** O repositório (pelo nome) e o arquivo de que trata. */
  repository?: string;
  path?: string;
}

/** Quanto pode levar uma rodada da IA local com o computador parado, se nada a parar antes; o resto espera a próxima. */
const ROUND_TIMEOUT_MS = 30 * 60_000;
/** De quanto em quanto tempo as subidas em andamento são conferidas no Azure. */
const PROMOTIONS_EVERY_MS = 60_000;
/** De quanto em quanto tempo os avisos de conexão são conferidos (a leitura de fora tem o tempo dela). */
const APP_TICK_MS = 5 * 60_000;
/** De quanto em quanto tempo o que o app contou de pedidos entra no retrato. */
const USAGE_EVERY_MS = 60_000;
/** O Cérebro olha os repositórios dos projetos escolhidos logo depois de o app abrir, e depois de tempos em tempos (só lê de novo o que mudou). */
const FIRST_STUDY_MS = 3_000;
const STUDY_EVERY_MS = 30 * 60_000;
/** De quanto em quanto tempo as pipelines dos sistemas são procuradas de novo. */
const PIPELINES_EVERY_MS = 6 * 3_600_000;
/** A lista de modelos da IA é pedida de novo, ao abrir o app, quando tem mais que isto. */
const MODELS_EVERY_MS = 24 * 3_600_000;

/** O diário guarda o que as notas diziam por este tempo, para dar para desfazer uma mudança; depois, só o que aconteceu. */
const JOURNAL_WORDS_DAYS = 30;

/** As partes do retrato que ficam guardadas no disco: uma mudança em qualquer uma delas é gravada. */
/** O app de computador grava o arquivo de dados no máximo uma vez neste tempo; as mudanças do meio vão juntas na seguinte. */
export const SAVE_EVERY_MS = 1_000;

const KEPT = [
  'tasks',
  'inbox',
  'pending',
  'systems',
  'repositories',
  'settings',
  'variables',
  'brain',
  'azureProjects',
  'connections',
  'aiUsage',
  'spendLog',
  'focus',
  'briefing',
  'audit',
  'brainStudy',
  'alerts',
  'doneForYou',
  'workLog',
  'focusMode',
  'incidents',
  'databases',
  'databaseLog',
  'dependencies',
  'flowLog',
  'reviewLessons',
  'awsCost',
  'proof',
  'chatRequests',
  'didLog',
  'retro',
  'hotspots',
] as const satisfies ReadonlyArray<keyof Snapshot>;

let idSequence = 0;

/** Curto, ordenável pelo tempo e seguro num endereço: letras minúsculas e dígitos. */
function defaultNewId(prefix: string): string {
  idSequence = (idSequence + 1) % 1296;
  const random = Math.floor(Math.random() * 1296);
  return `${prefix}-${Date.now().toString(36)}${idSequence.toString(36).padStart(2, '0')}${random.toString(36).padStart(2, '0')}`;
}

const sameProblem = (a: AppProblem, b: AppProblem): boolean => JSON.stringify(a) === JSON.stringify(b);

export async function createEngine(options: EngineOptions): Promise<Engine> {
  const { store } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? defaultNewId;

  const loaded = await store.load();
  // As tarefas concluídas há muito tempo deixam o que os agentes fizeram num arquivo à parte: primeiro
  // ele vai para o disco; só então as tarefas emagrecem. Se o arquivo não pôde ser gravado, nada muda.
  let archived = false;
  if (!loaded.readOnly && store.archive) {
    const old = archiveOld(loaded.state.tasks, now());
    if (old.entries.length > 0) {
      try {
        await store.archive(old.entries);
        loaded.state = { ...loaded.state, tasks: old.tasks };
        archived = true;
      } catch (error) {
        options.onSaveFailed?.(error);
      }
    }
  }
  const given = options.services ?? {};
  // Uma conexão só é oferecida onde há um serviço para fazê-la.
  const available = new Set<ConnectionId>([
    ...(given.azure ? (['azure'] as const) : []),
    ...(given.ai ? (['copilot'] as const) : []),
    // A conexão "AWS" guarda o id `bedrock` por compatibilidade; não é uma IA.
    ...(given.aws ? (['bedrock'] as const) : []),
    ...(given.calendar ? (['calendar'] as const) : []),
    ...(given.teams ? (['teams'] as const) : []),
    ...(given.datadog ? (['datadog'] as const) : []),
    ...(given.repos ? (['folders'] as const) : []),
  ]);
  const fail = (error: unknown): void => options.onSaveFailed?.(error);

  // O Cérebro: as notas são arquivos próprios, e as contagens delas ficam guardadas com o resto dos dados.
  const brain = options.brain ?? createMemoryBrainStore();
  const nothing: BrainLoaded = { notes: [], journal: [], unreadable: [] };
  const brainLoaded = await brain.load(logSince(now().toISOString())).catch((error: unknown) => (fail(error), nothing));
  const oldNotes = loaded.state.oldBrain ?? [];
  let notes: BrainNote[] = brainLoaded.notes.map((file) => withCounts(file, loaded.state.brainStats[file.id]));
  /** Notas que ainda precisam ir para os próprios arquivos: até isso acontecer, o arquivo de dados as guarda. */
  let notMoved: BrainNote[] | undefined;
  /** As notas foram para os próprios arquivos agora há pouco: o arquivo de dados as solta na hora. */
  let moved = false;
  if (brainLoaded.notes.length === 0 && oldNotes.length > 0) {
    // Antes da 0.9.0 as notas ficavam guardadas com o resto dos dados. Elas vão para os próprios arquivos, uma vez só.
    notes = oldNotes;
    if (!loaded.readOnly) {
      await brain
        .save({ notes: oldNotes.map(fileOf), removed: [], events: [], pages: brainPages({ brain: oldNotes, systems: loaded.state.systems }) })
        .then(() => (moved = true))
        .catch((error: unknown) => {
          fail(error);
          notMoved = oldNotes;
        });
    }
  }

  let snapshot: Snapshot = withUnreadable(
    { ...toSnapshot(loaded.state, loaded.problems, available, now(), options.secretsKept), brain: notes, brainLog: brainLoaded.journal },
    brainLoaded.unreadable,
  );
  /** O que uma versão mais nova do app escreveu no topo do arquivo: gravado de volta como estava. */
  const extra = notMoved ? { ...loaded.state.extra, brain: notMoved } : loaded.state.extra;
  const listeners = new Set<() => void>();

  /* Guardar: uma gravação de cada vez, e o último retrato sempre ganha. */
  let saving: Promise<void> = Promise.resolve();
  let queued = false;
  /** Quando a última gravação começou (relógio do computador, não o do app), e como acordar a que espera. */
  let savedAt = Number.NEGATIVE_INFINITY;
  let wake: (() => void) | null = null;
  /** Alguém espera tudo estar no disco (o app fechando): as gravações não esperam o intervalo. */
  let hurry = 0;

  function keep(): void {
    if (queued || loaded.readOnly) return;
    queued = true;
    saving = saving.then(async () => {
      // No máximo uma gravação por SAVE_EVERY_MS: mudanças seguidas (um agente andando) vão juntas na próxima.
      const wait = (options.saveEveryMs ?? 0) - (Date.now() - savedAt);
      if (wait > 0 && hurry === 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake = null;
      }
      savedAt = Date.now();
      // O que mudou até este momento vai nesta gravação.
      queued = false;
      try {
        await store.save({ ...toPersisted(snapshot, now()), ...(extra ? { extra } : {}) });
      } catch (error) {
        fail(error);
      }
    });
  }

  /**
   * O que mudou no Cérebro é gravado na mesma fila que o resto: as notas que
   * mudaram (uma cujo arquivo diz o mesmo fica como está), as que se foram e as
   * linhas novas do diário.
   */
  function keepBrain(before: Snapshot, next: Snapshot): void {
    if (loaded.readOnly) return;
    const was = new Map(before.brain.map((note) => [note.id, note]));
    const changed = next.brain.filter((note) => was.get(note.id) !== note).map(fileOf);
    const still = new Set(next.brain.map((note) => note.id));
    const removed = before.brain.filter((note) => !still.has(note.id)).map((note) => note.id);
    const seen = new Set(before.brainLog.map((event) => event.id));
    const events = next.brainLog.filter((event) => !seen.has(event.id));
    if (changed.length === 0 && removed.length === 0 && events.length === 0) return;
    const pages = brainPages(next);
    saving = saving.then(async () => {
      try {
        await brain.save({ notes: changed, removed, events, pages });
      } catch (error) {
        fail(error);
      }
    });
  }

  /** "Pôr à prova", depois que existe. */
  let proofOwner: ProofActions | undefined;

  // A esteira (definida mais abaixo, depende dos agentes) anda a cada mudança.
  let esteira: ReturnType<typeof esteiraActions> | undefined;
  function update(incoming: Snapshot): void {
    // "Pôr à prova" é dono do próprio estado: um retrato de antes, gravado por outra parte, não apaga o que ele anotou.
    const proofNow = proofOwner?.current();
    const changed = proofNow !== undefined && incoming.proof !== proofNow ? { ...incoming, proof: proofNow } : incoming;
    if (changed === snapshot) return;
    const before = snapshot;
    // O que o app consegue fazer acompanha o que está conectado.
    const withFeatures = changed.connections === before.connections ? changed : { ...changed, features: featuresOf(changed.connections) };
    // Quem subiu o quê, quando e com qual aprovação: cada mudança de uma subida vira um registro do histórico.
    // Um alerta que aparece na Sala pela primeira vez vai para a caixa de avisos; a tarefa de que a pessoa
    // saiu ganha o pedaço em que foi a atual.
    // E a tarefa que mudou de etapa ganha uma marca, para o tempo em cada etapa ("Onde o trabalho espera").
    // E o que a pessoa fez depois de uma Subida conta para as receitas (`domain/habits/recipes`).
    const logged = withDidLog(before, withFlowLog(before, withWorkLog(before, withRoomAlerts(before, withAudit(before, withFeatures, context()), context()), context().now), context().now), context().now);
    // Os sinais do pré-mortem das Subidas vigiadas: o que disparou vira aviso, uma vez só.
    const next = withPremortemWatch(logged, context());
    snapshot = next;
    if (before.brain !== next.brain || before.brainLog !== next.brainLog) keepBrain(before, next);
    if (KEPT.some((key) => before[key] !== next[key])) keep();
    for (const listener of listeners) listener();
    // Ligado, ou uma conexão voltou: o que espera na fila do Automático pode seguir.
    if (next.features !== before.features || next.settings.automatic !== before.settings.automatic) queueMicrotask(() => automatic?.kick());
    // A esteira anda quando algo muda nas tarefas, nas execuções ou nos pedidos (a leitura acabou, a pipeline terminou, o ok chegou).
    if (next.tasks !== before.tasks || next.runs !== before.runs || next.chatRequests !== before.chatRequests) queueMicrotask(() => void esteira?.tick());
    // Projetos escolhidos, um clone novo, a IA permitida num sistema: o Cérebro lê o que mudou, sozinho.
    if (
      next.systems !== before.systems ||
      next.repositories !== before.repositories ||
      next.settings.learnAlone !== before.settings.learnAlone ||
      next.features.ai !== before.features.ai
    )
      queueMicrotask(() => study?.kick());
  }

  const context = (): ChangeContext => ({ now: now().toISOString(), newId });

  function apply<T>(changed: Changed<T>): T {
    update(changed.snapshot);
    return changed.result;
  }

  /** As variáveis que apontam para os modelos da IA local. */
  const LOCAL_AI_VARIABLES: ReadonlySet<string> = new Set(VARIABLES.filter((variable) => variable.group === 'local-ai').map((variable) => variable.name));

  if (moved || archived) keep();
  // Nada roda quando o app abre: uma pré-validação que ficou "rodando" foi interrompida quando ele fechou. O arquivo diz isso também.
  update(interruptAll(snapshot, context()));
  // Um período de trabalho ainda aberto também foi interrompido: termina quando foi visto por último, não agora.
  update(recoverFocus(snapshot, context()));
  // A caixa de avisos começa com o que a Sala já mostra, como visto: só o que aparecer daqui em diante é novidade.
  // Direto no retrato, sem gravar só por isso: vai para o arquivo junto da próxima mudança.
  if (snapshot.alerts === undefined) snapshot = seedAlerts(snapshot, context());

  // Os serviços de fora, vigiados: cada pedido conta para "o que já rodou de verdade", e o modo ensaio segura o que escreveria lá fora.
  const proof = proofActions({ read: () => snapshot, write: update, context, services: () => services });
  proofOwner = proof;
  const services = watchServices(given, proof.hooks);
  const connected = connectedActions({ read: () => snapshot, write: update, context, services });
  // "Validar com IA" e "Pode iniciar".
  const agents = agentActions({ read: () => snapshot, write: update, context, services });
  // "Conferir CloudFormation": o especialista em CloudFormation e API Gateway.
  const cloud = cloudCheckActions({ read: () => snapshot, write: update, context, services });
  // "Deixar os agentes fazerem": o fluxo de agentes de uma tarefa, um depois do outro.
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
  const solve = solveActions({ read: () => snapshot, write: update, context, runAgentFlow: flows.runAgentFlow });
  // O que parou quando o app fechou: "Retomar" e "Deixar assim" no Agora.
  const resume = resumeActions({
    read: () => snapshot,
    write: update,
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
  // A subida pelos ambientes: os pull requests, as pipelines e o que está agendado.
  // Uma pipeline de tarefa quebrou por código ou teste: o agente corrige sozinho (BUILD_CORRECAO_IA).
  const promotion = promotionActions({ read: () => snapshot, write: update, context, services, failureExplained: (runId) => void agents.fixBrokenBuild(runId) });
  // A esteira: várias tarefas andando juntas, cada uma na sua pista, até a homologação.
  const lanes = esteiraActions({
    read: () => snapshot,
    write: update,
    context,
    services,
    beginPlan: (taskId) => connected.beginPrevalidation(taskId),
    beginCode: (taskId) => agents.beginFix(taskId, { hold: true, draft: true }),
    stopWork: (taskId, station) => (station === 'plan' ? connected.cancelPrevalidation(taskId) : agents.stopAgentWork(taskId, 'fix')),
    sendHeldFix: (taskId) => agents.sendHeldFix(taskId),
    runPipeline: (input) => promotion.runPipeline(input),
  });
  esteira = lanes;
  // A Subida para produção: o de acordo, a branch de release, o pull request e a pipeline.
  const rehearsals = rehearsalActions({ read: () => snapshot, write: update, context, services });
  const branchHealth = branchHealthActions({ read: () => snapshot, write: update, context, services });
  const release = releaseActions({ read: () => snapshot, write: update, context, services, refreshRun: promotion.refreshRun });
  // A saúde de produção depois de uma Subida: os alarmes e os logs da AWS, por uma janela.
  const health = healthActions({ read: () => snapshot, write: update, context, services });
  // Erro em produção vira card: um alarme que dispara vira a tarefa de bug, o card e o fluxo do agente de bug.
  const incidents = incidentActions({
    read: () => snapshot,
    write: update,
    context,
    services,
    createCard: (taskId) => cards.createCard(taskId),
    runBugFlow: (taskId) => flows.runAgentFlow(taskId, 'bug'),
  });
  // A sala de guerra do incidente, o relatório pós-incidente e os cards de ação.
  const warRoom = warRoomActions({ read: () => snapshot, write: update, context, services, createCard: (taskId) => cards.createCard(taskId) });
  // O hotfix guiado: branch de produção, Subida fora da data e a volta para a dev.
  const hotfix = hotfixActions({ read: () => snapshot, write: update, context, services, createCard: (taskId) => cards.createCard(taskId) });
  // Script de banco com volta: a IA sugere, a pessoa salva, o pull request espera.
  const dbRevert = dbRevertActions({ read: () => snapshot, write: update, context, services });
  // O custo da AWS por sistema, pelo Cost Explorer, poucas vezes por dia.
  const awsCost = awsCostActions({ read: () => snapshot, write: update, context, services });
  // Os serviços no Datadog: o estado dos monitores e os erros nos logs, lidos de tempos em tempos.
  const datadog = datadogActions({ read: () => snapshot, write: update, context, services });
  // O próprio app: segredo barrado, levar os ajustes, avisos de conexão e a atualização automática.
  const appTools = appActions({ read: () => snapshot, write: update, context, services, appVersion: options.appVersion ?? '' });
  const appTimer = setInterval(() => void appTools.tick().catch(() => undefined), APP_TICK_MS);
  // A máquina do tempo: um retrato da Sala de tempos em tempos, só quando algo mudou.
  let lastFrameKey = '';
  const recordFrame = (): void => {
    if (!store.appendTimeline || loaded.readOnly) return;
    const frame = frameOf(snapshot, now());
    const key = frameKey(frame);
    if (key === lastFrameKey) return;
    lastFrameKey = key;
    void store.appendTimeline(frame).catch(() => undefined);
  };
  const timelineTimer = store.appendTimeline ? setInterval(recordFrame, TIMELINE_EVERY_MS) : undefined;
  const firstFrame = store.appendTimeline ? setTimeout(recordFrame, 60_000) : undefined;
  // Quanto o Maestro consulta: o que o app de computador contou entra no retrato a cada minuto.
  const usage = usageActions({ read: () => snapshot, write: update, context, services });
  const usageTimer = services.usage ? setInterval(() => usage.tick(), USAGE_EVERY_MS) : undefined;
  let checkedAt = 0;
  const firstAppTick = setTimeout(() => void appTools.tick().catch(() => undefined), 15_000);
  // Os bancos de dados: guardar, testar, o DBeaver, consultas só de leitura e "Analisar com o banco".
  const databases = databaseActions({ read: () => snapshot, write: update, context, services });
  // A estimativa pelo histórico: quanto tarefas parecidas que a pessoa já fez levaram.
  const estimates = estimateActions({ read: () => snapshot, write: update, context, services });
  // As bibliotecas velhas ou com falha conhecida de cada repositório, e o agente que as atualiza.
  const dependencies = dependencyActions({ read: () => snapshot, write: update, context, services });
  // Os pull requests em que a pessoa é revisora: lidos a cada poucos minutos, e a IA resume os novos.
  const reviewRequests = reviewRequestActions({ read: () => snapshot, write: update, context, services });
  // "Explica pra mim": um commit, pull request ou falha explicado pela IA, num clique.
  const explanations = explainActions({ read: () => snapshot, write: update, context, services });
  // Pessoas: avisar quem pediu, o roteiro da demo, a wiki viva e as perguntas ao histórico.
  // Fatiar o card grande, o plano da semana e o primeiro dia de quem chega.
  const planning = planningActions({ read: () => snapshot, write: update, context, services });
  // O ambiente de teste por PR: liga e desliga pela pipeline do time, e desliga sozinho o que não está em uso.
  const prEnv = prEnvironmentsActions({ read: () => snapshot, write: update, context, services });
  const people = peopleActions({ read: () => snapshot, write: update, context, services });
  // Aprender: as regras que a revisão aprendeu e a origem dos bugs.
  const learning = learningActions({ read: () => snapshot, write: update, context });
  // "Novidades": a IA resume o que mudou desde a última visita e explica o que mudou nos cards.
  const news = newsActions({ read: () => snapshot, write: update, context, services });
  // A branch de cada tarefa em andamento comparada com a de desenvolvimento.
  const freshness = freshnessActions({ read: () => snapshot, write: update, context, services });
  // Dev, homologação e produção comparadas: o que está adiante e falta antes.
  // O time: as branches de cada pessoa e os avisos de homologação, lidos do Azure DevOps.
  const team = teamActions({ read: () => snapshot, write: update, context, services });
  // As últimas execuções de cada pipeline, de todo mundo: a tela de Pipelines mostra onde cada uma parou.
  const pipelineHistory = pipelineHistoryActions({ read: () => snapshot, write: update, context, services });
  const risk = riskActions({ read: () => snapshot, services });
  const contents = releaseContentsActions({ read: () => snapshot, services, now: () => context().now });
  const commits = taskCommitsActions({ read: () => snapshot, services, now: () => context().now });
  // O caminho do card: o que a pessoa faz fora do Maestro ligado ao card, e o que vai para o Azure (com aprovação).
  const trail = trailActions({ read: () => snapshot, write: update, context, services, taskCommits: (taskId) => commits.taskCommits(taskId) });
  // Parado e prazos: quem a tarefa espera (e o card de outro time, vigiado), e o modo foco.
  const followUp = followUpActions({ read: () => snapshot, write: update, context, services });
  // "O fio": uma coisa por vez, trocar de tarefa sem perder onde parou, as tarefas de hoje.
  const thread = threadActions({ read: () => snapshot, write: update, context, services, sendToCards: () => sendToCards() });
  const start = startActions({ read: () => snapshot, write: update, context, services });
  // Qualidade antes da homologação: critérios em testes, quem é afetado, o tamanho do PR e a lista de pronto.
  const quality = qualityActions({ read: () => snapshot, write: update, context, services });
  // Depois da revisão antes do PR, a mudança é conferida (tamanho e quem é afetado): só Git e Cérebro.
  const codeReview = codeReviewActions({ read: () => snapshot, write: update, context, services, reviewed: (taskId) => void quality.checkChange(taskId).catch(() => undefined) });
  // O Cérebro se monta sozinho a partir dos projetos escolhidos: lidos quando o app abre, quando mudam e de tempos em tempos.
  const study = studyActions({ read: () => snapshot, write: update, context, services, now });
  const firstStudy = services.repos?.studyFacts ? setTimeout(() => void study.tick(), FIRST_STUDY_MS) : undefined;
  const studyTimer = services.repos?.studyFacts ? setInterval(() => void study.tick(), STUDY_EVERY_MS) : undefined;
  let pipelinesFoundAt = 0;
  const azureConnected = (): boolean => snapshot.connections.some((connection) => connection.id === 'azure' && connection.status === 'connected');
  /** Uma conferida: as pipelines (de vez em quando), as subidas agendadas, os pull requests e as execuções. */
  const checkPromotions = async (): Promise<void> => {
    // Na bateria, ou com o Azure DevOps perto do limite, a conferida espera mais entre uma e outra.
    if (!usage.due(PROMOTIONS_EVERY_MS, checkedAt, 'azure')) return;
    checkedAt = Date.now();
    // O trabalho em cada branch é contado só neste computador: não depende do Azure.
    await freshness.trackWork().catch(() => undefined);
    // A saúde de produção só precisa da AWS: segue olhando mesmo com o Azure fora.
    // A estimativa (as tarefas feitas aqui contam) e as bibliotecas (o clone e a internet) também não precisam do Azure.
    await estimates.tick().catch(() => undefined);
    await dependencies.tick().catch(() => undefined);
    // O Datadog só precisa dele mesmo.
    await datadog.tick().catch(() => undefined);
    // O grupo de homologação só precisa do Teams: posta o que chegou em homologação e lê os 👍 e as planilhas.
    await homolog.tick().catch(() => undefined);
    // O piloto do card: cobranças, lembretes do PR, o conserto da homologação e o resumo para aprovar pelo Teams.
    await pilot.tick().catch(() => undefined);
    // O lembrete da mensagem de status e o custo da AWS não precisam do Azure.
    await warRoom.tick().catch(() => undefined);
    await awsCost.tick().catch(() => undefined);
    if (!azureConnected()) {
      await health.tick().catch(() => undefined);
      await incidents.tick().catch(() => undefined);
      // Os agentes que só precisam deste computador (a branch em dia, por exemplo) seguem.
      void autopilot.tick();
      return;
    }
    if (Date.now() - pipelinesFoundAt > PIPELINES_EVERY_MS) {
      pipelinesFoundAt = Date.now();
      await promotion.findPipelines().catch(() => undefined);
    }
    await promotion.tick().catch(() => undefined);
    await release.tick().catch(() => undefined);
    await hotfix.tick().catch(() => undefined);
    await health.tick().catch(() => undefined);
    await incidents.tick().catch(() => undefined);
    await reviewRequests.refresh().catch(() => undefined);
    // Depois dos PRs para revisar: um PR que fechou desliga o ambiente dele.
    await prEnv.tick().catch(() => undefined);
    // O que as subidas marcaram nos cards (juntado em dev, em produção) vai para o Azure.
    await board.send();
    await freshness.tick().catch(() => undefined);
    await team.tick().catch(() => undefined);
    await pipelineHistory.tick().catch(() => undefined);
    // Depois do time e das execuções: o estado que o caminho do card sugere, a conferência de produção, os pacotes.
    await trail.tick().catch(() => undefined);
    // Cards que chegam prontos: rascunhos para aprovar e cards em dia (definidos mais abaixo).
    try {
      await cardsAhead.tick();
    } catch {
      // Na próxima conferida.
    }
    // Os cards de outros times que as tarefas esperam: cada um a cada poucos minutos.
    await followUp.refreshWaitingCards().catch(() => undefined);
    // Os agentes automáticos: não seguram a próxima conferida (um trabalho da IA pode levar minutos).
    void autopilot.tick();
  };
  // Sem o Azure, ainda há o que olhar: a saúde e os alarmes de produção (AWS), a estimativa e as bibliotecas.
  const watching = Boolean(services.azure || services.health || services.dependencies);
  const promotionTimer = watching ? setInterval(() => void checkPromotions(), PROMOTIONS_EVERY_MS) : undefined;
  const firstPromotionCheck = watching ? setTimeout(() => void checkPromotions(), 5_000) : undefined;
  // A lista de modelos da IA conectada, quando ainda não há uma ou ela tem mais de um dia: cada agente escolhe o dele por ela.
  const firstModels = setTimeout(() => {
    const linked = snapshot.connections.some((connection) => connection.id === 'copilot' && connection.status === 'connected');
    const fetchedAt = snapshot.settings.modelCatalogs?.copilot?.fetchedAt;
    const old = !fetchedAt || now().getTime() - new Date(fetchedAt).getTime() > MODELS_EVERY_MS;
    if (linked && old && available.has('copilot')) void connected.refreshAiModels().catch(() => undefined);
  }, 8_000);
  const automatic = autoActions({ read: () => snapshot, write: update, context, services, connected });
  const cards = cardActions({
    read: () => snapshot,
    write: update,
    context,
    services,
    arrived: (taskIds) => automatic.cardsArrived(taskIds),
    kept: () => saving,
  });
  // O grupo de homologação no Teams: o post com o roteiro, as respostas de quem testa e o de acordo que vem delas.
  const homolog = homologGroupActions({
    read: () => snapshot,
    write: update,
    context,
    services,
    writeTestPlan: (taskId) => agents.beginTestPlan(taskId).done,
    recordConsent: (input) => release.recordConsent(input),
  });
  // O agente do Teams: as mensagens novas viram pedidos (e tarefas, com o Automático) sozinhas.
  const teams = teamsActions({
    homolog,
    // O piloto do card: a resposta que a tarefa esperava e o recado sobre um card que já existe.
    pilot: { received: (batch) => pilot.teamsReceived(batch), followUp: (taskId, batch) => pilot.followUp(taskId, batch) },
    read: () => snapshot,
    write: update,
    context,
    services,
    received: (inboxId) => automatic.received(inboxId),
    createCard: (taskId) => cards.createCard(taskId),
  });
  // A IA local: os arquivos dela e o "Testar". O que está no computador é lido logo depois
  // de o motor ser entregue: um arquivo apontado em Administração é lido pelo motor.
  const localAi = localAiActions({ read: () => snapshot, write: update, services });
  // A voz: o que a pessoa diz, como texto (o modelo dela é um dos arquivos da IA local).
  const voice = voiceActions({ services, ready: () => localAi.voiceReady() });
  let firstLook: ReturnType<typeof setTimeout> | undefined;
  let voiceLook: ReturnType<typeof setTimeout> | undefined;
  if (services.localAi) {
    update({ ...snapshot, localAi: { search: {}, gardener: {}, voice: {} } });
    firstLook = setTimeout(() => void localAi.refresh().catch(fail), 0);
    if (options.prepareVoice) {
      voiceLook = setTimeout(() => {
        if (snapshot.settings.localAi.voice && !snapshot.localAi?.voice.model) void localAi.voiceReady().catch(() => undefined);
      }, PREPARE_VOICE_MS);
    }
  }
  // O que o app escreve nos cards da pessoa: o estado, as horas e o "onde parei".
  const board = boardActions({ read: () => snapshot, write: update, context, services, kept: () => saving });
  /** O que estiver esperando por um card vai agora; o que não puder espera a próxima vez. */
  const sendToCards = (): void => void board.send();
  // "Criar card falando": a fala vira rascunho de cards; só o "Criar" da pessoa escreve no Azure.
  const spokenCards = spokenCardsActions({
    read: () => snapshot,
    write: update,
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
  // A busca do agente no modal de criar card: board, pedidos, código, banco, logs e histórico (só leitura).
  const research = cardResearchActions({ read: () => snapshot, write: update, context, services, history: () => estimates.history() });
  const cardWriting = cardWritingActions({ read: () => snapshot, write: update, context, services });
  // A conversa com o Maestro: responde com os fatos do app e guarda o que pede para escrever fora, esperando aprovação.
  // "Reorganizar o board": o Maestro como PO; as mudanças viram pedidos "Para aprovar" e só o ok da pessoa as aplica.
  // "Todo o board" (Tarefas): ler os cards de todo mundo e pôr responsável, só pelo "Confirmar" da pessoa.
  const allCardsApi = allCardsActions({ read: () => snapshot, services, refreshCards: () => cards.refreshCards() });
  const reorganizeHost = {
    read: () => snapshot,
    write: update,
    context,
    services,
    cardStatus: (cardId: number) => board.cardStatus(cardId),
    setCardState: (cardId: number, state: string, rev: number) => board.setCardState(cardId, state, rev),
    createSpokenCards: (draft: Parameters<typeof spokenCards.createSpokenCards>[0]) => spokenCards.createSpokenCards(draft),
    refreshCards: () => cards.refreshCards(),
  };
  const chat = chatActions({ read: () => snapshot, write: update, context, services, commentOnCard: (taskId, text) => cardWriting.commentOnCard(taskId, text), makeIncidentCard: (incidentId) => incidents.makeIncidentCard(incidentId), concludeTask: (taskId) => board.concludeTask(taskId), tellRequester: (taskId) => people.tellRequester(taskId, 'told'), publishAgentsMd: (repositoryId, text) => agentsMd.publishAgentsMd(repositoryId, text), reorganize: reorganizeWriters(reorganizeHost), sendHours: (entries) => myDay.sendHours(entries), linkArtifacts: (taskId, links) => trail.linkArtifacts(taskId, links), createDraft: (request) => cardsAhead.approveDraft(request), updateStory: (request) => cardsAhead.updateStory(request), sendLane: (taskId) => lanes.sendLane(taskId) });
  // O piloto do card (18/12): a próxima etapa pronta, as respostas do Teams, o conserto da homologação e o resumo para aprovar.
  const pilot = pilotActions({ read: () => snapshot, write: update, context, services, approve: (id) => chat.approveChatRequest(id), refuse: (id) => chat.refuseChatRequest(id), openEditor: (taskId) => start.openTaskInEditor(taskId), startSolve: (taskId) => solve.startSolve(taskId) });
  const reorganize = reorganizeActions({ ...reorganizeHost, approve: (requestId) => chat.approveChatRequest(requestId) });
  const habits = habitsActions({ read: () => snapshot, write: update, context, services });
  // IA que pensa antes (a especificação, o pré-mortem) e ver o tempo (arquivos quentes, a previsão).
  const spec = specActions({ read: () => snapshot, write: update, context, services });
  const premortem = premortemActions({ read: () => snapshot, write: update, context, services, assessRisk: (input) => risk.assessRisk(input) });
  const runbook = runbookActions({ read: () => snapshot, write: update, context, services, assessRisk: (input) => risk.assessRisk(input) });
  const dbPackage = dbPackageActions({ read: () => snapshot, services, now: () => context().now });
  const hotspots = hotspotsActions({ read: () => snapshot, write: update, context, services });
  const forecast = forecastActions({ read: () => snapshot, context, services });
  // Perguntas rápidas do Copilot: quem pega este card.
  const decisions = decisionActions({ read: () => snapshot, services });
  const compare = compareActions({ read: () => snapshot, write: update, context, services });
  const agentsMd = agentsMdActions({ read: () => snapshot, write: update, context, services });
  const vscode = vscodeAgentsActions({ read: () => snapshot, write: update, services });
  // Os agentes do VS Code: liga ao host deste computador, se a pessoa guardou o endereço.
  vscode.start();
  // As sessões do Copilot no VS Code: lidas do disco (só leitura) e ligadas a commit, branch, pedido e card.
  const codeSessions = codeSessionsActions({ read: () => snapshot, write: update, context, services, approve: (requestId) => chat.approveChatRequest(requestId), autoPropose: true });
  // Cards que chegam prontos: o Maestro deixa rascunhos em "Para aprovar" e propõe o card em dia.
  const cardsAhead = cardsAheadActions({ read: () => snapshot, write: update, context, services, spoken: spokenCards, linkSession: (sessionId, cardId) => codeSessions.decideCodeSession({ sessionId, link: { cardId } }) });
  const codeSessionsFirst = loaded.readOnly ? undefined : setTimeout(() => void codeSessions.tick(), 15_000);
  const codeSessionsTimer = loaded.readOnly ? undefined : setInterval(() => void codeSessions.tick(), CODE_SESSIONS_EVERY_MS);
  // A caixa de avisos e o "Desfazer" do que os agentes fizeram sozinhos.
  const inbox = inboxActions({ read: () => snapshot, write: update, context, services, undoTask: (taskId) => automatic.undoTask(taskId), sendToCards });
  // "Meu dia": as horas no card e a passagem de bastão.
  const myDay = myDayActions({ read: () => snapshot, write: update, context, services });
  // Os agentes automáticos: o que o app faz sozinho, no modo que a pessoa escolheu na tela Agentes.
  const autopilot = autopilotActions({ read: () => snapshot, write: update, context, services, agents, freshness, sendToCards, refill: true });
  // As notas que a pessoa muda na pasta do Cérebro, num editor, são dela: o app as aceita.
  const stopWatching = loaded.readOnly ? undefined : brain.watch?.((outside) => update(brainFromOutside(snapshot, outside, context())));
  // O que estava na fila do Automático quando o app fechou continua; o que foi interrompido é dito como tal.
  automatic.resume();
  // O que esperava por um card quando o app fechou vai agora.
  sendToCards();

  return {
    getSnapshot: () => snapshot,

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
    async discardInboxItem(id) {
      update(change.discardInboxItem(snapshot, id));
    },
    async convertInboxItem(id, draft) {
      // Sem card: a tarefa vive neste computador.
      return apply(change.convertInboxItem(snapshot, id, draft, context()));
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
      const left = snapshot.focus?.taskId;
      update(focusTask(snapshot, taskId, how, context()));
      sendToCards();
      // Saiu de uma tarefa sem dizer onde parou: a IA escreve, pelo que a branch mudou.
      if (left && left !== taskId) void autopilot.leftTask(left);
    },
    previewConclude: board.previewConclude,
    cardStatus: board.cardStatus,
    setCardState: board.setCardState,
    allCards: allCardsApi.allCards,
    allCardsFacets: allCardsApi.allCardsFacets,
    assignCards: allCardsApi.assignCards,
    concludeTask: board.concludeTask,
    undoCardMove: board.undoCardMove,
    requestReview: codeReview.requestReview,
    suggestTestCommands: codeReview.suggestTestCommands,
    writeAcceptanceTests: quality.writeAcceptanceTests,
    stopAcceptanceTests: quality.stopAcceptanceTests,
    placeAcceptanceTests: quality.placeAcceptanceTests,
    checkChange: quality.checkChange,
    markImpactChecked: quality.markImpactChecked,
    tickDoneItem: quality.tickDoneItem,
    suggestSplit: quality.suggestSplit,
    rollbackRelease: release.rollbackRelease,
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
      // O retrato de agora entra antes, para a régua chegar até o presente.
      recordFrame();
      const kept = (await store.readTimeline?.(day)) ?? { days: [], frames: [] };
      return timelineDay(kept.days, kept.day ?? dayOf(now().toISOString()), kept.frames, kept.before);
    },
    chatAsk: chat.chatAsk,
    requestFromChat: chat.requestFromChat,
    editChatRequest: chat.editChatRequest,
    approveChatRequest: chat.approveChatRequest,
    refuseChatRequest: chat.refuseChatRequest,
    ...habits,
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
    startPrEnvironment: prEnv.startPrEnvironment,
    stopPrEnvironment: prEnv.stopPrEnvironment,
    keepPrEnvironment: prEnv.keepPrEnvironment,
    // A caixa "Para aprovar" (`domain/control/consent`): o que o Maestro faria sozinho só vai com o ok da pessoa.
    retryFlakyRun: promotion.retryFlakyRun,
    async resolveLogLeak(runId) {
      update(resolveLogLeak(snapshot, runId, now().toISOString()));
    },
    attachDossier: dossierActions({ read: () => snapshot, write: update, context, services }).attachDossier,
    ...securityActions({ read: () => snapshot, write: update, context, services }),
    async sendCardChanges(taskId) {
      await board.send(taskId);
      await homolog.sendCardNotes(taskId);
    },
    async dismissApprovals(keys) {
      // Recusar um pedido da conversa no sino é o mesmo que "Não enviar" no chat: os dois lugares mostram igual.
      for (const key of keys) {
        const id = /^chat-request:(.+)@/.exec(key)?.[1];
        if (id) await chat.refuseChatRequest(id);
        // Recusar o pedido de um agente do VS Code responde "não" lá.
        const pending = /^vscode:(.+)@[^@]+$/.exec(key)?.[1];
        if (pending) await vscode.answerVsCodeAgent(pending, false).catch(() => undefined);
        // Recusar um pedido (do Teams ou anotado) é desconsiderá-lo: sai também de Minhas tarefas.
        const inboxId = /^request:(.+)@[^@]+$/.exec(key)?.[1];
        if (inboxId) snapshot = change.discardInboxItem(snapshot, inboxId);
      }
      update(withDismissed(snapshot, keys.filter((key) => !key.startsWith('chat-request:') && !key.startsWith('vscode:'))));
    },
    async promote(input) {
      await promotion.promote(input);
      void promotion.tick().catch(() => undefined);
    },
    async rehearse(input) {
      await rehearsals.rehearse(input);
    },
    async plantDefects(taskId) {
      await rehearsals.plantDefects(taskId);
    },
    checkReach: (taskIds) => branchHealth.checkReach(taskIds),
    findDeadBranches: () => branchHealth.findDeadBranches(),
    askDeleteBranches: (input) => branchHealth.askDeleteBranches(input),
    recordClientValidation: promotion.recordClientValidation,
    promoteAnyway: promotion.promoteAnyway,
    reviewPromotionAgain: promotion.reviewPromotionAgain,
    recordConsent: release.recordConsent,
    createRelease: release.createRelease,
    acceptReleaseGuard: release.acceptReleaseGuard,
    cancelRelease: release.cancelRelease,
    rescheduleRelease: release.rescheduleRelease,

    runPipeline: promotion.runPipeline,
    savePipelineStages: promotion.savePipelineStages,

    async saveSystem(system) {
      const before = snapshot.systems.find((candidate) => candidate.id === system.id);
      update(change.saveSystem(snapshot, system));
      // Um repositório que passou a ser usado tem as pipelines dele procuradas já, sem esperar a próxima volta.
      const added = system.repositoryIds.some((id) => !before?.repositoryIds.includes(id));
      if (added && azureConnected()) {
        pipelinesFoundAt = Date.now();
        void promotion.findPipelines().catch(() => undefined);
      }
    },
    async saveRepository(repository) {
      update(change.saveRepository(snapshot, repository));
    },
    repositoryBranches: (repositoryIds) => repositoryBranches(snapshot, services, repositoryIds),
    async saveSettings(patch) {
      update(change.saveSettings(snapshot, patch));
      // Ligou ou desligou o acompanhamento das sessões do VS Code: lê (ou some) já.
      if ('codeSessions' in patch) void codeSessions.tick();
    },

    async setCardsProject(project) {
      update(setCardsProject(snapshot, project));
      // Os cards passam a vir de outro lugar: lidos de novo já, sem esperar a próxima volta.
      if (azureConnected()) void cards.refreshCards().finally(sendToCards).catch(() => undefined);
    },

    ...connected,
    async connect(id, input) {
      await connected.connect(id, input);
      // Teams conectado: a primeira leitura vem na hora, sem esperar o próximo minuto.
      if (id === 'teams' || id === 'calendar') void teams.refreshTeams().catch(() => undefined);
      // Datadog conectado: a Sala mostra os serviços na hora.
      if (id === 'datadog') void datadog.refreshDatadog().catch(() => undefined);
    },
    async disconnect(id) {
      await connected.disconnect(id);
      if (id === 'datadog' && snapshot.datadog) update({ ...snapshot, datadog: undefined });
    },
    refreshTeams: teams.refreshTeams,
    homologGroups: homolog.homologGroups,
    postToHomologGroup: homolog.postToHomologGroup,
    async sendTestScript(taskId) {
      // Com o grupo de homologação escolhido e o Teams conectado, o roteiro vai para o grupo; senão, para o card, como antes.
      if (homolog.groupChatId() && snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected')) {
        await homolog.postToHomologGroup(taskId);
        return;
      }
      await agents.sendTestScript(taskId);
    },
    refreshDatadog: datadog.refreshDatadog,
    checkForReal: proof.checkForReal,
    setRehearsal: proof.setRehearsal,
    clearRehearsed: proof.clearRehearsed,
    saveDatabase: databases.saveDatabase,
    removeDatabase: databases.removeDatabase,
    testDatabase: databases.testDatabase,
    findDbeaverConnections: databases.findDbeaverConnections,
    importDbeaverConnections: databases.importDbeaverConnections,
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
    assessRisk: risk.assessRisk,
    releaseContents: contents.releaseContents,
    taskCommits: commits.taskCommits,
    async sendTaskChanges(taskId) {
      // O que estava sem commit vai junto, com a mensagem da IA (agente "Mensagem de commit").
      await autopilot.commitBeforeSend(taskId).catch(() => undefined);
      return freshness.sendTaskChanges(taskId);
    },
    cardMessageAction: autopilot.cardMessageAction,
    useBranchResolution: autopilot.useBranchResolution,
    sendReviewReplies: autopilot.sendReviewReplies,
    refreshTeam: team.refreshTeam,
    refreshPipelineRuns: pipelineHistory.refreshPipelineRuns,
    createHomologNotice: team.createHomologNotice,
    endHomologNotice: team.endHomologNotice,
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
    makeIncidentCard: incidents.makeIncidentCard,
    ignoreIncident: incidents.ignoreIncident,
    openWarRoom: warRoom.openWarRoom,
    addIncidentNote: warRoom.addIncidentNote,
    incidentStatusSent: warRoom.incidentStatusSent,
    closeIncident: warRoom.closeIncident,
    makeIncidentActionCards: warRoom.makeIncidentActionCards,
    startHotfix: hotfix.startHotfix,
    shipHotfix: hotfix.shipHotfix,
    bringBackHotfix: hotfix.bringBackHotfix,
    suggestDbRevert: dbRevert.suggestDbRevert,
    saveDbRevert: dbRevert.saveDbRevert,
    rollbackDatabaseDone: dbRevert.rollbackDatabaseDone,
    refreshAwsCost: awsCost.refreshAwsCost,
    estimateTask: estimates.estimateTask,
    checkDependencies: dependencies.checkDependencies,
    updateDependencies: dependencies.updateDependencies,
    stopAgentFlow: flows.stopAgentFlow,
    continueAgentFlow: flows.continueAgentFlow,
    studyBrain: study.studyAgain,
    markAlertsRead: inbox.markAlertsRead,
    markAlertUnread: inbox.markAlertUnread,
    muteAlertGroup: inbox.muteAlertGroup,
    undoDone: inbox.undoDone,
    recordAlert: inbox.recordAlert,
    makeTask: automatic.makeTask,
    undoTask: automatic.undoTask,
    editTask: automatic.editTask,
    allowSecretFindings: appTools.allowSecretFindings,
    dismissSecretScan: appTools.dismissSecretScan,
    exportSettings: appTools.exportSettings,
    previewSettingsImport: appTools.previewSettingsImport,
    importSettings: appTools.importSettings,
    checkForUpdates: appTools.checkForUpdates,
    installUpdate: appTools.installUpdate,
    refreshConnectionWatch: appTools.refreshConnectionWatch,
    setTokenExpiry: appTools.setTokenExpiry,
    dispose() {
      clearInterval(appTimer);
      clearTimeout(codeSessionsFirst);
      clearInterval(codeSessionsTimer);
      if (timelineTimer) clearInterval(timelineTimer);
      if (firstFrame) clearTimeout(firstFrame);
      clearInterval(usageTimer);
      clearTimeout(firstAppTick);
      appTools.dispose();
      clearTimeout(firstLook);
      clearTimeout(firstStudy);
      clearInterval(studyTimer);
      study.dispose();
      stopWatching?.();
      automatic.dispose();
      teams.dispose();
      autopilot.dispose();
      connected.dispose();
      agents.dispose();
      cloud.dispose();
      promotion.dispose();
      release.dispose();
      health.dispose();
      incidents.dispose();
      datadog.dispose();
      databases.dispose();
      dependencies.dispose();
      reviewRequests.dispose();
      explanations.dispose();
      news.dispose();
      quality.dispose();
      clearInterval(promotionTimer);
      clearTimeout(firstPromotionCheck);
      clearTimeout(firstModels);
      clearTimeout(voiceLook);
    },
    ...cards,
    chooseLocalAiFiles: localAi.chooseLocalAiFiles,
    cancelLocalAi: localAi.cancelLocalAi,
    removeLocalAi: localAi.removeLocalAi,
    downloadLocalAi: localAi.downloadLocalAi,
    testLocalAi: localAi.testLocalAi,
    ...voice,
    ...followUp,
    ...thread,
    // Um modelo apontado em Administração (IA_LOCAL_MODELO, IA_LOCAL_BUSCA) vale na hora, sem abrir o app de novo.
    async setVariable(name, value) {
      await connected.setVariable(name, value);
      if (services.localAi && LOCAL_AI_VARIABLES.has(name)) await localAi.refresh().catch(fail);
      if (name === 'VSCODE_AGENT_HOST') await vscode.refresh().catch(fail);
    },
    async importVariables(text) {
      const imported = await connected.importVariables(text);
      if (services.localAi) await localAi.refresh().catch(fail);
      return imported;
    },
    // Cada leitura dos cards também é a hora em que vai o que espera por eles.
    // Os pull requests para revisar são lidos junto, sem segurar a resposta: cada um aparece quando chega.
    refreshCards: () => {
      void reviewRequests.refresh(true);
      return cards.refreshCards().finally(sendToCards);
    },

    async bringBackArchived(taskId) {
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task?.archivedAt) return;
      const fields = (await store.readArchive?.(taskId)) ?? {};
      update({ ...snapshot, tasks: snapshot.tasks.map((each) => (each.id === taskId ? bringBack(each, fields, now()) : each)) });
    },

    async flush() {
      // Quem pede para guardar agora (o app fechando) não espera o intervalo.
      hurry += 1;
      try {
        // Uma mudança feita durante uma gravação põe outra na fila; espera até não sobrar nenhuma.
        for (;;) {
          wake?.();
          const seen = saving;
          await seen;
          if (seen === saving) return;
        }
      } finally {
        hurry -= 1;
      }
    },

    async tendBrain({ signal, localAi = false } = {}) {
      if (loaded.readOnly) return;
      const check = services.repos?.pathExists;
      if (check) {
        const holding: string[] = [];
        for (const note of snapshot.brain) {
          if (note.status !== 'active' || note.paths.length === 0) continue;
          const roots = snapshot.repositories.filter((repository) => note.repositoryIds.includes(repository.id) && repository.localPath).map((each) => each.localPath);
          if (roots.length === 0) continue;
          let missing: string | undefined;
          for (const path of note.paths) {
            let found = false;
            for (const root of roots) if (await check(root, path).catch(() => true)) found = true;
            if (!found) missing ??= path;
          }
          if (missing) update(markMissing(snapshot, note.id, missing, context(), 'gardener'));
          else holding.push(note.id);
        }
        update(checked(snapshot, holding, context()));
      }
      update(tendNotes(snapshot, context()));
      if (localAi && services.localAi) {
        const thinking = signal ?? AbortSignal.timeout(ROUND_TIMEOUT_MS);
        try {
          await localAiRound({ read: () => snapshot, write: update, services, context, now }, thinking);
        } finally {
          // A rodada acabou: o processo e a memória dele vão embora agora.
          services.localAi.release();
        }
      }
      const before = new Date(now().getTime() - JOURNAL_WORDS_DAYS * 24 * 60 * 60 * 1000).toISOString();
      saving = saving.then(async () => {
        try {
          await brain.compact?.(before);
          // As páginas dizem o que as notas dizem agora: um sistema renomeado, uma nota em uso de novo.
          await brain.save({ notes: [], removed: [], events: [], pages: brainPages(snapshot) });
        } catch (error) {
          fail(error);
        }
      });
      await saving;
    },

    setSecretPresence(name, kept) {
      update(withDatabasePassword(setSecretPresence(snapshot, name, kept), name, kept));
    },

    recordDatabaseQuery: databases.recordDatabaseQuery,
    recordCloudEvidence: cloud.recordCloudEvidence,
    proofHooks: () => proof.hooks,

    recordTokens(tokens) {
      const next = withTokens(snapshot, tokens, context().now);
      if (next !== snapshot) update(next);
    },

    suggestBrainNote(lesson) {
      if (snapshot.settings.agentMemory === false) return { kept: false, why: 'off' };
      const task = lesson.taskId ? snapshot.tasks.find((each) => each.id === lesson.taskId) : undefined;
      const repository = lesson.repository ? snapshot.repositories.find((each) => each.name.toLowerCase() === lesson.repository!.trim().toLowerCase()) : undefined;
      const path = repository && lesson.path ? lesson.path.replace(/\\/g, '/').replace(/^\/+/, '').trim() : '';
      const changed = suggestNote(
        snapshot,
        {
          kind: lesson.kind ?? 'how-to',
          text: lesson.text,
          systemId: task?.systemId ?? (repository ? snapshot.systems.find((system) => system.repositoryIds.includes(repository.id))?.id : undefined),
          repositoryIds: repository ? [repository.id] : [],
          paths: path && !path.includes('..') ? [path] : [],
          source: { kind: 'code', ...(task ? { taskId: task.id } : {}) },
        },
        lesson.agent,
        context(),
      );
      update(changed.snapshot);
      return changed.result;
    },

    setProblem(problem, present) {
      const without = snapshot.problems.filter((candidate) => !sameProblem(candidate, problem));
      const has = without.length !== snapshot.problems.length;
      if (has === present) return;
      update({ ...snapshot, problems: present ? [...without, problem] : without });
    },
  };
}
