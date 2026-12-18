import { prevalidationKey } from '../../domain/ai/prevalidation';
import { laneModelOf } from '../../domain/ai/esteira';
import type { ClonedRepositories, ConnectInput, MaestroApi, ImportedConfiguration, Snapshot } from '../../contracts/api';
import { parseDatadogUrl } from '../../domain/delivery/datadog';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { AiProviderId, BrainNote, ConnectableId, ConnectionStep, PrevalidationProblem, RepositoryDef, Task } from '../../domain/model';
import { modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import { noteLabel, pickNotes, similarOf, similarTasks, systemSummary } from '../../domain/brain/brain-search';
import type { Candidate } from '../../domain/brain/brain-judge';
import { withAutomaticCredits } from '../../domain/tasks/usage';
import { checkVariable, exportVariables, importVariables, variableValue } from '../../domain/connections/variables';
import * as brain from '../../domain/brain/brain-state';
import * as connected from '../../domain/connections/connected-state';
import { cardsProjectOf, setCardsProject } from '../../domain/connections/cards-project';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { meaningFor } from '../brain/meaning';
import { CloneError, ConnectError, NotAvailableError, PrevalidationError, isAbort } from '../ports';
import type { AzureDiscovery, AzureSignIn, RememberIdea, Services } from '../ports';
import { guideText } from '../../domain/ai/agent-guides';
import { adoptSharedSystems, sharedChoices } from '../app/settings-transfer';

/** As regras do pré-validador escritas pela pessoa na tela Agentes, quando há alguma. */
const instructionsFor = (snapshot: { settings: Parameters<typeof guideText>[0] }): { instructions?: string } => {
  const instructions = guideText(snapshot.settings, 'prevalidator');
  return instructions ? { instructions } : {};
};

/**
 * Como o "Conectar", a pré-validação e o Cérebro funcionam, escrito uma vez só
 * para a versão de exemplo e para o app de verdade. Quem o hospeda entrega o
 * retrato do app (para ler e para substituir) e os serviços; o app de
 * computador entrega os de verdade, o protótipo e os testes entregam os de
 * mentira.
 *
 * Um trabalho longo (um login que espera a pessoa, uma IA lendo código por
 * minutos) mostra o progresso no retrato, pode ser parado e nunca sobrescreve
 * algo mais novo: uma pré-validação só vai para a tarefa se ainda for a mais
 * recente da tarefa.
 */

export interface ConnectedHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** De quanto em quanto tempo o que a IA está lendo é escrito no retrato. */
  progressEveryMs?: number;
  /** Quanto tempo uma pré-validação pode levar antes de ser parada. */
  prevalidationTimeoutMs?: number;
}

export type ConnectedActions = Pick<
  MaestroApi,
  | 'connect'
  | 'disconnect'
  | 'testConnection'
  | 'findRepositories'
  | 'cloneRepositories'
  | 'removeSystem'
  | 'setVariable'
  | 'exportVariables'
  | 'importVariables'
  | 'prevalidateTask'
  | 'cancelPrevalidation'
  | 'judgeFinding'
  | 'saveNote'
  | 'removeNote'
  | 'undoBrainEvent'
  | 'resolveReview'
  | 'restoreNote'
  | 'seenCard'
  | 'refreshMeetings'
  | 'refreshAiModels'
> & {
  /**
   * Começa a ler o código de uma tarefa. O que ela devolve se resolve quando a
   * leitura termina, de qualquer jeito que termine; o Automático espera isso
   * para começar a próxima.
   */
  beginPrevalidation(taskId: string, options?: { automatic?: boolean }): { done: Promise<void> };
  /** Para tudo o que está em andamento: o app está fechando. As pré-validações ficam guardadas como "interrompidas". */
  dispose(): void;
};

const PROGRESS_EVERY_MS = 700;
/** Ler um pedido é rápido; passado este tempo, a IA não é mais esperada. */
export const ORGANIZE_TIMEOUT_MS = 90_000;
/** Problemas que são da conexão com o Copilot, não deste pedido: a pessoa tem algo a consertar. */
export const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set([
  'copilot-policy',
  'copilot-no-seat',
  'token-invalid',
  'github-login-failed',
  'engine-blocked',
  'aws-credentials',
  'aws-login-permission',
]);
const PREVALIDATION_TIMEOUT_MS = 6 * 60_000;
const DEFAULT_CREDITS = 50;

/** O que é dito à IA sobre uma tarefa, como um texto só, para perceber quando ela mudou durante a leitura. */
const askedOf = (task: Task): string => JSON.stringify([task.title, task.summary, task.acceptance]);

export function connectedActions(host: ConnectedHost): ConnectedActions {
  const { services } = host;
  const read = host.read;
  const write = host.write;
  const progressEveryMs = host.progressEveryMs ?? PROGRESS_EVERY_MS;
  const timeoutMs = host.prevalidationTimeoutMs ?? PREVALIDATION_TIMEOUT_MS;

  /** Um "Conectar" em andamento, por conexão. */
  const connecting = new Map<ConnectableId, AbortController>();
  /** Pré-validações em andamento, por tarefa. */
  const runs = new Map<string, { runId: string; controller: AbortController }>();
  /** O que o Azure mostrou, guardado enquanto a pessoa escolhe os projetos. */
  let found: { signedIn: AzureSignIn; discovery: AzureDiscovery } | null = null;
  let disposed = false;

  const need = <T>(service: T | undefined, what: string): T => {
    if (!service) throw new NotAvailableError(what);
    return service;
  };

  const problemOf = (error: unknown): { kind: ConnectError['kind']; detail?: string } =>
    error instanceof ConnectError ? { kind: error.kind, detail: error.detail } : { kind: 'unexpected', detail: String((error as Error)?.message ?? error) };

  /** Começa um "Conectar", parando um que já estava em andamento para a mesma conexão. */
  function begin(id: ConnectableId): AbortSignal {
    connecting.get(id)?.abort();
    const controller = new AbortController();
    connecting.set(id, controller);
    return controller.signal;
  }

  const stepper =
    (id: ConnectableId, signal: AbortSignal) =>
    (step: ConnectionStep): void => {
      if (signal.aborted) return;
      const current = connected.connectionOf(read(), id);
      write(connected.patchConnection(read(), id, { status: 'connecting', step, account: current?.account, detail: current?.detail ?? '' }));
    };

  /* -------------------------------------------------------------- Azure */

  async function connectAzure(input?: ConnectInput): Promise<void> {
    const azure = need(services.azure, 'connect');

    // A resposta a "em quais projetos você trabalha?"
    if (input?.projects) {
      if (!found) return;
      const { signedIn, discovery } = found;
      found = null;
      // O projeto que guarda os cards vem junto da resposta: ele não vira sistema, e os cards de todos moram nele.
      const cards = input.cardsProject;
      const before = cards === undefined ? read() : setCardsProject(read(), cards);
      const chosen = connected.chooseProjects(before, discovery, input.projects, input.repositories);
      write(cards === undefined ? chosen : setCardsProject(chosen, cards));
      // Os sistemas que vieram de uma configuração recebida ficam do jeito do arquivo (branches, board, IA liberada).
      write(adoptSharedSystems(read()).snapshot);
      write(
        connected.patchConnection(read(), 'azure', {
          status: 'connected',
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.org.replace(/^https?:\/\//, ''),
          checkedAt: host.context().now,
        }),
      );
      await findRepositories();
      return;
    }

    if (input?.org !== undefined) {
      const checked = checkVariable('AZURE_DEVOPS_ORG', input.org);
      if ('problem' in checked) {
        write(connected.patchConnection(read(), 'azure', { status: 'attention', detail: '', problem: { kind: 'org-missing' } }));
        return;
      }
      write(connected.setVariables(read(), { AZURE_DEVOPS_ORG: checked.value }, 'you'));
    }
    const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
    if (!org) {
      write(connected.patchConnection(read(), 'azure', { status: 'attention', detail: '', problem: { kind: 'org-missing' } }));
      return;
    }

    const signal = begin('azure');
    found = null;
    const before = connected.connectionOf(read(), 'azure');
    write(connected.patchConnection(read(), 'azure', { status: 'connecting', step: { kind: 'starting' }, account: before?.account, detail: before?.detail ?? '' }));
    try {
      const signedIn = await azure.signIn({
        org,
        tenantId: variableValue(read().variables, 'AZURE_TENANT_ID'),
        step: stepper('azure', signal),
        signal,
        ...(input?.deviceCode ? { deviceCode: true } : {}),
      });
      if (signal.aborted) return;
      write(
        connected.setVariables(
          read(),
          { AZURE_DEVOPS_ORG: signedIn.org, ...(signedIn.tenantId ? { AZURE_TENANT_ID: signedIn.tenantId } : {}) },
          'connect',
        ),
      );
      const discovery = await azure.discover(signedIn.org);
      if (signal.aborted) return;
      found = { signedIn, discovery };
      const inUse = connected.projectsInUse(read());
      const cardsProject = cardsProjectOf(read());
      const shared = sharedChoices(read());
      const projects = discovery.projects
        .filter((project) => project.boards.length > 0 || project.repositories.length > 0)
        .map((project) => {
          const repositories = discovery.repositories
            .filter((repository) => repository.project === project.name)
            .map((repository) => repository.name)
            .sort((a, b) => a.localeCompare(b, 'pt-BR'));
          const fromShared = !inUse.has(project.name) && shared.projects.has(project.name.toLowerCase());
          const sharedRepositories = fromShared
            ? repositories.filter((name) => shared.repositories.get(project.name.toLowerCase())?.some((each) => each.toLowerCase() === name.toLowerCase()))
            : [];
          return {
            name: project.name,
            chosen: inUse.has(project.name),
            ...(project.boards.length > 0 ? { boards: true } : {}),
            ...(repositories.length > 0 ? { repositories } : {}),
            ...(fromShared ? { shared: true } : {}),
            ...(sharedRepositories.length > 0 ? { sharedRepositories } : {}),
          };
        });
      write(
        connected.patchConnection(read(), 'azure', {
          status: 'connecting',
          step: {
            kind: 'choose-projects',
            projects,
            cardsChoices: discovery.projects.map((project) => project.name),
            ...(cardsProject ? { cardsProject } : {}),
          },
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.org.replace(/^https?:\/\//, ''),
        }),
      );
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      write(connected.patchConnection(read(), 'azure', { status: 'attention', detail: before?.detail ?? '', problem: problemOf(error) }));
    } finally {
      if (connecting.get('azure')?.signal === signal) connecting.delete('azure');
    }
  }

  /* ------------------------------------------------------------- Copilot */

  async function connectAi(input?: ConnectInput): Promise<void> {
    const id = 'copilot';
    const ai = need(services.ai, 'connect');
    // A conta do GitHub escolhida no cartão do Copilot: github.com, o GitHub da empresa (ghe.com) ou a EMU pelo login da Microsoft.
    if (input?.githubLogin) {
      const given: Record<string, string | null> = { GITHUB_ENTRADA: input.githubLogin };
      if (input.githubLogin === 'ghe') {
        const checked = checkVariable('GITHUB_HOST', input.githubHost ?? '');
        if (!('value' in checked)) {
          write(connected.patchConnection(read(), id, { status: 'attention', detail: '', problem: { kind: 'github-host-missing' } }));
          return;
        }
        given['GITHUB_HOST'] = checked.value;
      }
      write(connected.setVariables(read(), given, 'you'));
    }
    const signal = begin(id);
    write(connected.patchConnection(read(), id, { status: 'connecting', step: { kind: 'starting' }, detail: '' }));
    try {
      const signedIn = await ai.signIn({ step: stepper(id, signal), signal, deviceCode: input?.deviceCode });
      if (signal.aborted) return;
      write(
        connected.patchConnection(read(), id, {
          status: 'connected',
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.detail ?? (signedIn.plan ? t.connections.plan(signedIn.plan) : ''),
          checkedAt: host.context().now,
          signedInAt: host.context().now,
        }),
      );
      // Conectada: a lista de modelos da conta vem junto, para cada agente usar o dele.
      void refreshAiModels().catch(() => undefined);
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      write(connected.patchConnection(read(), id, { status: 'attention', detail: '', problem: problemOf(error) }));
    } finally {
      if (connecting.get(id)?.signal === signal) connecting.delete(id);
    }
  }

  /* ------------------------------------------------------------------ AWS */

  /**
   * A entrada na AWS (a conexão de id `bedrock`): a saúde de
   * produção, os custos e o CloudFormation. Não é uma IA: entrar só confere
   * quem é a conta.
   */
  async function connectAws(input?: ConnectInput): Promise<void> {
    const id = 'bedrock';
    const aws = need(services.aws, 'connect');
    // O que foi digitado no cartão da AWS vale antes de entrar: a região e o perfil.
    const given: Record<string, string | null> = {};
    for (const [name, value] of [
      ['AWS_REGION', input?.region],
      ['AWS_PROFILE', input?.profile],
    ] as const) {
      if (value === undefined) continue;
      if (!value.trim()) {
        given[name] = null;
        continue;
      }
      const checked = checkVariable(name, value);
      if ('value' in checked) given[name] = checked.value;
    }
    // Entrar pelo navegador fica lembrado: o "Entrar de novo" e o app reaberto seguem pelo mesmo caminho.
    if (input?.awsLogin) given['AWS_ENTRADA'] = input.awsLogin === 'browser' ? 'navegador' : 'perfil';
    if (Object.keys(given).length > 0) write(connected.setVariables(read(), given, 'you'));
    const signal = begin(id);
    write(connected.patchConnection(read(), id, { status: 'connecting', step: { kind: 'starting' }, detail: '' }));
    try {
      const signedIn = await aws.signIn({ step: stepper(id, signal), signal });
      if (signal.aborted) return;
      // O login da AWS no navegador cria (ou usa) um perfil do ~/.aws/config: o app passa a usar esse perfil.
      if (signedIn.awsProfile) write(connected.setVariables(read(), { AWS_PROFILE: signedIn.awsProfile }, 'you'));
      write(
        connected.patchConnection(read(), id, {
          status: 'connected',
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.detail ?? '',
          checkedAt: host.context().now,
          signedInAt: host.context().now,
        }),
      );
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      write(connected.patchConnection(read(), id, { status: 'attention', detail: '', problem: problemOf(error) }));
    } finally {
      if (connecting.get(id)?.signal === signal) connecting.delete(id);
    }
  }

  /**
   * A lista de modelos que a conta da pessoa tem no provedor (o em uso, ou o
   * dado), guardada nos ajustes: cada agente escolhe o dele por ela
   * (`domain/ai/agent-models`). Um modelo que sumiu da conta some da lista.
   */
  async function refreshAiModels(_provider?: AiProviderId): Promise<void> {
    const id = 'copilot';
    const service = services.ai;
    if (!service?.listModels) throw new NotAvailableError('refreshAiModels');
    const models = await service.listModels();
    const now = read();
    write({ ...now, settings: { ...now.settings, modelCatalogs: { ...now.settings.modelCatalogs, [id]: { fetchedAt: host.context().now, models: models.slice(0, 200) } } } });
  }

  /* -------------------------------------------- calendário do Microsoft 365 */

  /** A conexão precisa da pessoa de novo: um login que venceu, uma permissão que a TI tirou. */
  const calendarProblem = (error: unknown): boolean => error instanceof ConnectError && (error.kind.startsWith('m365-') || error.kind.startsWith('teams-'));

  /** O Teams só entra junto onde o app consegue ler as conversas: no protótipo na web ele é copiar e colar. */
  const teamsJoins = (): boolean => {
    const status = connected.connectionOf(read(), 'teams')?.status;
    return Boolean(services.teams) && status !== 'manual' && status !== 'unavailable';
  };

  /**
   * O Microsoft 365: um login só, no aplicativo do Entra ID (M365_CLIENT_ID),
   * serve ao calendário e ao Teams. A pessoa entra uma vez; o que o aplicativo
   * pode ler decide o que fica conectado. As duas conexões continuam no
   * estado (o calendário e o Teams têm usos e ensaios próprios), mas entram e
   * saem juntas; a tela as mostra num cartão só.
   */
  async function connectMicrosoft(input?: ConnectInput): Promise<void> {
    const login = need(services.calendar ?? services.teams, 'connect');
    const ids = (): Array<'calendar' | 'teams'> => ['calendar', ...(teamsJoins() ? (['teams'] as const) : [])];
    const patchAll = (patch: Parameters<typeof connected.patchConnection>[2]): void => {
      for (const id of ids()) write(connected.patchConnection(read(), id, patch));
    };
    const missing = (): void => patchAll({ status: 'attention', detail: '', problem: { kind: 'm365-app-id-missing' } });
    if (input?.clientId !== undefined) {
      const checked = checkVariable('M365_CLIENT_ID', input.clientId);
      if ('problem' in checked) return missing();
      write(connected.setVariables(read(), { M365_CLIENT_ID: checked.value }, 'you'));
    }
    if (!variableValue(read().variables, 'M365_CLIENT_ID')) return missing();

    const signal = begin('calendar');
    write(connected.patchConnection(read(), 'calendar', { status: 'connecting', step: { kind: 'starting' }, detail: '' }));
    try {
      const signedIn = await login.signIn({ step: stepper('calendar', signal), signal, deviceCode: input?.deviceCode });
      if (signal.aborted) return;
      // Sem dizer o que alcança, o login vale para o que o serviço oferece: quem não puder ler vai dizer não na primeira leitura.
      const reaches = signedIn.reaches ?? { calendar: Boolean(services.calendar), chats: Boolean(services.teams) };
      const now = host.context().now;
      const base = { account: signedIn.account, method: signedIn.method, detail: '', checkedAt: now };
      write(
        connected.patchConnection(
          read(),
          'calendar',
          reaches.calendar && services.calendar ? { status: 'connected', ...base } : { status: 'disconnected', ...base, problem: { kind: 'm365-no-calendar' } },
        ),
      );
      if (teamsJoins()) {
        write(
          connected.patchConnection(
            read(),
            'teams',
            reaches.chats
              ? // Um login novo começa a ler de agora (menos uma hora), não de onde o anterior parou.
                { status: 'connected', ...base, messagesReadAt: undefined }
              : { status: 'disconnected', ...base, problem: { kind: 'teams-no-chat' } },
          ),
        );
      }
      // Um login novo volta a tentar os e-mails (a TI pode ter dado Mail.Read) e começa a ler de agora (menos uma hora).
      write(connected.patchMail(read(), { mailBlocked: undefined, mailReadAt: undefined }));
      if (reaches.calendar) await refreshMeetings();
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      patchAll({ status: 'attention', detail: '', problem: problemOf(error) });
    } finally {
      if (connecting.get('calendar')?.signal === signal) connecting.delete('calendar');
    }
  }

  /** Do começo de hoje até o fim de depois de amanhã, no horário do próprio computador. */
  function meetingsWindow(now: Date): { from: string; to: string } {
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 3);
    return { from: from.toISOString(), to: to.toISOString() };
  }

  /** Lê as reuniões, e diz o que deu errado a quem pediu. Só uma leitura de cada vez. */
  let reading: Promise<void> | null = null;
  function readMeetings(): Promise<void> {
    const calendar = need(services.calendar, 'refreshMeetings');
    reading ??= (async () => {
      try {
        const items = await calendar.meetings(meetingsWindow(new Date(host.context().now)));
        write({ ...read(), meetings: { readAt: host.context().now, items } });
      } catch (error) {
        // O que só a pessoa pode consertar põe o cartão em "precisa de atenção"; uma rede que vai e volta, não.
        if (calendarProblem(error)) {
          const current = connected.connectionOf(read(), 'calendar');
          write(connected.patchConnection(read(), 'calendar', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: problemOf(error) }));
        }
        throw error;
      } finally {
        reading = null;
      }
    })();
    return reading;
  }

  /** As reuniões, lidas de novo quando o calendário está conectado. O que foi lido antes fica quando esta leitura falha. */
  async function refreshMeetings(): Promise<void> {
    if (!services.calendar || connected.connectionOf(read(), 'calendar')?.status !== 'connected') return;
    await readMeetings().catch(() => undefined);
  }

  /* -------------------------------------------------------------- Datadog */

  /**
   * O Datadog: o endereço (ou, antes da 0.39, o site) vem do card. Entrar pelo
   * navegador é o recomendado: o Datadog abre, a pessoa autoriza e o app volta
   * conectado. Com um token, ele já foi guardado, cifrado, antes do clique.
   * Depois, entrar é abrir o MCP e ler um monitor.
   */
  async function connectDatadog(input?: ConnectInput): Promise<void> {
    const datadog = need(services.datadog, 'connect');
    if (input?.datadogUrl !== undefined) {
      const address = parseDatadogUrl(input.datadogUrl);
      if ('problem' in address) {
        write(
          connected.patchConnection(read(), 'datadog', {
            status: 'attention',
            detail: '',
            problem: { kind: input.datadogUrl.trim() ? 'datadog-url' : 'datadog-site', detail: address.problem },
          }),
        );
        return;
      }
      const checked = checkVariable('DATADOG_URL', address.app);
      if ('value' in checked) write(connected.setVariables(read(), { DATADOG_URL: checked.value, DATADOG_SITE: address.site }, 'you'));
    } else if (input?.datadogSite !== undefined) {
      const checked = checkVariable('DATADOG_SITE', input.datadogSite);
      if ('value' in checked) write(connected.setVariables(read(), { DATADOG_SITE: checked.value }, 'you'));
    }
    const signal = begin('datadog');
    write(connected.patchConnection(read(), 'datadog', { status: 'connecting', step: { kind: 'starting' }, detail: '' }));
    try {
      const signedIn = await datadog.signIn({ signal, step: stepper('datadog', signal), ...(input?.datadogLogin ? { login: input.datadogLogin } : {}) });
      if (signal.aborted) return;
      write(
        connected.patchConnection(read(), 'datadog', {
          status: 'connected',
          account: signedIn.account,
          method: signedIn.method,
          detail: t.connections.datadog.tools(signedIn.tools),
          checkedAt: host.context().now,
        }),
      );
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      write(connected.patchConnection(read(), 'datadog', { status: 'attention', detail: '', problem: problemOf(error) }));
    } finally {
      if (connecting.get('datadog')?.signal === signal) connecting.delete('datadog');
    }
  }

  /* -------------------------------------------------------- repositórios */

  async function findRepositories(): Promise<void> {
    const repos = need(services.repos, 'findRepositories');
    const folder = variableValue(read().variables, 'PASTA_REPOSITORIOS');
    const { searched, found: clones } = await repos.find({ folder });
    const { snapshot, result: linked } = connected.linkClones(read(), clones);
    write(snapshot);
    // A pasta onde os clones foram achados vira a pasta da próxima busca, a não ser que a pessoa tenha escolhido uma.
    if (!folder && linked > 0) {
      const root = searched.find((candidate) => clones.some((clone) => clone.path.toLowerCase().startsWith(candidate.toLowerCase())));
      if (root) write(connected.setVariables(read(), { PASTA_REPOSITORIOS: root }, 'connect'));
    }
    write(
      connected.patchConnection(read(), 'folders', {
        status: linked > 0 ? 'connected' : 'disconnected',
        detail: (folder ?? variableValue(read().variables, 'PASTA_REPOSITORIOS')) || searched.join(' · '),
        checkedAt: host.context().now,
      }),
    );
  }

  /** Um "Clonar" por vez: dois clones na mesma pasta brigariam. */
  let cloning: Promise<ClonedRepositories> | null = null;

  async function cloneRepositories(repositoryIds?: string[]): Promise<ClonedRepositories> {
    const repos = need(services.repos, 'cloneRepositories');
    if (!repos.clone) throw new NotAvailableError('cloneRepositories');
    const clone = repos.clone.bind(repos);
    if (cloning) await cloning.catch(() => undefined);
    cloning = (async () => {
      const snapshot = read();
      const inSystems = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
      const wanted = snapshot.repositories.filter(
        (repository) =>
          !repository.localPath && repository.remoteUrl && (repositoryIds ? repositoryIds.includes(repository.id) : inSystems.has(repository.id)),
      );
      const folder = variableValue(snapshot.variables, 'PASTA_REPOSITORIOS');
      const result: ClonedRepositories = { cloned: [], failed: [] };
      for (const repository of wanted) {
        try {
          const found = await clone({ remoteUrl: repository.remoteUrl!, name: repository.name, project: repository.azureProject, folder });
          write(connected.linkClone(read(), repository.id, found));
          result.cloned.push(repository.name);
          // Sem pasta escolhida, a pasta onde o primeiro clone foi parar vira a pasta dos repositórios.
          if (!variableValue(read().variables, 'PASTA_REPOSITORIOS')) {
            const parent = found.path.replace(/[\\/][^\\/]+$/, '');
            write(connected.setVariables(read(), { PASTA_REPOSITORIOS: parent }, 'connect'));
          }
        } catch (error) {
          result.failed.push({ name: repository.name, problem: error instanceof CloneError ? error.kind : 'unexpected' });
          // Sem o Git, nenhum outro vai dar certo.
          if (error instanceof CloneError && error.kind === 'git-missing') {
            for (const rest of wanted.slice(wanted.indexOf(repository) + 1)) result.failed.push({ name: rest.name, problem: 'git-missing' });
            break;
          }
        }
      }
      if (result.cloned.length > 0) {
        const folders = connected.connectionOf(read(), 'folders');
        write(connected.patchConnection(read(), 'folders', { ...folders, status: 'connected', detail: folders?.detail ?? '', checkedAt: host.context().now }));
      }
      return result;
    })();
    try {
      return await cloning;
    } finally {
      cloning = null;
    }
  }

  /* -------------------------------------------------------- pré-validação */

  function beginPrevalidation(taskId: string, { automatic = false }: { automatic?: boolean } = {}): { done: Promise<void> } {
    const snapshot = read();
    const chosen = aiOf(services, snapshot);
    const ai = need(chosen?.service, 'prevalidateTask');
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const repositories = system
      ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath)
      : [];

    runs.get(taskId)?.controller.abort();
    // A leitura anterior, antes de esta tomar o lugar dela: se nada mudou, ela volta sem gastar (ideia 5).
    const before = task.prevalidation?.status === 'done' && task.prevalidation.key ? task.prevalidation : undefined;
    const context = host.context();
    const runId = context.newId('pv');
    write(
      connected.startPrevalidation(read(), taskId, {
        runId,
        startedAt: context.now,
        ...(automatic ? { automatic } : {}),
        codeRead: repositories.map((repository) => ({
          repository: repository.name,
          branch: repository.localBranch ?? repository.baseBranch,
          fetchedAt: repository.fetchedAt,
        })),
      }),
    );
    const refuse = (problem: PrevalidationProblem): void => {
      write(connected.endPrevalidation(read(), taskId, runId, 'failed', host.context(), problem));
    };
    if (!system?.aiAllowed) {
      refuse('not-allowed');
      return { done: Promise.resolve() };
    }
    if (repositories.length === 0) {
      refuse('no-code');
      return { done: Promise.resolve() };
    }

    const followUps = snapshot.pending.filter((item) => item.taskId === taskId).map((item) => item.text);
    // O bibliotecário: o resumo do sistema, as notas sobre o assunto do pedido e tarefas terminadas parecidas com ele.
    const text = [task.title, task.summary, ...task.acceptance, ...followUps].join('\n');
    const summary = systemSummary(snapshot.brain, system.id);
    const inSummary = new Set(summary.map((note) => note.id));
    // As notas sobre o assunto do pedido, pelas palavras dele e, com a IA local, pelo sentido.
    const matching = (meaning: ReadonlyMap<string, number> | undefined): BrainNote[] =>
      pickNotes(snapshot.brain, {
        systemId: system.id, systemName: system.name,
        repositoryIds: repositories.map((repository) => repository.id),
        text,
        exclude: inSummary,
        ...(meaning ? { meaning } : {}),
      });
    const alike = similarTasks(snapshot.tasks, { systemId: system.id, text, exclude: task.id });
    const similar = alike.map(similarOf);
    const credits = Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS;
    const asked = askedOf(task);

    const controller = new AbortController();
    runs.set(taskId, { runId, controller });
    let lastProgress = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    // O trabalho continua depois que isto retorna; a tarefa mostra em que pé ele está.
    // Na esteira, planejar usa o modelo escolhido ao pôr a tarefa nela (de fábrica, o mais forte).
    const model = laneModelOf(task) ?? modelFor(snapshot, 'prevalidator');
    const instructions = instructionsFor(snapshot);
    const done = meaningFor(snapshot, services, text)
      .then((meaning) => stillThere([...summary, ...matching(meaning)], repositories))
      .then(async (notes) => {
        const code = await codeVersions(repositories);
        const key = code
          ? prevalidationKey({
              text,
              systemId: system.id,
              model,
              code,
              // O que a própria leitura desta tarefa ensinou ao Cérebro não conta como novidade para ela.
              noteIds: notes.filter((note) => !(note.source.kind === 'code' && note.source.taskId === taskId)).map((note) => note.id),
              similarIds: alike.map((each) => each.id),
              instructions,
            })
          : undefined;
        if (key && before?.key === key && !controller.signal.aborted) {
          write(connected.keepPrevalidation(read(), taskId, runId, before, host.context()));
          return null;
        }
        const answer = await ai.prevalidate(
          {
            taskId: task.id,
            task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
            systemName: system.name,
            repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
            notes: notes.map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
            ...(similar.length > 0 ? { similar } : {}),
            remember: snapshot.settings.learnAlone,
            model,
            maxCredits: credits,
            ...instructions,
          },
          (progress) => {
            const at = Date.now();
            if (at - lastProgress < progressEveryMs) return;
            lastProgress = at;
            write(connected.prevalidationProgress(read(), taskId, runId, progress));
          },
          controller.signal,
        );
        return { answer, key };
      })
      .then(async (ran) => {
        if (!ran) return;
        const { answer, key } = ran;
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const now = read().tasks.find((candidate) => candidate.id === taskId);
        const finished = connected.finishPrevalidation(
          read(),
          taskId,
          runId,
          answer,
          now ? askedOf(now) !== asked : false,
          host.context(),
          alike.map((each) => each.id),
          key,
        );
        write(withTaskSpend(finished, taskId, { provider: chosen!.id, kind: 'prevalidation', credits: answer.credits, at: host.context().now }));
        await learnFromCode(taskId, answer.remember);
      })
      .catch((error: unknown) => {
        // O que a IA gastou antes de parar conta como gasto mesmo assim, e o gasto do Automático conta para o dia.
        if (error instanceof PrevalidationError && error.credits > 0) {
          const now = read();
          const spent = { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(error.credits) };
          const counted = { ...now, aiUsage: automatic ? withAutomaticCredits(spent, error.credits, new Date(host.context().now)) : spent };
          write(withTaskSpend(counted, taskId, { provider: chosen!.id, kind: 'prevalidation', credits: error.credits, at: host.context().now }));
        }
        if (timedOut) return refuse('timeout');
        if (controller.signal.aborted || isAbort(error)) {
          write(connected.endPrevalidation(read(), taskId, runId, disposed ? 'interrupted' : 'cancelled', host.context()));
          return;
        }
        if (error instanceof PrevalidationError) return refuse(error.kind);
        if (error instanceof ConnectError && error.kind === 'copilot-policy') return refuse('policy');
        if (error instanceof ConnectError && error.kind === 'offline') return refuse('offline');
        refuse('unexpected');
      })
      .finally(() => {
        clearTimeout(timer);
        if (runs.get(taskId)?.runId === runId) runs.delete(taskId);
      });
    return { done };
  }

  /** A versão do código de cada repositório; sem como saber de algum, nada (e a leitura é feita, como sempre). */
  async function codeVersions(repositories: readonly RepositoryDef[]): Promise<string[] | undefined> {
    const version = services.repos?.codeVersion;
    if (!version) return undefined;
    try {
      return await Promise.all(repositories.map((repository) => version(repository.localPath)));
    } catch {
      return undefined;
    }
  }

  /**
   * Uma nota que cita um arquivo só vai para a IA se o arquivo ainda estiver no
   * repositório: uma cujo arquivo sumiu espera a pessoa, e não vai.
   */
  async function stillThere(notes: readonly BrainNote[], repositories: readonly RepositoryDef[]): Promise<BrainNote[]> {
    const check = services.repos?.pathExists;
    if (!check) return [...notes];
    const kept: BrainNote[] = [];
    for (const note of notes) {
      let missing: string | undefined;
      for (const repository of repositories.filter((each) => note.repositoryIds.includes(each.id) && each.localPath)) {
        for (const path of note.paths) {
          if (!(await check(repository.localPath, path).catch(() => true))) missing ??= path;
        }
      }
      if (missing) write(brain.markMissing(read(), note.id, missing, host.context()));
      else kept.push(note);
    }
    return kept;
  }

  /**
   * O que a IA achou que vale lembrar no código vai para o juiz do Cérebro. Uma
   * ideia que cita um arquivo só fica se o arquivo estiver lá: uma nota precisa
   * apontar para algo real.
   */
  async function learnFromCode(taskId: string, ideas: readonly RememberIdea[]): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task || ideas.length === 0 || !snapshot.settings.learnAlone) return;
    const there: Candidate[] = [];
    const missing: Candidate[] = [];
    for (const candidate of brain.ideasFromCode(snapshot, task, ideas)) {
      const repository = snapshot.repositories.find((each) => each.id === candidate.repositoryIds[0]);
      const path = candidate.paths[0];
      const found = repository?.localPath && path && services.repos?.pathExists ? await services.repos.pathExists(repository.localPath, path).catch(() => true) : true;
      (found ? there : missing).push(candidate);
    }
    // Julgado contra o Cérebro como está agora: outra coisa pode tê-lo mudado enquanto os arquivos eram conferidos.
    const latest = missing.reduce((next, candidate) => brain.discarded(next, candidate, 'no-file', host.context()), read());
    write(brain.learnAll(latest, there, host.context()));
  }

  async function prevalidateTask(taskId: string): Promise<void> {
    beginPrevalidation(taskId);
  }

  /* ---------------------------------------------------------------- ações */

  return {
    async connect(id, input) {
      if (id === 'azure') await connectAzure(input);
      // O calendário e o Teams são o Microsoft 365: um login só para os dois.
      else if (id === 'calendar' || id === 'teams') await connectMicrosoft(input);
      else if (id === 'datadog') await connectDatadog(input);
      else if (id === 'bedrock') await connectAws(input);
      else await connectAi(input);
    },

    async disconnect(id) {
      // O calendário e o Teams dividem o login do Microsoft 365: um sai, os dois saem.
      if (id === 'calendar' || id === 'teams') {
        for (const each of ['calendar', 'teams'] as const) {
          connecting.get(each)?.abort();
          connecting.delete(each);
        }
        await (services.calendar ?? services.teams)?.signOut().catch(() => undefined);
        await services.teams?.signOut().catch(() => undefined);
        write(connected.patchConnection(read(), 'calendar', { status: 'disconnected', detail: '' }));
        if (teamsJoins()) write(connected.patchConnection(read(), 'teams', { status: 'disconnected', detail: '' }));
        // Sem o calendário, as reuniões dele não ficam guardadas, nem na memória.
        if (read().meetings) write({ ...read(), meetings: undefined });
        return;
      }
      const under = connecting.get(id);
      under?.abort();
      connecting.delete(id);
      if (id === 'azure') found = null;
      const service =
        id === 'azure' ? services.azure : id === 'datadog' ? services.datadog : id === 'bedrock' ? services.aws : services.ai;
      await service?.signOut().catch(() => undefined);
      write(connected.patchConnection(read(), id, { status: 'disconnected', detail: '' }));
    },

    async testConnection(id) {
      try {
        if (id === 'azure') {
          const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
          if (!org) throw new ConnectError('org-missing');
          await need(services.azure, 'testConnection').check(org);
          const current = connected.connectionOf(read(), 'azure');
          write(connected.patchConnection(read(), 'azure', { ...current, status: 'connected', checkedAt: host.context().now }));
        } else if (id === 'teams') {
          // Uma leitura curta, de agora: prova que o login e a permissão funcionam, sem trazer nada.
          await need(services.teams, 'testConnection').messagesSince({ since: host.context().now });
          const current = connected.connectionOf(read(), 'teams');
          write(connected.patchConnection(read(), 'teams', { ...current, status: 'connected', checkedAt: host.context().now }));
        } else if (id === 'datadog') {
          const signedIn = await need(services.datadog, 'testConnection').signIn({ signal: AbortSignal.timeout(60_000) });
          const current = connected.connectionOf(read(), 'datadog');
          write(
            connected.patchConnection(read(), 'datadog', {
              ...current,
              status: 'connected',
              account: signedIn.account,
              method: signedIn.method,
              detail: t.connections.datadog.tools(signedIn.tools),
              checkedAt: host.context().now,
            }),
          );
        } else if (id === 'calendar') {
          // O Microsoft 365: testa o que este login alcança (o calendário, as conversas do Teams), cada um no seu cartão de estado.
          const teamsOn = services.teams && connected.connectionOf(read(), 'teams')?.status === 'connected';
          const calendarOn = connected.connectionOf(read(), 'calendar')?.status === 'connected' || !teamsOn;
          if (calendarOn) {
            await readMeetings();
            const current = connected.connectionOf(read(), 'calendar');
            write(connected.patchConnection(read(), 'calendar', { ...current, status: 'connected', checkedAt: host.context().now }));
          }
          if (teamsOn && services.teams) {
            try {
              await services.teams.messagesSince({ since: host.context().now });
              const current = connected.connectionOf(read(), 'teams');
              write(connected.patchConnection(read(), 'teams', { ...current, status: 'connected', checkedAt: host.context().now }));
            } catch (error) {
              if (error instanceof NotAvailableError) throw error;
              const current = connected.connectionOf(read(), 'teams');
              write(connected.patchConnection(read(), 'teams', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: problemOf(error) }));
            }
          }
        } else if (id === 'bedrock') {
          // A AWS só diz quem é a conta: não custa nada e não é IA.
          const answered = await need(services.aws, 'testConnection').test();
          const current = connected.connectionOf(read(), id);
          write(connected.patchConnection(read(), id, { ...current, status: 'connected', account: answered.account, method: answered.method, detail: answered.detail ?? current?.detail ?? '', checkedAt: host.context().now }));
        } else {
          const answered = await need(services.ai, 'testConnection').test();
          const current = connected.connectionOf(read(), id);
          const next = connected.patchConnection(read(), id, { ...current, status: 'connected', checkedAt: host.context().now });
          write(withOutsideSpend({ ...next, aiUsage: { ...next.aiUsage, used: next.aiUsage.used + Math.ceil(answered.credits) } }, 'connection-test', answered.credits, host.context().now));
          void refreshAiModels().catch(() => undefined);
        }
      } catch (error) {
        if (error instanceof NotAvailableError) throw error;
        const current = connected.connectionOf(read(), id);
        write(connected.patchConnection(read(), id, { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: problemOf(error) }));
      }
    },

    findRepositories,
    cloneRepositories,
    beginPrevalidation,
    refreshMeetings,
    refreshAiModels,

    async removeSystem(id) {
      write(connected.removeSystem(read(), id));
    },

    async setVariable(name, value) {
      if (value === null) {
        write(connected.setVariables(read(), { [name]: null }, 'you'));
        return;
      }
      const checked = checkVariable(name, value);
      if ('problem' in checked) throw new Error(`"${name}" was not kept: ${checked.problem}.`);
      write(connected.setVariables(read(), { [name]: checked.value }, 'you'));
    },

    async exportVariables() {
      return exportVariables(read().variables);
    },

    async importVariables(text): Promise<ImportedConfiguration> {
      const { values, skipped } = importVariables(text);
      write(connected.setVariables(read(), values, 'you'));
      return { applied: Object.keys(values).length, skipped };
    },

    prevalidateTask,

    async cancelPrevalidation(taskId) {
      const running = runs.get(taskId);
      if (running) return running.controller.abort();
      // Uma que só esperava na fila do Automático nunca começou: é simplesmente cancelada.
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      if (task?.prevalidation?.status === 'queued') write(connected.endQueuedPrevalidation(read(), taskId));
    },

    async judgeFinding(taskId, findingId, verdict) {
      const { snapshot } = brain.judgeFinding(read(), taskId, findingId, verdict, host.context());
      write(snapshot);
    },

    async saveNote(input) {
      const { snapshot, result } = brain.saveNote(read(), input, host.context());
      write(snapshot);
      return result;
    },

    async removeNote(id) {
      write(brain.forgetNote(read(), id, host.context()));
    },

    async undoBrainEvent(eventId) {
      write(brain.undoBrain(read(), eventId, host.context()));
    },

    async resolveReview(noteId, choice) {
      write(brain.resolveReview(read(), noteId, choice, host.context()));
    },

    async restoreNote(noteId) {
      write(brain.restoreNote(read(), noteId, host.context()));
    },

    async seenCard(taskId) {
      write(connected.seenCard(read(), taskId));
    },

    dispose() {
      disposed = true;
      for (const controller of connecting.values()) controller.abort();
      connecting.clear();
      // Dito na hora, para a última gravação antes de o app sair já ter isso: o que estava sendo lido foi interrompido.
      write(connected.interruptAll(read(), host.context()));
      for (const { controller } of runs.values()) controller.abort();
    },
  };
}
