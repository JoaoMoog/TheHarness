import type { AzureProject, CardAncestor, CardCategory, FinishedWork, ReviewRequest } from '@shared/domain/model';
import { CardChangedError, CardRefusedError, ConnectError, VoteRefusedError, isAbort } from '@shared/application/ports';
import { voteOf } from '@shared/domain/review/review-requests';
import type { AzureBuildSummary, AzureCard, AzureDiscovery, AzurePipeline, AzureRepository, AzureService, AzureSignIn, CardNow, CardState, CardTarget, CardTypeInfo, StepReporter } from '@shared/application/ports';
import type { CardChild, CardTransitions } from '@shared/domain/tasks/cards';
import { PACE_DAYS, leavesOf } from '@shared/domain/tasks/forecast';
import type { ForecastItem } from '@shared/domain/tasks/forecast';
import { runStateOf, stagesInYaml } from '@shared/domain/delivery/pipeline';
import type { TimelineRecord as AzureTimelineRecord } from '@shared/domain/delivery/pipeline';
import { SCHEDULER_NAME, SCHEDULER_PATH, SCHEDULER_VERSION_LINE, SCHEDULER_YAML } from '@shared/domain/delivery/scheduler-yaml';
import { LOG_TAIL_LINES, logTail } from '@shared/domain/delivery/build-failure';
import { findSecretsInLog } from '@shared/domain/delivery/log-secrets';
import { advsecBase, readAzureAlert } from '@shared/domain/quality/security-alerts';
import { MAX_DEPTH, aboutOf, movesFrom, pathsOf, sortChildren } from '@shared/domain/tasks/cards';
import { BOARD_SAMPLE_MAX, boardPatternOf } from '@shared/domain/tasks/board-pattern';
import type { BoardContainer, BoardIteration, BoardPattern, BoardSample } from '@shared/domain/tasks/board-pattern';
import type { BoardCard } from '@shared/domain/tasks/board-cards';
import { TEAM_BRANCHES_PER_REPOSITORY, TEAM_CARDS_MAX as TEAM_WORK_CARDS_MAX, TEAM_FILES_PER_BRANCH } from '@shared/domain/delivery/team';
import type { FoundBranch, TeamBuild, TeamCard, TeamPullRequest } from '@shared/domain/delivery/team';
import { NOTICE_TAG, noticeCardType, noticeDescription, noticeTitle, readNoticeText } from '@shared/domain/delivery/homolog-notice';
import type { HomologNotice } from '@shared/domain/delivery/homolog-notice';
import { ALL_CARDS_MAX, allCardsWiql, orderStates } from '@shared/domain/tasks/all-cards';
import type { AllCard, CardPerson } from '@shared/domain/tasks/all-cards';
import { NeedsLoginError } from './az';
import type { AzCli } from './az';
import type { EntraLogin } from './entra';
import type { Http } from '../http';

/**
 * Azure DevOps: a conta que entrou, os projetos, quadros e repositórios que a
 * pessoa vê, e os cards dela. O app escreve nos cards da própria pessoa: cria
 * um com "Criar card" e muda o estado, as horas e um comentário de "onde
 * parei", cada coisa enviada uma vez e só se o card ainda estiver como foi lido.
 * O estado de um card de cima (um Épico, uma Iniciativa) só muda quando a
 * pessoa escolhe, com as permissões dela no Azure.
 *
 * Três formas de entrar, escolhidas em Ajustes › Administração
 * (AZURE_DEVOPS_ENTRADA): o login da Microsoft da própria pessoa no navegador,
 * com as permissões dela (o padrão, como a extensão do Azure: veja entra.ts);
 * o Azure CLI, que entra com as regras de Microsoft do próprio cliente; ou um
 * token pessoal (PAT). Sem a escolha (os testes), o PAT quando há um guardado,
 * senão o Azure CLI.
 */

const API = 'api-version=7.1';
/** Por quanto tempo o padrão do board lido vale: o time não muda de jeito a cada minuto. */
const PATTERN_MS = 10 * 60_000;
/**
 * Quantos cards de cima (Iniciativas, Épicos, Features) abertos são lidos da
 * área do time, e quantas Iniciativas e Épicos do projeto todo (esses quase
 * sempre moram numa área acima da do time, a do portfólio).
 */
const CONTAINERS_MAX = 500;
const PORTFOLIO_MAX = 300;
/** Quantos níveis acima dos cards lidos o Maestro sobe para achar os pais que moram fora da área. */
const ANCESTOR_ROUNDS = 3;
/** Quantos cards de cima a busca do "Fica dentro de" devolve. */
const PARENT_SEARCH_MAX = 40;
/** O Azure devolve até 200 cards por pedido. */
const ITEMS_PER_CALL = 200;
/** Os estados de quem já terminou, nos processos em inglês e nos traduzidos. */
const CLOSED_WIQL = "('Closed', 'Done', 'Removed', 'Resolved', 'Completed', 'Cut', 'Concluído', 'Concluido', 'Fechado', 'Removido', 'Resolvido', 'Finalizado', 'Cancelado')";
/** Os estados de quem saiu do board (não é uma coluna): removido, cortado, cancelado. */
const GONE_WIQL = "('Removed', 'Cut', 'Removido', 'Cancelado')";
/** Quantos cards de cima já prontos (a coluna Done) vêm por nível, os mexidos por último primeiro. */
const BOARD_DONE_MAX = 300;
/** Quantas Iniciativas/Épicos e quantas Features abertas vêm (o board todo, na prática). */
const BOARD_OPEN_MAX = 2000;
/** Quantas User Stories e Bugs abertos vêm. */
const BOARD_STORIES_MAX = 5000;
/** Das histórias prontas, as mexidas nestes últimos dias. */
const BOARD_DONE_DAYS = 90;
/** Os tipos que nunca são um card de cima: histórias, bugs, tasks e os escondidos (Test Case...). */
const NOT_CONTAINER_WIQL =
  "[System.WorkItemType] NOT IN GROUP 'Microsoft.RequirementCategory' AND [System.WorkItemType] NOT IN GROUP 'Microsoft.BugCategory' AND [System.WorkItemType] NOT IN GROUP 'Microsoft.TaskCategory' AND [System.WorkItemType] NOT IN GROUP 'Microsoft.HiddenCategory'";
/** Quantos alertas de segurança por repositório: os mais graves primeiro; o resto fica no Azure. */
const SECURITY_ALERTS_TOP = 200;
/** Os comentários em cards ainda estão em preview na interface do Azure DevOps. */
const COMMENTS_API = 'api-version=7.1-preview.4';
/** As filas de agentes de um projeto e os pedidos de job de um pool ainda estão em preview na API. */
const QUEUES_API = 'api-version=7.1-preview.1';
const JOB_REQUESTS_API = 'api-version=7.1-preview.1';
/** O diretório zero é o que responde uma organização de contas pessoais da Microsoft: o Azure CLI não consegue entrar nele. */
const NO_TENANT = '00000000-0000-0000-0000-000000000000';
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** O token é pedido de novo este tanto de tempo antes de vencer. */
const RENEW_BEFORE_MS = 5 * 60_000;

export interface AzureServiceOptions {
  http: Http;
  /** O Azure CLI deste computador, ou null quando não há. Procurado a cada vez: pode ser instalado com o app aberto. */
  az: () => AzCli | null;
  /** O token pessoal guardado em Ajustes › Administração, quando há um. */
  pat: () => string | undefined;
  /** O login da Microsoft da própria pessoa, para a forma 'microsoft'. */
  entra?: EntraLogin;
  /** Como entrar. Sem isto: o PAT quando há um guardado, senão o Azure CLI. */
  login?: () => AzureLogin;
}

/** As formas de entrar no Azure DevOps. */
export type AzureLogin = 'microsoft' | 'az' | 'pat';

/** O serviço do Azure DevOps, mais o cabeçalho que o git usa para falar com o Azure Repos. */
export interface AzureServiceWithGit extends AzureService {
  /** O cabeçalho Authorization para o git, ou nada quando o git deve usar o login que já tem (o Git Credential Manager). */
  gitAuthorization(signal?: AbortSignal): Promise<string | undefined>;
}

interface ConnectionData {
  authenticatedUser?: {
    id?: string;
    providerDisplayName?: string;
    properties?: { Account?: { $value?: string } };
  };
}

interface ProjectEntry {
  id: string;
  name: string;
  state?: string;
}

interface TeamEntry {
  name: string;
  projectName?: string;
  projectId?: string;
}

interface RepositoryEntry {
  id: string;
  name: string;
  remoteUrl?: string;
  sshUrl?: string;
  defaultBranch?: string;
  isDisabled?: boolean;
  project?: { id?: string; name?: string };
}

/** Quantos cards parecidos o "Já existe?" lê. */
const SIMILAR_MAX = 30;
/** Os estados de card que querem dizer "terminado", em inglês e português. */
const CLOSED_STATE = /^(closed|done|removed|resolved|completed|conclu[ií]d[oa]|fechad[oa]|finalizad[oa]|resolvid[oa]|removid[oa])$/i;

interface WorkItemEntry {
  id: number;
  rev: number;
  fields?: Record<string, unknown>;
}

/** Os campos do card que o app mostra; só estes são pedidos ao Azure. */
const CARD_FIELDS = [
  'System.Id',
  'System.TeamProject',
  'System.AreaPath',
  'System.WorkItemType',
  'System.Title',
  'System.Description',
  'Microsoft.VSTS.Common.AcceptanceCriteria',
  'System.State',
  'Microsoft.VSTS.Common.Priority',
  'Microsoft.VSTS.Scheduling.TargetDate',
  'Microsoft.VSTS.Scheduling.OriginalEstimate',
  'System.ChangedDate',
  'System.Parent',
  'System.AssignedTo',
];

/** O que o app lê de um card acima dos da pessoa (Iniciativa, Épico, Feature...): só o bastante para mostrar a árvore. */
const ANCESTOR_FIELDS = ['System.Id', 'System.TeamProject', 'System.WorkItemType', 'System.Title', 'System.Parent'];

/**
 * Os cards da pessoa num projeto: os mudados nos últimos 90 dias e todos os
 * que seguem abertos, por mais velhos que sejam (o card esquecido é justo o que
 * "Reorganizar o board" precisa ver). Os mais recentes primeiro. Um estado de
 * "feito" com outro nome passa aqui e sai pela categoria, ao ler.
 */
const MY_CARDS =
  "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me AND ([System.ChangedDate] >= @Today - 90 OR [System.State] NOT IN ('Closed', 'Done', 'Removed', 'Resolved', 'Completed', 'Cut', 'Inactive')) ORDER BY [System.ChangedDate] DESC";

/**
 * Os cards abertos do time num projeto (histórias, itens de backlog e bugs
 * mexidos nos últimos 60 dias), de qualquer pessoa ou de ninguém: o que o
 * plano da semana distribui e de onde sai a primeira tarefa de quem chega.
 */
/** Quantos cards do time de cada projeto, no máximo. */
const TEAM_CARDS_MAX = 80;

const TEAM_CARDS =
  "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND ([System.WorkItemType] IN GROUP 'Microsoft.RequirementCategory' OR [System.WorkItemType] IN GROUP 'Microsoft.BugCategory') AND [System.State] NOT IN ('Closed', 'Done', 'Removed', 'Resolved') AND [System.ChangedDate] >= @Today - 60 ORDER BY [Microsoft.VSTS.Common.Priority] ASC, [System.ChangedDate] DESC";

/**
 * O que o time está fazendo num projeto (a visão do líder): os cards com
 * alguém, que não estão nem novos nem fechados, mexidos nos últimos dias. O
 * estado exato de "em andamento" muda de processo para processo, então a
 * categoria é conferida depois.
 */
const teamWorkQuery = (days: number): string =>
  `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] <> '' AND [System.State] NOT IN ('New', 'Novo', 'Proposed', 'To Do', 'Closed', 'Done', 'Removed', 'Resolved', 'Completed', 'Cut', 'Inactive') AND [System.ChangedDate] >= @Today - ${days} ORDER BY [System.ChangedDate] DESC`;

/** O e-mail (ou login) de um campo de pessoa do Azure. */
const personMail = (value: unknown): string => {
  if (typeof value === 'string') return /<([^>]+)>\s*$/.exec(value)?.[1]?.trim().toLowerCase() ?? '';
  if (value && typeof value === 'object' && 'uniqueName' in value && typeof value.uniqueName === 'string') return value.uniqueName.trim().toLowerCase();
  return '';
};

/** Os cards da pessoa fechados no último ano num projeto: o histórico da estimativa. */
const FINISHED_CARDS =
  'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me AND [Microsoft.VSTS.Common.ClosedDate] >= @Today - 365 ORDER BY [Microsoft.VSTS.Common.ClosedDate] DESC';

/** O que a estimativa lê de cada card fechado: quando começou, quando fechou e as horas lançadas. */
const FINISHED_FIELDS = [
  'System.Id',
  'System.TeamProject',
  'System.WorkItemType',
  'System.Title',
  'System.CreatedDate',
  'Microsoft.VSTS.Common.ActivatedDate',
  'Microsoft.VSTS.Common.ClosedDate',
  'Microsoft.VSTS.Scheduling.CompletedWork',
];

/** No máximo isto de cards fechados por leitura: o bastante para achar parecidas, sem pesar no Azure. */
const FINISHED_MAX = 400;

/** O tipo de ligação do Azure que vai do pai para o filho. */
const HIERARCHY_FORWARD = 'System.LinkTypes.Hierarchy-Forward';
/** A ligação "meu pai": a que fica no filho. */
const HIERARCHY_REVERSE = 'System.LinkTypes.Hierarchy-Reverse';

/** Os filhos diretos de alguns cards: uma consulta de ligações, que devolve pares pai → filho. */
const childrenQuery = (ids: readonly number[]): string =>
  `SELECT [System.Id] FROM WorkItemLinks WHERE ([Source].[System.Id] IN (${ids.join(',')})) AND ([System.Links.LinkType] = '${HIERARCHY_FORWARD}') MODE (MustContain)`;

/** O que o app mostra de cada filho de um card. */
const CHILD_FIELDS = ['System.Id', 'System.TeamProject', 'System.WorkItemType', 'System.Title', 'System.State', 'System.AssignedTo'];

/** O número do card na ponta de um link do Azure (".../_apis/wit/workItems/4521"). */
const idInUrl = (url: unknown): number | undefined => {
  const found = typeof url === 'string' ? /\/workItems\/(\d+)$/i.exec(url) : null;
  return found ? Number(found[1]) : undefined;
};

/** O nome de quem está com o card: o Azure manda uma pessoa (com displayName) ou, em versões antigas, um texto. */
const personName = (value: unknown): string => {
  if (typeof value === 'string') return value.replace(/\s*<[^>]*>\s*$/, '').trim();
  if (value && typeof value === 'object' && 'displayName' in value && typeof value.displayName === 'string') return value.displayName;
  return '';
};

/** O Azure lê no máximo este tanto de cards num pedido só. */
const CARDS_PER_READ = 200;
/** Quantos cards debaixo de uma Feature ou Épico a previsão lê, no máximo. */
const FORECAST_ITEMS_MAX = 1000;
/** Os nomes que o Azure dá para o ponto da vida do card em que um estado fica. */
const CATEGORIES: Readonly<Record<string, CardCategory>> = {
  Proposed: 'proposed',
  InProgress: 'in-progress',
  Resolved: 'resolved',
  Completed: 'completed',
  Removed: 'removed',
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** O pai de um card, quando ele tem: o Azure manda o número em System.Parent. */
function parentOf(fields: Record<string, unknown>): { parentId?: number } {
  const parent = Number(fields['System.Parent']);
  return Number.isInteger(parent) && parent > 0 ? { parentId: parent } : {};
}

/** O endereço da organização sem a barra no fim. */
const base = (org: string): string => org.replace(/\/+$/, '');

/** A conta que entrou, como o Azure DevOps a mostra: o e-mail, quando ele diz, senão o nome. */
function accountOf(data: ConnectionData): string {
  const user = data.authenticatedUser;
  return user?.properties?.Account?.$value || user?.providerDisplayName || '';
}

export function createAzureService({ http, az, pat, entra, login }: AzureServiceOptions): AzureServiceWithGit {
  const modeNow = (): AzureLogin => login?.() ?? (pat() ? 'pat' : 'az');

  /** Os estados de cada tipo de card, por projeto, na ordem do Azure: lidos uma vez, quase nunca mudam. */
  const states = new Map<string, Promise<CardState[]>>();

  function statesIn(at: string, project: string, type: string, authorization: string, signal?: AbortSignal): Promise<CardState[]> {
    const key = `${at}\n${project}\n${type}`;
    let known = states.get(key);
    if (!known) {
      known = http
        .json<{ value?: Array<{ name?: string; category?: string }> }>(`${at}/${encodeURIComponent(project)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?${API}`, {
          auth: authorization,
          signal,
        })
        .then(({ data }) => (data.value ?? []).flatMap((entry) => (entry.name && entry.category && CATEGORIES[entry.category] ? [{ name: entry.name, category: CATEGORIES[entry.category]! }] : [])))
        .catch(() => {
          // Pede de novo na próxima vez.
          states.delete(key);
          return [] as CardState[];
        });
      states.set(key, known);
    }
    return known;
  }

  /** Em que ponto da vida do card fica um estado. Um que o app não reconhece conta como aberto: nunca passa por concluído. */
  async function categoryOf(at: string, project: string, type: string, state: string, authorization: string, signal?: AbortSignal): Promise<CardCategory> {
    return (await statesIn(at, project, type, authorization, signal)).find((known) => known.name === state)?.category ?? 'in-progress';
  }

  /** Para onde cada tipo de card pode ir a partir de cada estado, por projeto: lido uma vez, como os estados. */
  const transitions = new Map<string, Promise<CardTransitions | undefined>>();

  function transitionsIn(at: string, project: string, type: string, authorization: string): Promise<CardTransitions | undefined> {
    const key = `${at}\n${project}\n${type}`;
    let known = transitions.get(key);
    if (!known) {
      known = http
        .json<{ transitions?: Record<string, Array<{ to?: string }> | null> | null }>(
          `${at}/${encodeURIComponent(project)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}?${API}`,
          { auth: authorization },
        )
        .then(({ data }): CardTransitions | undefined => {
          if (!data.transitions) return undefined;
          const found: Record<string, string[]> = {};
          for (const [from, list] of Object.entries(data.transitions)) found[from] = (list ?? []).flatMap((entry) => (entry.to ? [entry.to] : []));
          return found;
        })
        .catch(() => {
          // Sem as regras, todos os estados aparecem e o próprio Azure diz não, se for o caso.
          transitions.delete(key);
          return undefined;
        });
      transitions.set(key, known);
    }
    return known;
  }

  /** A revisão e o estado do card neste momento. */
  async function cardNowAt(at: string, id: number, authorization: string): Promise<CardNow> {
    const { data } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?fields=System.TeamProject,System.WorkItemType,System.State&${API}`, {
      auth: authorization,
    });
    const fields = data.fields ?? {};
    const state = text(fields['System.State']);
    return {
      rev: data.rev,
      state,
      category: await categoryOf(at, text(fields['System.TeamProject']), text(fields['System.WorkItemType']), state, authorization),
    };
  }

  /** O que uma recusa diz, sem o status na frente. */
  const said = (error: ConnectError): string => (error.detail ?? '').replace(/^\d{3}\s*/, '').trim();

  /** Um card do jeito que o app guarda, a partir do que o Azure respondeu. */
  async function cardOf(at: string, entry: WorkItemEntry, authorization: string, signal?: AbortSignal): Promise<AzureCard> {
    const fields = entry.fields ?? {};
    const project = text(fields['System.TeamProject']);
    const type = text(fields['System.WorkItemType']);
    const state = text(fields['System.State']);
    const priority = Number(fields['Microsoft.VSTS.Common.Priority']);
    const due = text(fields['Microsoft.VSTS.Scheduling.TargetDate']).slice(0, 10);
    const estimate = Number(fields['Microsoft.VSTS.Scheduling.OriginalEstimate']);
    return {
      id: entry.id,
      rev: entry.rev,
      project,
      area: text(fields['System.AreaPath']),
      type,
      title: text(fields['System.Title']),
      description: text(fields['System.Description']),
      acceptance: text(fields['Microsoft.VSTS.Common.AcceptanceCriteria']),
      state,
      category: await categoryOf(at, project, type, state, authorization, signal),
      ...(Number.isFinite(priority) && priority > 0 ? { priority } : {}),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(due) ? { dueOn: due } : {}),
      ...(Number.isFinite(estimate) && estimate > 0 ? { estimate } : {}),
      url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${entry.id}`,
      changedAt: text(fields['System.ChangedDate']),
      ...parentOf(fields),
      ...(personName(fields['System.AssignedTo']) ? { assignedTo: personName(fields['System.AssignedTo']) } : {}),
    };
  }

  /**
   * Os cards acima dos da pessoa, subindo um nível por vez até a raiz. Um pai
   * que a pessoa não pode ver (outro projeto, sem acesso) só encurta a árvore.
   */
  async function ancestorsOf(at: string, cards: readonly AzureCard[], authorization: string, signal?: AbortSignal): Promise<Map<number, CardAncestor & { parentId?: number }>> {
    const known = new Map<number, CardAncestor & { parentId?: number }>();
    for (const card of cards) known.set(card.id, { id: card.id, type: card.type, title: card.title, url: card.url, ...(card.parentId ? { parentId: card.parentId } : {}) });
    const tried = new Set<number>(known.keys());
    let wanted = [...new Set(cards.flatMap((card) => (card.parentId && !tried.has(card.parentId) ? [card.parentId] : [])))];
    for (let level = 0; wanted.length > 0 && level < MAX_DEPTH; level += 1) {
      for (const id of wanted) tried.add(id);
      const next: number[] = [];
      for (let start = 0; start < wanted.length; start += CARDS_PER_READ) {
        const batch = wanted.slice(start, start + CARDS_PER_READ);
        try {
          const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
            `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${ANCESTOR_FIELDS.join(',')}&errorPolicy=omit&${API}`,
            { auth: authorization, signal },
          );
          for (const entry of data.value ?? []) {
            if (!entry?.fields) continue;
            const project = text(entry.fields['System.TeamProject']);
            const parent = parentOf(entry.fields);
            known.set(entry.id, {
              id: entry.id,
              type: text(entry.fields['System.WorkItemType']),
              title: text(entry.fields['System.Title']).trim() || `Card ${entry.id}`,
              url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${entry.id}`,
              ...parent,
            });
            if (parent.parentId && !tried.has(parent.parentId)) next.push(parent.parentId);
          }
        } catch (error) {
          // Sem a árvore, os cards ainda chegam: só não mostram onde ficam.
          if (signal?.aborted) throw error;
        }
      }
      wanted = [...new Set(next)];
    }
    return known;
  }

  /**
   * Quantos filhos diretos de cada card aberto da pessoa ainda estão abertos,
   * de quem quer que seja: é o que impede fechar uma Iniciativa ou uma Feature.
   * Sem resposta do Azure, devolve nada e a contagem guardada fica como estava.
   */
  async function openChildrenOf(at: string, cards: readonly AzureCard[], authorization: string, signal?: AbortSignal): Promise<Map<number, number> | undefined> {
    const counts = new Map<number, number>();
    const open = cards.filter((card) => card.category !== 'completed' && card.category !== 'removed');
    try {
      const links: Array<{ parent: number; child: number }> = [];
      for (const project of [...new Set(open.map((card) => card.project))]) {
        const ids = open.filter((card) => card.project === project).map((card) => card.id);
        for (let start = 0; start < ids.length; start += CARDS_PER_READ) {
          const batch = ids.slice(start, start + CARDS_PER_READ);
          const { data } = await http.json<{ workItemRelations?: Array<{ rel?: string | null; source?: { id?: number } | null; target?: { id?: number } | null }> }>(
            `${at}/${encodeURIComponent(project)}/_apis/wit/wiql?${API}`,
            { auth: authorization, signal, method: 'POST', body: { query: childrenQuery(batch) }, repeat: 'read' },
          );
          for (const relation of data.workItemRelations ?? []) {
            const parent = relation.source?.id;
            const child = relation.target?.id;
            if (relation.rel === HIERARCHY_FORWARD && typeof parent === 'number' && typeof child === 'number') links.push({ parent, child });
          }
        }
      }
      const childIds = [...new Set(links.map((link) => link.child))];
      const stillOpen = new Set<number>();
      for (let start = 0; start < childIds.length; start += CARDS_PER_READ) {
        const batch = childIds.slice(start, start + CARDS_PER_READ);
        const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
          `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=System.Id,System.TeamProject,System.WorkItemType,System.State&errorPolicy=omit&${API}`,
          { auth: authorization, signal },
        );
        for (const entry of data.value ?? []) {
          if (!entry?.fields) continue;
          const category = await categoryOf(
            at,
            text(entry.fields['System.TeamProject']),
            text(entry.fields['System.WorkItemType']),
            text(entry.fields['System.State']),
            authorization,
            signal,
          );
          if (category !== 'completed' && category !== 'removed') stillOpen.add(entry.id);
        }
      }
      for (const link of links) if (stillOpen.has(link.child)) counts.set(link.parent, (counts.get(link.parent) ?? 0) + 1);
      return counts;
    } catch (error) {
      // Sem a contagem, os cards chegam do mesmo jeito.
      if (signal?.aborted) throw error;
      return undefined;
    }
  }

  /** Para onde vão os cards novos de cada time: lido uma vez. */
  const targets = new Map<string, Promise<CardTarget>>();
  /** Os tipos de card de cada projeto: o processo quase nunca muda, lido uma vez. */
  const types = new Map<string, Promise<CardTypeInfo[]>>();
  /** Como cada time preenche os cards: lido de novo depois de alguns minutos. */
  const patterns = new Map<string, { at: number; pattern: Promise<BoardPattern> }>();

  /** O time padrão de um projeto (vazio quando não dá para ler). */
  async function defaultTeamOf(at: string, project: string, authorization: string): Promise<string> {
    return http
      .json<{ defaultTeam?: { name?: string } }>(`${at}/_apis/projects/${encodeURIComponent(project)}?${API}`, { auth: authorization })
      .then((answer) => answer.data.defaultTeam?.name ?? '')
      .catch(() => '');
  }

  /** Os cards da própria pessoa num projeto que batem com uma consulta: só os números. */
  async function idsOf(at: string, project: string, query: string, authorization: string, signal?: AbortSignal, top = 500): Promise<number[]> {
    // Uma consulta é uma leitura, mesmo enviada por POST: pode ser pedida de novo quando o Azure está ocupado.
    const { data } = await http.json<{ workItems?: Array<{ id?: number }> }>(`${at}/${encodeURIComponent(project)}/_apis/wit/wiql?$top=${top}&${API}`, {
      auth: authorization,
      signal,
      method: 'POST',
      body: { query },
      repeat: 'read',
    });
    return (data.workItems ?? []).flatMap((item) => (typeof item.id === 'number' ? [item.id] : []));
  }

  /** Os cards pelos números, em pedidos de até 200 (o limite do Azure), só com os campos pedidos. */
  async function itemsOf(at: string, ids: readonly number[], fields: readonly string[], authorization: string, signal?: AbortSignal): Promise<WorkItemEntry[]> {
    const out: WorkItemEntry[] = [];
    for (let index = 0; index < ids.length; index += ITEMS_PER_CALL) {
      const chunk = ids.slice(index, index + ITEMS_PER_CALL);
      const { data } = await http
        .json<{ value?: Array<WorkItemEntry | null> }>(`${at}/_apis/wit/workitems?ids=${chunk.join(',')}&fields=${fields.join(',')}&errorPolicy=omit&${API}`, { auth: authorization, signal })
        .catch(() => ({ data: { value: [] as Array<WorkItemEntry | null> } }));
      for (const entry of data.value ?? []) if (entry?.fields) out.push(entry);
    }
    return out;
  }

  /**
   * Os cards de cima pelos números, mais os pais de cada um que não vieram
   * (subindo até `ANCESTOR_ROUNDS` níveis): sem eles, o filtro por Iniciativa
   * ou Épico não acha o que mora numa área de fora. Um pai fechado também
   * vem, só para a trilha e o filtro.
   */
  async function containersOf(at: string, ids: readonly number[], authorization: string, signal?: AbortSignal): Promise<BoardContainer[]> {
    const fields = ['System.Id', 'System.WorkItemType', 'System.Title', 'System.Parent', 'System.State'];
    const found = new Map<number, BoardContainer>();
    let next = [...ids];
    for (let round = 0; round <= ANCESTOR_ROUNDS && next.length > 0; round++) {
      for (const entry of await itemsOf(at, next, fields, authorization, signal)) {
        const got = entry.fields!;
        const parent = got['System.Parent'];
        const closed = CLOSED_STATE.test(String(got['System.State'] ?? ''));
        found.set(entry.id, {
          id: entry.id,
          type: String(got['System.WorkItemType'] ?? ''),
          title: String(got['System.Title'] ?? ''),
          ...(typeof parent === 'number' ? { parentId: parent } : {}),
          ...(closed ? { closed: true as const } : {}),
        });
      }
      next = [...new Set([...found.values()].flatMap((each) => (each.parentId !== undefined && !found.has(each.parentId) ? [each.parentId] : [])))];
    }
    return [...found.values()];
  }

  /** O token do CLI enquanto dura, e o diretório para o qual ele vale. */
  let cached: { token: string; expiresAt: number; tenant?: string } | null = null;
  let tenantInUse: string | undefined;

  /** O diretório a que uma organização pertence, perguntado sem entrar. */
  async function tenantOf(org: string, signal: AbortSignal): Promise<string | undefined> {
    const headers = await http.peek(`${base(org)}/_apis/connectionData`, signal);
    if (!headers) return undefined;
    const direct = headers.get('x-vss-resourcetenant')?.split(',').map((value) => value.trim()).find((value) => GUID.test(value));
    const fromChallenge = /authorization_uri=https:\/\/login\.(?:microsoftonline\.com|windows\.net)\/([0-9a-f-]{36})/i.exec(headers.get('www-authenticate') ?? '')?.[1];
    const tenant = (direct ?? fromChallenge)?.toLowerCase();
    return tenant && tenant !== NO_TENANT ? tenant : undefined;
  }

  /** O cabeçalho Authorization do próximo pedido: o login da pessoa, o PAT, ou um token do CLI que ainda vale. */
  async function auth(signal?: AbortSignal): Promise<string> {
    const mode = modeNow();
    if (mode === 'microsoft') {
      if (!entra) throw new ConnectError('unexpected', 'no Microsoft login here');
      return `Bearer ${(await entra.token(signal)).token}`;
    }
    if (mode === 'pat') {
      const token = pat();
      if (!token) throw new ConnectError('token-invalid', 'no personal access token kept');
      return `Basic ${Buffer.from(`:${token}`).toString('base64')}`;
    }
    if (cached && cached.expiresAt - RENEW_BEFORE_MS > Date.now()) return `Bearer ${cached.token}`;
    const cli = az();
    if (!cli) throw new ConnectError('az-missing');
    try {
      cached = await cli.token(tenantInUse, signal);
    } catch (error) {
      // O login do próprio CLI venceu: "Conectar" de novo o abre.
      if (error instanceof NeedsLoginError) throw new ConnectError('az-login-failed', error.detail);
      throw error;
    }
    return `Bearer ${cached.token}`;
  }

  async function connectionData(org: string, signal?: AbortSignal): Promise<ConnectionData> {
    const { data } = await http.json<ConnectionData>(`${base(org)}/_apis/connectionData`, { auth: await auth(signal), signal });
    return data;
  }

  const pullRequestsAt = (org: string, project: string, repository: string): string =>
    `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/pullrequests`;

  /** Liga o "juntar sozinho" do pull request, em nome de quem está conectado. */
  async function autoComplete(org: string, project: string, repository: string, id: number): Promise<void> {
    const me = (await connectionData(org)).authenticatedUser?.id;
    if (!me) throw new ConnectError('unexpected', 'no authenticated user');
    await http.json(`${pullRequestsAt(org, project, repository)}/${id}?${API}`, {
      auth: await auth(),
      method: 'PATCH',
      body: { autoCompleteSetBy: { id: me }, completionOptions: { mergeStrategy: 'noFastForward', deleteSourceBranch: false, transitionWorkItems: false } },
      repeat: 'change',
    });
  }

  async function signInWithCli(org: string, tenantId: string | undefined, step: StepReporter, signal: AbortSignal): Promise<string | undefined> {
    const cli = az();
    if (!cli) throw new ConnectError('az-missing');
    const tenant = tenantId ?? (await tenantOf(org, signal));
    tenantInUse = tenant;
    try {
      // Já entrou (na linha de comando, ou da última vez): nada a pedir à pessoa.
      cached = await cli.token(tenant, signal);
    } catch (error) {
      if (!(error instanceof NeedsLoginError)) throw error;
      step({ kind: 'waiting-login' });
      await cli.login(tenant, signal);
      try {
        cached = await cli.token(tenant, signal);
      } catch (again) {
        if (again instanceof NeedsLoginError) throw new ConnectError('az-login-failed', again.detail);
        throw again;
      }
    }
    return tenant ?? cached?.tenant;
  }

  /** O login da Microsoft da pessoa, no diretório da organização (nenhum, numa organização de contas pessoais). */
  async function signInWithMicrosoft(org: string, tenantId: string | undefined, step: StepReporter, signal: AbortSignal, deviceCode?: boolean): Promise<string | undefined> {
    if (!entra) throw new ConnectError('unexpected', 'no Microsoft login here');
    const tenant = tenantId ?? (await tenantOf(org, signal));
    await entra.signIn({ ...(tenant ? { tenant } : {}), step, signal, ...(deviceCode ? { deviceCode } : {}) });
    return tenant;
  }

  /** Quem está conectado, para reconhecer as branches da própria pessoa pelo autor do commit. */
  async function whoAmI(org: string, signal?: AbortSignal): Promise<{ email?: string; name?: string }> {
    const data = await connectionData(org, signal).catch(() => ({}) as ConnectionData);
    const email = data.authenticatedUser?.properties?.Account?.$value?.toLowerCase();
    const name = data.authenticatedUser?.providerDisplayName?.toLowerCase();
    return { ...(email ? { email } : {}), ...(name ? { name } : {}) };
  }

  const service: AzureServiceWithGit = {
    async signIn({ org, tenantId, step, signal, deviceCode }): Promise<AzureSignIn> {
      cached = null;
      const mode = modeNow();
      const tenant =
        mode === 'pat'
          ? tenantId
          : mode === 'microsoft'
            ? await signInWithMicrosoft(org, tenantId, step, signal, deviceCode)
            : await signInWithCli(org, tenantId, step, signal);
      try {
        const data = await connectionData(org, signal);
        return { account: accountOf(data), method: mode, org: base(org), ...(tenant ? { tenantId: tenant } : {}) };
      } catch (error) {
        if (isAbort(error)) throw error;
        // Entrou na Microsoft, mas o Azure DevOps disse não: esta conta não pertence a esta organização.
        if (mode !== 'pat' && error instanceof ConnectError && error.kind === 'token-invalid') throw new ConnectError('no-access', error.detail);
        throw error;
      }
    },

    async gitAuthorization(signal) {
      const mode = modeNow();
      if (mode === 'pat') {
        const token = pat();
        return token ? `Basic ${Buffer.from(`:${token}`).toString('base64')}` : undefined;
      }
      // O login da pessoa, renovado sem abrir nada; sem ele (ou pelo Azure CLI), o git usa o que já tem.
      if (mode === 'microsoft' && entra?.signedIn()) {
        return entra
          .token(signal)
          .then(({ token }) => `Bearer ${token}`)
          .catch(() => undefined);
      }
      return undefined;
    },

    async discover(org): Promise<AzureDiscovery> {
      const signal = AbortSignal.timeout(120_000);
      const at = base(org);
      const authorization = await auth(signal);
      const [projects, teams, repositories] = await Promise.all([
        http.all<ProjectEntry>(`${at}/_apis/projects?${API}&$top=500`, { auth: authorization, signal }),
        // Os times de todos os projetos: o quadro de um projeto é o backlog de um time. Todos, e não só os da
        // pessoa, porque o projeto que guarda os cards costuma ter times de que ela não faz parte.
        // Sem permissão para ver todos, ficam os times dela.
        http
          .all<TeamEntry>(`${at}/_apis/teams?$top=1000&api-version=7.1-preview.3`, { auth: authorization, signal })
          .catch(() => http.all<TeamEntry>(`${at}/_apis/teams?$mine=true&$top=1000&api-version=7.1-preview.3`, { auth: authorization, signal }))
          .catch(() => [] as TeamEntry[]),
        http.all<RepositoryEntry>(`${at}/_apis/git/repositories?includeAllUrls=true&${API}`, { auth: authorization, signal }),
      ]);

      const found: AzureRepository[] = repositories
        .filter((repository) => !repository.isDisabled && repository.remoteUrl && repository.project?.name)
        .map((repository) => ({
          id: repository.id,
          name: repository.name,
          project: repository.project!.name!,
          remoteUrl: repository.remoteUrl!,
          ...(repository.sshUrl ? { sshUrl: repository.sshUrl } : {}),
          ...(repository.defaultBranch ? { defaultBranch: repository.defaultBranch.replace(/^refs\/heads\//, '') } : {}),
        }));

      const list: AzureProject[] = projects
        .filter((project) => !project.state || project.state === 'wellFormed')
        .map((project) => ({
          name: project.name,
          boards: teams.filter((team) => team.projectName === project.name || team.projectId === project.id).map((team) => team.name),
          repositories: found.filter((repository) => repository.project === project.name).map((repository) => repository.name),
          pipelines: [],
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      return { projects: list, repositories: found };
    },

    async check(org) {
      await connectionData(org);
    },

    async myCards(org, projects, signal) {
      const at = base(org);
      const authorization = await auth(signal);
      const ids: number[] = [];
      for (const project of projects) {
        for (const id of await idsOf(at, project, MY_CARDS, authorization, signal)) if (!ids.includes(id)) ids.push(id);
      }

      const cards: AzureCard[] = [];
      for (let start = 0; start < ids.length; start += CARDS_PER_READ) {
        const batch = ids.slice(start, start + CARDS_PER_READ);
        const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
          `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${CARD_FIELDS.join(',')}&errorPolicy=omit&${API}`,
          { auth: authorization, signal },
        );
        for (const entry of data.value ?? []) {
          // Um card apagado nesse meio-tempo volta vazio.
          if (entry?.fields) cards.push(await cardOf(at, entry, authorization, signal));
        }
      }
      const paths = pathsOf(cards, await ancestorsOf(at, cards, authorization, signal));
      const children = await openChildrenOf(at, cards, authorization, signal);
      return cards.map((card) => ({ ...card, path: paths.get(card.id) ?? [], ...(children ? { openChildren: children.get(card.id) ?? 0 } : {}) }));
    },

    async teamCards(org, projects, signal) {
      const at = base(org);
      const authorization = await auth(signal);
      const ids: number[] = [];
      for (const project of projects) {
        for (const id of (await idsOf(at, project, TEAM_CARDS, authorization, signal)).slice(0, TEAM_CARDS_MAX)) if (!ids.includes(id)) ids.push(id);
      }
      const cards: AzureCard[] = [];
      for (let start = 0; start < ids.length; start += CARDS_PER_READ) {
        const batch = ids.slice(start, start + CARDS_PER_READ);
        const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
          `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${CARD_FIELDS.join(',')}&errorPolicy=omit&${API}`,
          { auth: authorization, signal },
        );
        for (const entry of data.value ?? []) if (entry?.fields) cards.push(await cardOf(at, entry, authorization, signal));
      }
      // Um estado de "feito" com outro nome (num processo da empresa) sai pela categoria.
      return cards.filter((card) => card.category === 'proposed' || card.category === 'in-progress');
    },

    async boardCards(org, projects, signal) {
      // O board inteiro na árvore de Tarefas (18/12): Iniciativas, Épicos, Features e User Stories (e Bugs) de todas
      // as colunas, de qualquer pessoa. Antes a árvore só tinha o que ficava acima das tarefas da pessoa, e depois
      // parava nos Épicos. Os prontos vêm também (a coluna Done), os mexidos por último primeiro; os removidos e
      // cancelados não são coluna e ficam de fora. Das histórias prontas, só as dos últimos meses.
      const at = base(org);
      const authorization = await auth(signal);
      const inProject = '[System.TeamProject] = @project';
      const portfolio = `${inProject} AND ${NOT_CONTAINER_WIQL} AND [System.WorkItemType] NOT IN GROUP 'Microsoft.FeatureCategory'`;
      const features = `${inProject} AND [System.WorkItemType] IN GROUP 'Microsoft.FeatureCategory'`;
      const stories = `${inProject} AND ([System.WorkItemType] IN GROUP 'Microsoft.RequirementCategory' OR [System.WorkItemType] IN GROUP 'Microsoft.BugCategory')`;
      const open = `[System.State] NOT IN ${CLOSED_WIQL}`;
      const done = `[System.State] IN ${CLOSED_WIQL} AND [System.State] NOT IN ${GONE_WIQL}`;
      const order = 'ORDER BY [System.ChangedDate] DESC';
      const fields = ['System.Id', 'System.WorkItemType', 'System.Title', 'System.State', 'System.BoardColumn', 'System.Parent', 'System.AreaPath', 'System.TeamProject', 'System.AssignedTo'];
      const cards: BoardCard[] = [];
      const seen = new Set<number>();
      for (const project of projects) {
        const ask = (where: string, top: number): Promise<number[]> => idsOf(at, project, `SELECT [System.Id] FROM WorkItems WHERE ${where} ${order}`, authorization, signal, top);
        const quiet = (where: string, top: number): Promise<number[]> => ask(where, top).catch(() => [] as number[]);
        // As Iniciativas e os Épicos abertos têm de vir: sem eles, a árvore não tem por onde começar.
        const found = await Promise.all([
          ask(`${portfolio} AND ${open}`, BOARD_OPEN_MAX),
          quiet(`${portfolio} AND ${done}`, BOARD_DONE_MAX),
          quiet(`${features} AND ${open}`, BOARD_OPEN_MAX),
          quiet(`${features} AND ${done}`, BOARD_DONE_MAX),
          quiet(`${stories} AND ${open}`, BOARD_STORIES_MAX),
          quiet(`${stories} AND ${done} AND [System.ChangedDate] >= @Today - ${BOARD_DONE_DAYS}`, BOARD_DONE_MAX),
        ]);
        const ids = [...new Set(found.flat())].filter((id) => !seen.has(id));
        for (const entry of await itemsOf(at, ids, fields, authorization, signal)) {
          const got = entry.fields!;
          seen.add(entry.id);
          const state = String(got['System.State'] ?? '');
          const parent = got['System.Parent'];
          const column = String(got['System.BoardColumn'] ?? '').trim();
          const area = String(got['System.AreaPath'] ?? '');
          const home = String(got['System.TeamProject'] ?? project);
          const assigned = got['System.AssignedTo'];
          const assignedTo = typeof assigned === 'object' && assigned && 'displayName' in assigned ? String((assigned as { displayName?: unknown }).displayName ?? '') : typeof assigned === 'string' ? assigned : '';
          cards.push({
            id: entry.id,
            type: String(got['System.WorkItemType'] ?? ''),
            title: String(got['System.Title'] ?? ''),
            url: `${at}/${encodeURIComponent(home)}/_workitems/edit/${entry.id}`,
            project: home,
            state,
            ...(column ? { column } : {}),
            ...(area ? { area } : {}),
            ...(assignedTo ? { assignedTo } : {}),
            ...(typeof parent === 'number' ? { parentId: parent } : {}),
            ...(CLOSED_STATE.test(state) || CLOSED_WIQL.includes(`'${state}'`) ? { closed: true as const } : {}),
          });
        }
      }
      return cards;
    },

    async card(org, id) {
      const at = base(org);
      const authorization = await auth();
      const { data } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?fields=${CARD_FIELDS.join(',')}&${API}`, { auth: authorization });
      return cardOf(at, data, authorization);
    },

    async allCards(org, scopes, query, signal) {
      // "Todo o board" (18/12): os cards de qualquer pessoa nas áreas dos boards; o Azure filtra estado, tipo, pessoa e ano. Só leitura.
      const at = base(org);
      const authorization = await auth(signal);
      const ids: number[] = [];
      let truncated = false;
      for (const scope of scopes) {
        const found = await idsOf(at, scope.project, allCardsWiql(scope.area, query), authorization, signal);
        if (found.length >= ALL_CARDS_MAX) truncated = true;
        for (const id of found) if (!ids.includes(id)) ids.push(id);
      }
      const chosen = ids.slice(0, ALL_CARDS_MAX);
      if (ids.length > chosen.length) truncated = true;
      const fields = ['System.Id', 'System.TeamProject', 'System.WorkItemType', 'System.Title', 'System.State', 'System.AssignedTo', 'System.CreatedDate', 'System.ChangedDate', 'System.AreaPath', 'System.Parent'];
      const entries = await itemsOf(at, chosen, fields, authorization, signal);
      // Os de cima, subindo um nível por vez até a raiz: o caminho de cada card (Iniciativa › Épico › Feature), para filtrar e agrupar.
      const parents = new Map<number, { id: number; type: string; title: string; parentId?: number }>();
      let wanted = [...new Set(entries.flatMap((entry) => (typeof entry.fields?.['System.Parent'] === 'number' ? [entry.fields['System.Parent'] as number] : [])))];
      for (let round = 0; round < MAX_DEPTH && wanted.length > 0; round += 1) {
        const found = await itemsOf(at, wanted, ['System.Id', 'System.WorkItemType', 'System.Title', 'System.Parent'], authorization, signal);
        for (const entry of found) {
          const up = entry.fields?.['System.Parent'];
          parents.set(entry.id, { id: entry.id, type: text(entry.fields?.['System.WorkItemType']), title: text(entry.fields?.['System.Title']), ...(typeof up === 'number' ? { parentId: up } : {}) });
        }
        wanted = [...new Set(found.flatMap((entry) => (typeof entry.fields?.['System.Parent'] === 'number' ? [entry.fields['System.Parent'] as number] : [])))].filter((id) => !parents.has(id));
      }
      const pathOfParent = (id: number | undefined): Array<{ id: number; type: string; title: string }> => {
        const path: Array<{ id: number; type: string; title: string }> = [];
        for (let at = id === undefined ? undefined : parents.get(id); at && !path.some((each) => each.id === at!.id); at = at.parentId === undefined ? undefined : parents.get(at.parentId)) path.unshift({ id: at.id, type: at.type, title: at.title });
        return path;
      };
      const cards: AllCard[] = [];
      for (const entry of entries) {
        const f = entry.fields ?? {};
        const project = text(f['System.TeamProject']);
        const type = text(f['System.WorkItemType']);
        const state = text(f['System.State']);
        const name = personName(f['System.AssignedTo']);
        const key = personMail(f['System.AssignedTo']);
        const path = pathOfParent(typeof f['System.Parent'] === 'number' ? (f['System.Parent'] as number) : undefined);
        const parent = path.at(-1);
        cards.push({
          id: entry.id,
          project,
          type,
          title: text(f['System.Title']),
          state,
          category: await categoryOf(at, project, type, state, authorization, signal),
          url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${entry.id}`,
          createdAt: text(f['System.CreatedDate']),
          changedAt: text(f['System.ChangedDate']),
          ...(name ? { assignedTo: name } : {}),
          ...(key ? { assignedToKey: key } : {}),
          ...(text(f['System.AreaPath']) ? { area: text(f['System.AreaPath']) } : {}),
          ...(parent ? { parent } : {}),
          ...(path.length > 0 ? { path } : {}),
        });
      }
      // Na ordem da consulta: o que mexeu por último primeiro.
      const order = new Map(chosen.map((id, index) => [id, index]));
      cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      return { at: new Date().toISOString(), cards, truncated };
    },

    async allCardsFacets(org, boards, signal) {
      const at = base(org);
      const authorization = await auth(signal);
      type Kind = { name?: string; isDisabled?: boolean; states?: Array<{ name?: string; category?: string }> };
      const states: CardState[] = [];
      const kinds = new Set<string>();
      for (const project of [...new Set(boards.map((board) => board.project))]) {
        const { data } = await http.json<{ value?: Kind[] }>(`${at}/${encodeURIComponent(project)}/_apis/wit/workitemtypes?${API}`, { auth: authorization, signal });
        for (const kind of data.value ?? []) {
          if (!kind.name || kind.isDisabled) continue;
          kinds.add(kind.name);
          // Alguns servidores não mandam os estados junto: aí vêm do tipo, como no resto do app.
          const own = kind.states
            ? kind.states.flatMap((entry) => (entry.name && entry.category && CATEGORIES[entry.category] ? [{ name: entry.name, category: CATEGORIES[entry.category]! }] : []))
            : await statesIn(at, project, kind.name, authorization, signal);
          states.push(...own);
        }
      }
      const people: CardPerson[] = [];
      for (const board of boards) {
        const team = board.board || (await defaultTeamOf(at, board.project, authorization));
        if (!team) continue;
        const { data } = await http
          .json<{ value?: Array<{ identity?: { displayName?: string; uniqueName?: string; isContainer?: boolean } }> }>(
            `${at}/_apis/projects/${encodeURIComponent(board.project)}/teams/${encodeURIComponent(team)}/members?$top=500&${API}`,
            { auth: authorization, signal },
          )
          .catch(() => ({ data: { value: [] } }));
        for (const member of data.value ?? []) {
          const who = member.identity;
          if (who?.uniqueName && !who.isContainer) people.push({ name: who.displayName ?? who.uniqueName, key: who.uniqueName.trim().toLowerCase() });
        }
      }
      return { states: orderStates(states), types: [...kinds].sort((a, b) => a.localeCompare(b, 'pt-BR')), people };
    },

    async similarCards(org, project, words, signal) {
      // "Já existe?" (17/12): os cards do projeto cujo título cita as palavras do pedido, abertos ou mexidos há pouco. Só leitura.
      const chosen = [...new Set(words.map((word) => word.replace(/[^\p{L}\p{N}_-]/gu, '')).filter((word) => word.length >= 3))].slice(0, 6);
      if (chosen.length === 0) return [];
      const at = base(org);
      const authorization = await auth(signal);
      const titles = chosen.map((word) => `[System.Title] CONTAINS '${word.replace(/'/g, "''")}'`).join(' OR ');
      const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND (${titles}) AND [System.ChangedDate] >= @Today - 180 ORDER BY [System.ChangedDate] DESC`;
      const ids = (await idsOf(at, project, query, authorization, signal)).slice(0, SIMILAR_MAX);
      if (ids.length === 0) return [];
      const fields = ['System.Title', 'System.WorkItemType', 'System.State', 'System.AssignedTo', 'System.TeamProject'];
      const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(`${at}/_apis/wit/workitems?ids=${ids.join(',')}&fields=${fields.join(',')}&errorPolicy=omit&${API}`, { auth: authorization, signal });
      return (data.value ?? []).flatMap((entry) => {
        const got = entry?.fields;
        if (!entry || !got) return [];
        const state = String(got['System.State'] ?? '');
        const assigned = got['System.AssignedTo'];
        const assignedTo = typeof assigned === 'object' && assigned && 'displayName' in assigned ? String((assigned as { displayName?: unknown }).displayName ?? '') : typeof assigned === 'string' ? assigned : '';
        return [
          {
            id: entry.id,
            title: String(got['System.Title'] ?? ''),
            type: String(got['System.WorkItemType'] ?? ''),
            state,
            closed: CLOSED_STATE.test(state),
            url: `${at}/${encodeURIComponent(String(got['System.TeamProject'] ?? project))}/_workitems/edit/${entry.id}`,
            ...(assignedTo ? { assignedTo } : {}),
          },
        ];
      });
    },

    async searchParents(org, project, text, signal) {
      // "Fica dentro de" (17/12): a busca vai ao Azure, no projeto todo, quando a lista lida não tem o card.
      // Pelo número, o card que for (aberto, de qualquer área); por palavras, os cards de cima abertos com todas elas no título.
      const at = base(org);
      const authorization = await auth(signal);
      const number = /^#?\s*(\d{1,9})$/.exec(text.trim())?.[1];
      let ids: number[];
      if (number) ids = [Number(number)];
      else {
        const words = [...new Set(text.split(/\s+/).map((word) => word.replace(/[^\p{L}\p{N}_-]/gu, '')).filter((word) => word.length >= 2))].slice(0, 5);
        if (words.length === 0) return [];
        const titles = words.map((word) => `[System.Title] CONTAINS '${word.replace(/'/g, "''")}'`).join(' AND ');
        const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND ${NOT_CONTAINER_WIQL} AND [System.State] NOT IN ${CLOSED_WIQL} AND ${titles} ORDER BY [System.ChangedDate] DESC`;
        ids = (await idsOf(at, project, query, authorization, signal)).slice(0, PARENT_SEARCH_MAX);
      }
      return ids.length > 0 ? containersOf(at, ids, authorization, signal) : [];
    },

    async cardDescription(org, id) {
      // O card em dia (17/12): a descrição de agora e a revisão, para trocar só "O que foi feito" e "Como está".
      const at = base(org);
      const authorization = await auth();
      const { data } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?fields=System.Description,Microsoft.VSTS.TCM.ReproSteps,System.WorkItemType&${API}`, { auth: authorization });
      const fields = data.fields ?? {};
      const bug = /^bug$/i.test(String(fields['System.WorkItemType'] ?? '')) && typeof fields['Microsoft.VSTS.TCM.ReproSteps'] === 'string';
      const field = bug ? 'Microsoft.VSTS.TCM.ReproSteps' : 'System.Description';
      return { rev: data.rev, html: String(fields[field] ?? ''), field };
    },

    cardTarget(org, project, team) {
      const key = [base(org), project, team].join('\n');
      let target = targets.get(key);
      if (!target) {
        target = (async (): Promise<CardTarget> => {
          const at = base(org);
          const authorization = await auth();
          // Sem time escolhido (o projeto dos cards antes de se saber os times dele): o time padrão do projeto.
          const chosen = team || (await defaultTeamOf(at, project, authorization));
          if (!chosen) return { type: 'User Story', areaPath: project };
          const teamAt = `${at}/${encodeURIComponent(project)}/${encodeURIComponent(chosen)}`;
          const [area, backlog] = await Promise.all([
            http.json<{ defaultValue?: string }>(`${teamAt}/_apis/work/teamsettings/teamfieldvalues?${API}`, { auth: authorization }),
            http.json<{ requirementBacklog?: { defaultWorkItemType?: { name?: string }; workItemTypes?: Array<{ name?: string }> } }>(
              `${teamAt}/_apis/work/backlogconfiguration?${API}`,
              { auth: authorization },
            ),
          ]);
          const requirements = backlog.data.requirementBacklog;
          return {
            // O tipo que o backlog do time adiciona: User Story, Product Backlog Item, Requirement...
            type: requirements?.defaultWorkItemType?.name ?? requirements?.workItemTypes?.[0]?.name ?? 'User Story',
            areaPath: area.data.defaultValue || project,
          };
        })();
        // Se falhar, pede de novo na próxima vez.
        target.catch(() => targets.delete(key));
        targets.set(key, target);
      }
      return target;
    },

    cardTypes(org, project) {
      const key = [base(org), project].join('\n');
      let found = types.get(key);
      if (!found) {
        found = (async (): Promise<CardTypeInfo[]> => {
          const at = `${base(org)}/${encodeURIComponent(project)}`;
          const authorization = await auth();
          type Kind = { name?: string; isDisabled?: boolean; fields?: Array<{ referenceName?: string }> };
          type Category = { referenceName?: string; workItemTypes?: Array<{ name?: string }> };
          const [kinds, categories] = await Promise.all([
            http.json<{ value?: Kind[] }>(`${at}/_apis/wit/workitemtypes?${API}`, { auth: authorization }),
            http.json<{ value?: Category[] }>(`${at}/_apis/wit/workitemtypecategories?${API}`, { auth: authorization }),
          ]);
          // Os tipos escondidos (Test Case, Code Review...) não são criados à mão no board.
          const hidden = new Set(
            (categories.data.value ?? [])
              .filter((category) => category.referenceName === 'Microsoft.HiddenCategory')
              .flatMap((category) => (category.workItemTypes ?? []).map((kind) => kind.name ?? '')),
          );
          return (kinds.data.value ?? []).flatMap((kind) =>
            kind.name && !kind.isDisabled && !hidden.has(kind.name)
              ? [{ name: kind.name, fields: (kind.fields ?? []).flatMap((field) => (field.referenceName ? [field.referenceName] : [])) }]
              : [],
          );
        })();
        found.catch(() => types.delete(key));
        types.set(key, found);
      }
      return found;
    },

    boardPattern(org, project, team, signal) {
      const key = [base(org), project, team].join('\n');
      const kept = patterns.get(key);
      if (kept && Date.now() - kept.at < PATTERN_MS) return kept.pattern;
      const pattern = (async (): Promise<BoardPattern> => {
        const at = base(org);
        const authorization = await auth(signal);
        const target = await service.cardTarget(org, project, team);
        const area = target.areaPath.replace(/'/g, "''");
        const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AreaPath] UNDER '${area}' AND [System.CreatedDate] >= @Today - 120 ORDER BY [System.CreatedDate] DESC`;
        const ids = (await idsOf(at, project, query, authorization, signal)).slice(0, BOARD_SAMPLE_MAX);
        const samples: BoardSample[] = [];
        if (ids.length > 0) {
          // Sem `fields`: o Azure devolve todos os campos preenchidos de cada card, os da empresa também.
          const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(`${at}/_apis/wit/workitems?ids=${ids.join(',')}&errorPolicy=omit&${API}`, { auth: authorization, signal });
          for (const entry of data.value ?? []) {
            const fields = entry?.fields;
            if (!fields) continue;
            samples.push({ type: String(fields['System.WorkItemType'] ?? ''), title: String(fields['System.Title'] ?? ''), fields });
          }
        }
        const chosen = team || (await defaultTeamOf(at, project, authorization));
        let iterations: BoardIteration[] = [];
        if (chosen) {
          type Iteration = { name?: string; path?: string; attributes?: { startDate?: string | null; finishDate?: string | null; timeFrame?: string } };
          const answer = await http
            .json<{ value?: Iteration[] }>(`${at}/${encodeURIComponent(project)}/${encodeURIComponent(chosen)}/_apis/work/teamsettings/iterations?${API}`, { auth: authorization, signal })
            .catch(() => null);
          iterations = (answer?.data.value ?? []).flatMap((each): BoardIteration[] => {
            const when = each.attributes?.timeFrame;
            if (!each.path || (when !== 'current' && when !== 'future')) return [];
            const day = (value: string | null | undefined): string | undefined => (value ? value.slice(0, 10) : undefined);
            const start = day(each.attributes?.startDate);
            const finish = day(each.attributes?.finishDate);
            return [{ path: each.path, name: each.name ?? each.path, when, ...(start ? { start } : {}), ...(finish ? { finish } : {}) }];
          });
        }
        // Os cards de cima abertos do board: onde um card novo pode ficar (Iniciativa › Épico › Feature).
        // 17/12: antes só os 60 mexidos por último da área do time; Iniciativas e Épicos de uma área acima
        // (o portfólio) e os mais antigos ficavam de fora. Agora: os da área (até 500), as Iniciativas e os
        // Épicos abertos do projeto todo, e os pais de cada um que ainda faltarem.
        const open = `[System.State] NOT IN ${CLOSED_WIQL}`;
        const inArea = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AreaPath] UNDER '${area}' AND ${NOT_CONTAINER_WIQL} AND ${open} ORDER BY [System.ChangedDate] DESC`;
        const portfolio = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND ${NOT_CONTAINER_WIQL} AND [System.WorkItemType] NOT IN GROUP 'Microsoft.FeatureCategory' AND ${open} ORDER BY [System.ChangedDate] DESC`;
        const [areaIds, portfolioIds] = await Promise.all([
          idsOf(at, project, inArea, authorization, signal).catch(() => [] as number[]),
          idsOf(at, project, portfolio, authorization, signal).catch(() => [] as number[]),
        ]);
        const containers = await containersOf(at, [...new Set([...areaIds.slice(0, CONTAINERS_MAX), ...portfolioIds.slice(0, PORTFOLIO_MAX)])], authorization, signal);
        return { ...boardPatternOf(samples, iterations), containers };
      })();
      pattern.catch(() => patterns.delete(key));
      patterns.set(key, { at: Date.now(), pattern });
      return pattern;
    },

    async createCard(org, project, type, fields, options = {}) {
      const at = base(org);
      const authorization = await auth();
      const typed = '$' + encodeURIComponent(type);
      const url = `${at}/${encodeURIComponent(project)}/_apis/wit/workitems/${typed}?${API}${options.validateOnly ? '&validateOnly=true' : ''}`;
      let created: WorkItemEntry;
      try {
        ({ data: created } = await http.json<WorkItemEntry>(url, {
          auth: authorization,
          method: 'POST',
          body: [
            ...fields,
            ...(options.links ?? []).map((link) => ({
              op: 'add',
              path: '/relations/-',
              // O pai na árvore; e o predecessor ("precisa vir antes"), que o Azure mostra nos dois cards.
              value: { rel: link.kind === 'parent' ? 'System.LinkTypes.Hierarchy-Reverse' : 'System.LinkTypes.Dependency-Reverse', url: `${at}/_apis/wit/workItems/${link.id}` },
            })),
          ],
          contentType: 'application/json-patch+json',
          // Só a pergunta se ele aceitaria pode ser repetida; uma criação, nunca.
          repeat: options.validateOnly ? 'read' : 'change',
        }));
      } catch (error) {
        // As regras do Azure disseram não: o que ele disse vai para a pessoa.
        if (error instanceof ConnectError && error.kind === 'unexpected' && error.detail?.startsWith('400')) throw new CardRefusedError(error.detail.slice(4).trim());
        throw error;
      }
      const state = text(created.fields?.['System.State']);
      return {
        id: created.id,
        rev: created.rev,
        url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${created.id}`,
        state,
        category: await categoryOf(at, project, type, state, authorization),
      };
    },

    async deleteCard(org, project, id) {
      const at = base(org);
      // destroy=false: o card vai para a Lixeira do projeto, de onde dá para restaurar.
      await http.json<unknown>(`${at}/${encodeURIComponent(project)}/_apis/wit/workitems/${id}?destroy=false&${API}`, {
        auth: await auth(),
        method: 'DELETE',
        repeat: 'change',
      });
    },

    async findCreated(org, project, title) {
      const at = base(org);
      const authorization = await auth();
      const quoted = title.replace(/'/g, "''");
      return idsOf(
        at,
        project,
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.CreatedBy] = @Me AND [System.CreatedDate] >= @Today - 1 AND [System.Title] = '${quoted}' ORDER BY [System.CreatedDate] DESC`,
        authorization,
      );
    },

    async finishedCards(org, projects, signal) {
      const at = base(org);
      const authorization = await auth(signal);
      const ids: number[] = [];
      for (const project of projects) {
        try {
          for (const id of await idsOf(at, project, FINISHED_CARDS, authorization, signal)) if (!ids.includes(id)) ids.push(id);
        } catch (error) {
          // Um processo sem a data de fechamento (ou um projeto sem acesso) não impede os outros.
          if (signal?.aborted) throw error;
        }
      }
      const found: FinishedWork[] = [];
      const wanted = ids.slice(0, FINISHED_MAX);
      for (let start = 0; start < wanted.length; start += CARDS_PER_READ) {
        const batch = wanted.slice(start, start + CARDS_PER_READ);
        const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
          `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${FINISHED_FIELDS.join(',')}&errorPolicy=omit&${API}`,
          { auth: authorization, signal },
        );
        for (const entry of data.value ?? []) {
          const fields = entry?.fields;
          if (!entry || !fields) continue;
          const finishedAt = text(fields['Microsoft.VSTS.Common.ClosedDate']);
          const startedAt = text(fields['Microsoft.VSTS.Common.ActivatedDate']) || text(fields['System.CreatedDate']);
          if (!finishedAt || !startedAt) continue;
          const project = text(fields['System.TeamProject']);
          const completed = Number(fields['Microsoft.VSTS.Scheduling.CompletedWork']);
          found.push({
            id: `c-${entry.id}`,
            cardId: entry.id,
            title: text(fields['System.Title']).trim() || `Card ${entry.id}`,
            type: text(fields['System.WorkItemType']),
            project,
            startedAt,
            finishedAt,
            ...(Number.isFinite(completed) && completed > 0 ? { completedWork: completed } : {}),
            url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${entry.id}`,
          });
        }
      }
      return found;
    },

    async statesOf(org, project, type) {
      const at = base(org);
      return statesIn(at, project, type, await auth());
    },

    async cardNow(org, id) {
      return cardNowAt(base(org), id, await auth());
    },

    async completedWork(org, id) {
      // Sem a lista de campos: um tipo de card sem Completed Work devolve o card sem ele, em vez de um erro.
      const { data } = await http.json<WorkItemEntry>(`${base(org)}/_apis/wit/workitems/${id}?${API}`, { auth: await auth() });
      const fields = data.fields ?? {};
      const completed = fields['Microsoft.VSTS.Scheduling.CompletedWork'];
      return { rev: data.rev, type: text(fields['System.WorkItemType']), ...(typeof completed === 'number' && Number.isFinite(completed) ? { completed } : {}) };
    },

    async cardStatus(org, id) {
      const at = base(org);
      const authorization = await auth();
      // Com as ligações, o Azure devolve todos os campos: não dá para pedir só alguns junto.
      const { data } = await http.json<WorkItemEntry & { relations?: Array<{ rel?: string; url?: string }> | null }>(
        `${at}/_apis/wit/workitems/${id}?$expand=relations&${API}`,
        { auth: authorization },
      );
      const fields = data.fields ?? {};
      const project = text(fields['System.TeamProject']);
      const type = text(fields['System.WorkItemType']);
      const state = text(fields['System.State']);
      const childIds = [...new Set((data.relations ?? []).flatMap((relation) => (relation.rel === HIERARCHY_FORWARD ? [idInUrl(relation.url)] : [])))].filter(
        (child): child is number => typeof child === 'number',
      );
      const children: CardChild[] = [];
      for (let start = 0; start < childIds.length; start += CARDS_PER_READ) {
        const batch = childIds.slice(start, start + CARDS_PER_READ);
        const { data: read } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
          `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${CHILD_FIELDS.join(',')}&errorPolicy=omit&${API}`,
          { auth: authorization },
        );
        for (const entry of read.value ?? []) {
          // Um filho que a pessoa não pode ver volta vazio: fica de fora.
          if (!entry?.fields) continue;
          const childProject = text(entry.fields['System.TeamProject']);
          const childType = text(entry.fields['System.WorkItemType']);
          const childState = text(entry.fields['System.State']);
          const assignedTo = personName(entry.fields['System.AssignedTo']);
          children.push({
            id: entry.id,
            type: childType,
            title: text(entry.fields['System.Title']).trim() || `Card ${entry.id}`,
            state: childState,
            category: await categoryOf(at, childProject, childType, childState, authorization),
            url: `${at}/${encodeURIComponent(childProject)}/_workitems/edit/${entry.id}`,
            ...(assignedTo ? { assignedTo } : {}),
          });
        }
      }
      const [states, rules] = await Promise.all([statesIn(at, project, type, authorization), transitionsIn(at, project, type, authorization)]);
      return {
        id: data.id,
        rev: data.rev,
        project,
        type,
        title: text(fields['System.Title']).trim() || `Card ${data.id}`,
        url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${data.id}`,
        state,
        category: await categoryOf(at, project, type, state, authorization),
        ...parentOf(fields),
        moves: movesFrom(states, rules, state),
        children: sortChildren(children),
        about: aboutOf(fields, personName(fields['System.AssignedTo'])),
      };
    },

    async cardForecast(org, id, signal) {
      const at = base(org);
      const authorization = await auth(signal);
      const { data: top } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?fields=System.Id,System.TeamProject,System.WorkItemType,System.Title,System.AreaPath&${API}`, { auth: authorization, signal });
      const fields = top.fields ?? {};
      const project = text(fields['System.TeamProject']);
      const area = text(fields['System.AreaPath']) || project;
      // A árvore inteira debaixo do card (os filhos dos filhos), numa consulta só.
      const { data: tree } = await http.json<{ workItemRelations?: Array<{ source?: { id?: number } | null; target?: { id?: number } | null }> }>(
        `${at}/${encodeURIComponent(project)}/_apis/wit/wiql?${API}`,
        {
          auth: authorization,
          signal,
          method: 'POST',
          body: { query: `SELECT [System.Id] FROM WorkItemLinks WHERE [Source].[System.Id] = ${Math.trunc(id)} AND [System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward' MODE (Recursive)` },
          repeat: 'read',
        },
      );
      const parentOf = new Map<number, number>();
      for (const relation of tree.workItemRelations ?? []) {
        const child = relation.target?.id;
        const parent = relation.source?.id;
        if (typeof child === 'number' && typeof parent === 'number' && child !== id) parentOf.set(child, parent);
      }
      const ids = [...parentOf.keys()].slice(0, FORECAST_ITEMS_MAX);
      const found: Array<ForecastItem & { parentId?: number }> = [];
      for (let start = 0; start < ids.length; start += CARDS_PER_READ) {
        const batch = ids.slice(start, start + CARDS_PER_READ);
        const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(`${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${CHILD_FIELDS.join(',')}&errorPolicy=omit&${API}`, { auth: authorization, signal });
        for (const entry of data.value ?? []) {
          if (!entry?.fields) continue;
          const childProject = text(entry.fields['System.TeamProject']);
          const type = text(entry.fields['System.WorkItemType']);
          const state = text(entry.fields['System.State']);
          const assignedTo = personName(entry.fields['System.AssignedTo']);
          found.push({
            id: entry.id,
            type,
            title: text(entry.fields['System.Title']).trim() || `Card ${entry.id}`,
            state,
            category: await categoryOf(at, childProject, type, state, authorization, signal),
            ...(assignedTo ? { assignedTo } : {}),
            ...(parentOf.has(entry.id) && parentOf.get(entry.id) !== id ? { parentId: parentOf.get(entry.id)! } : {}),
          });
        }
      }
      const items = leavesOf(found).map(({ parentId: _parent, ...item }) => item);
      // O ritmo: os cards do mesmo tipo dos de ponta, na mesma área, fechados nos últimos dois meses.
      const types = [...new Set(items.map((item) => item.type))].slice(0, 8);
      const closed: string[] = [];
      if (types.length > 0) {
        const quoted = (value: string): string => `'${value.replace(/'/g, "''")}'`;
        const closedIds = await idsOf(
          at,
          project,
          `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AreaPath] UNDER ${quoted(area)} AND [System.WorkItemType] IN (${types.map(quoted).join(', ')}) AND [Microsoft.VSTS.Common.ClosedDate] >= @Today - ${PACE_DAYS} ORDER BY [Microsoft.VSTS.Common.ClosedDate] DESC`,
          authorization,
          signal,
        ).catch(() => [] as number[]);
        for (let start = 0; start < closedIds.length; start += CARDS_PER_READ) {
          const batch = closedIds.slice(start, start + CARDS_PER_READ);
          const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(`${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=System.Id,Microsoft.VSTS.Common.ClosedDate&errorPolicy=omit&${API}`, { auth: authorization, signal });
          for (const entry of data.value ?? []) {
            const closedAt = text(entry?.fields?.['Microsoft.VSTS.Common.ClosedDate']);
            if (closedAt) closed.push(closedAt);
          }
        }
      }
      return {
        card: { id, type: text(fields['System.WorkItemType']), title: text(fields['System.Title']).trim() || `Card ${id}`, url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${id}` },
        items,
        closed,
        days: PACE_DAYS,
      };
    },

    async changeCard(org, id, changes, rev) {
      const at = base(org);
      const authorization = await auth();
      let changed: WorkItemEntry;
      try {
        ({ data: changed } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?${API}`, {
          auth: authorization,
          method: 'PATCH',
          // Só se ninguém mudou o card desde que foi lido: nada é sobrescrito.
          body: [{ op: 'test', path: '/rev', value: rev }, ...changes],
          contentType: 'application/json-patch+json',
          // Uma mudança nunca é enviada duas vezes: uma que pode ter acontecido é conferida antes.
          repeat: 'change',
        }));
      } catch (error) {
        if (!(error instanceof ConnectError) || error.kind !== 'unexpected') throw error;
        const status = error.detail?.slice(0, 3);
        if (status === '409' || status === '412') throw new CardChangedError();
        if (status === '400') {
          // Uma revisão que não bate mais também dá 400: o próprio card diz qual dos dois foi.
          const now = await cardNowAt(at, id, authorization);
          if (now.rev !== rev) throw new CardChangedError();
          throw new CardRefusedError(said(error));
        }
        throw error;
      }
      const fields = changed.fields ?? {};
      const state = text(fields['System.State']);
      return {
        rev: changed.rev,
        state,
        category: await categoryOf(at, text(fields['System.TeamProject']), text(fields['System.WorkItemType']), state, authorization),
      };
    },

    async setCardParent(org, id, parentId, rev) {
      const at = base(org);
      const authorization = await auth();
      // As ligações como estão: o pai de antes sai pelo lugar dele na lista, e o novo entra.
      const { data } = await http.json<{ rev?: number; relations?: Array<{ rel?: string; url?: string }> | null }>(`${at}/_apis/wit/workitems/${id}?$expand=relations&${API}`, { auth: authorization });
      if (data.rev !== undefined && data.rev !== rev) throw new CardChangedError();
      const index = (data.relations ?? []).findIndex((relation) => relation.rel === HIERARCHY_REVERSE);
      let changed: WorkItemEntry;
      try {
        ({ data: changed } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?${API}`, {
          auth: authorization,
          method: 'PATCH',
          body: [
            { op: 'test', path: '/rev', value: rev },
            ...(index >= 0 ? [{ op: 'remove', path: `/relations/${index}` }] : []),
            { op: 'add', path: '/relations/-', value: { rel: HIERARCHY_REVERSE, url: `${at}/_apis/wit/workItems/${parentId}` } },
          ],
          contentType: 'application/json-patch+json',
          repeat: 'change',
        }));
      } catch (error) {
        if (!(error instanceof ConnectError) || error.kind !== 'unexpected') throw error;
        const status = error.detail?.slice(0, 3);
        if (status === '409' || status === '412') throw new CardChangedError();
        if (status === '400') throw new CardRefusedError(said(error));
        throw error;
      }
      const fields = changed.fields ?? {};
      const state = text(fields['System.State']);
      return { rev: changed.rev, state, category: await categoryOf(at, text(fields['System.TeamProject']), text(fields['System.WorkItemType']), state, authorization) };
    },

    async linkArtifacts(org, id, links) {
      const at = base(org);
      const authorization = await auth();
      // O id do projeto e do repositório (o Azure liga por eles, não pelo nome): um pedido por repositório.
      const ids = new Map<string, { project: string; repository: string } | null>();
      const idsOf = async (project: string, repository: string): Promise<{ project: string; repository: string } | null> => {
        const key = `${project}\n${repository}`;
        if (!ids.has(key)) {
          const found = await http
            .json<{ id?: string; project?: { id?: string } }>(`${at}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}?${API}`, { auth: authorization })
            .then(({ data }) => (data.id && data.project?.id ? { project: data.project.id, repository: data.id } : null))
            .catch(() => null);
          ids.set(key, found);
        }
        return ids.get(key) ?? null;
      };
      const wanted: Array<{ url: string; name: string }> = [];
      for (const link of links) {
        if (link.kind === 'build') {
          wanted.push({ url: `vstfs:///Build/Build/${link.buildId}`, name: 'Build' });
          continue;
        }
        const where = await idsOf(link.project, link.repository);
        if (!where) continue;
        const scope = `${where.project}%2F${where.repository}`;
        if (link.kind === 'branch') wanted.push({ url: `vstfs:///Git/Ref/${scope}%2FGB${encodeURIComponent(link.branch)}`, name: 'Branch' });
        else if (link.kind === 'commit') wanted.push({ url: `vstfs:///Git/Commit/${scope}%2F${link.sha}`, name: 'Fixed in Commit' });
        else wanted.push({ url: `vstfs:///Git/PullRequestId/${scope}%2F${link.id}`, name: 'Pull Request' });
      }
      const { data } = await http.json<{ relations?: Array<{ rel?: string; url?: string }> | null }>(`${at}/_apis/wit/workitems/${id}?$expand=relations&${API}`, { auth: authorization });
      const has = new Set((data.relations ?? []).map((relation) => (relation.url ?? '').toLowerCase()));
      const fresh = wanted.filter((link, index) => !has.has(link.url.toLowerCase()) && wanted.findIndex((other) => other.url === link.url) === index);
      if (fresh.length === 0) return { added: 0 };
      try {
        await http.json(`${at}/_apis/wit/workitems/${id}?${API}`, {
          auth: authorization,
          method: 'PATCH',
          body: fresh.map((link) => ({ op: 'add', path: '/relations/-', value: { rel: 'ArtifactLink', url: link.url, attributes: { name: link.name } } })),
          contentType: 'application/json-patch+json',
          repeat: 'change',
        });
      } catch (error) {
        if (error instanceof ConnectError && error.kind === 'unexpected' && error.detail?.startsWith('400')) throw new CardRefusedError(said(error));
        throw error;
      }
      return { added: fresh.length };
    },

    async comments(org, project, id) {
      const at = base(org);
      type Comment = { id?: number; text?: string; createdBy?: { id?: string; displayName?: string }; createdDate?: string };
      const { data } = await http.json<{ comments?: Comment[] }>(
        `${at}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments?$top=20&order=desc&${COMMENTS_API}`,
        { auth: await auth() },
      );
      // Quem está conectado: para os agentes não lerem como recado o que a própria pessoa escreveu.
      const me = await connectionData(org).then((found) => found.authenticatedUser?.id, () => undefined);
      return (data.comments ?? []).flatMap((comment) =>
        typeof comment.id === 'number'
          ? [
              {
                id: comment.id,
                text: text(comment.text),
                ...(comment.createdBy?.displayName ? { by: comment.createdBy.displayName } : {}),
                ...(comment.createdDate ? { at: comment.createdDate } : {}),
                ...(me && comment.createdBy?.id === me ? { mine: true } : {}),
              },
            ]
          : [],
      );
    },

    async createPullRequest(org, project, repository, input) {
      const at = `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/pullrequests`;
      const source = `refs/heads/${input.source}`;
      const target = `refs/heads/${input.target}`;
      type Pr = { pullRequestId?: number; repository?: { webUrl?: string } };
      const urlOf = (pr: Pr): { id: number; url: string } => {
        const id = pr.pullRequestId ?? 0;
        const web = pr.repository?.webUrl ?? `${base(org)}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repository)}`;
        return { id, url: `${web}/pullrequest/${id}` };
      };
      // Um que já está aberto para estas branches é o mesmo: nunca dois.
      const open = await http.json<{ value?: Pr[] }>(
        `${at}?searchCriteria.sourceRefName=${encodeURIComponent(source)}&searchCriteria.targetRefName=${encodeURIComponent(target)}&searchCriteria.status=active&${API}`,
        { auth: await auth() },
      );
      const already = open.data.value?.find((pr) => typeof pr.pullRequestId === 'number');
      if (already) return urlOf(already);
      const { data } = await http.json<Pr>(`${at}?${API}`, {
        auth: await auth(),
        method: 'POST',
        body: {
          sourceRefName: source,
          targetRefName: target,
          title: input.title,
          description: input.description.slice(0, 4000),
          ...workItemRefsOf(input),
          // Um rascunho não pede revisão a ninguém até a pessoa publicar.
          ...(input.draft ? { isDraft: true } : {}),
          // Revisores sugeridos entram como opcionais: as regras do repositório continuam decidindo quem é obrigatório.
          // Com risco alto (REVISAO_PELO_RISCO), os primeiros `requiredReviewers` entram como obrigatórios.
          ...(input.reviewers?.length ? { reviewers: input.reviewers.map((id, index) => ({ id, isRequired: index < (input.requiredReviewers ?? 0) })) } : {}),
        },
        repeat: 'change',
      });
      const created = urlOf(data);
      // Juntar sozinho quando as regras do repositório (aprovações, build) deixarem: a pessoa não precisa voltar para clicar.
      if (input.autoComplete && created.id) await autoComplete(org, project, repository, created.id).catch(() => undefined);
      return created;
    },

    async usualReviewers(org, project, repository, signal) {
      const me = (await connectionData(org, signal)).authenticatedUser?.id;
      type Reviewer = { id?: string; displayName?: string; isContainer?: boolean };
      const { data } = await http.json<{ value?: Array<{ createdBy?: { id?: string }; reviewers?: Reviewer[] }> }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/pullrequests?searchCriteria.status=completed&$top=30&${API}`,
        { auth: await auth(signal), signal },
      );
      const counted = new Map<string, { id: string; name: string; count: number }>();
      for (const pr of data.value ?? []) {
        for (const reviewer of pr.reviewers ?? []) {
          // Grupos (o time, os obrigatórios por regra) já entram pelas regras do repositório.
          if (!reviewer.id || reviewer.isContainer || reviewer.id === me || reviewer.id === pr.createdBy?.id) continue;
          const seen = counted.get(reviewer.id) ?? { id: reviewer.id, name: reviewer.displayName ?? '', count: 0 };
          counted.set(reviewer.id, { ...seen, count: seen.count + 1 });
        }
      }
      return [...counted.values()].sort((a, b) => b.count - a.count).map(({ id, name }) => ({ id, name }));
    },

    async agentPools(org, projects) {
      // Só os pools que os projetos escolhidos usam (as filas de cada projeto), nunca os da organização inteira:
      // a organização tem pools de outros times, e um agente desligado lá não é problema de quem usa o Maestro (0.72.0).
      // Os da Microsoft (hospedados) sempre têm agente, e os de deployment não rodam pipeline: ficam de fora.
      const authorization = await auth();
      type Queue = { projectId?: string; pool?: { id?: number; name?: string; isHosted?: boolean } };
      const queues = (
        await Promise.all(
          [...new Set(projects)].map((project) =>
            http
              .json<{ value?: Queue[] }>(`${base(org)}/${encodeURIComponent(project)}/_apis/distributedtask/queues?${QUEUES_API}`, { auth: authorization })
              .then(({ data }) => data.value ?? []),
          ),
        )
      ).flat();
      const used = new Map<number, string>();
      const projectIds = new Set<string>();
      for (const queue of queues) {
        if (queue.projectId) projectIds.add(queue.projectId);
        if (typeof queue.pool?.id === 'number' && queue.pool.name && !queue.pool.isHosted) used.set(queue.pool.id, queue.pool.name);
      }
      if (used.size === 0) return [];
      const { data } = await http.json<{ value?: Array<{ id?: number; name?: string; isHosted?: boolean; poolType?: string }> }>(`${base(org)}/_apis/distributedtask/pools?${API}`, { auth: authorization });
      const own = (data.value ?? []).filter((pool) => typeof pool.id === 'number' && used.has(pool.id) && !pool.isHosted && pool.poolType !== 'deployment').slice(0, 20);
      const pools = await Promise.all(
        own.map(async (pool) => {
          const agents = await http
            .json<{ value?: Array<{ status?: string; enabled?: boolean }> }>(`${base(org)}/_apis/distributedtask/pools/${pool.id}/agents?${API}`, { auth: authorization })
            .then(({ data: listed }) => listed.value ?? [])
            .catch(() => null);
          if (!agents) return null;
          // Um agente desabilitado de propósito não conta: só os habilitados, ligados ou não.
          const enabled = agents.filter((agent) => agent.enabled !== false);
          const online = enabled.filter((agent) => agent.status === 'online').length;
          const offline = enabled.length - online;
          // Com agente desligado, vale saber se alguma pipeline dos projetos escolhidos espera na fila deste pool:
          // sem ninguém esperando, o pool desligado não atrasa nada. Sem conseguir ler, fica sem o número (e avisa como antes).
          const waiting =
            offline > 0
              ? await http
                  .json<{ value?: Array<{ scopeId?: string; assignTime?: string; finishTime?: string; result?: string }> }>(
                    `${base(org)}/_apis/distributedtask/pools/${pool.id}/jobrequests?$top=200&${JOB_REQUESTS_API}`,
                    { auth: authorization },
                  )
                  .then(({ data: listed }) => (listed.value ?? []).filter((request) => !request.assignTime && !request.finishTime && !request.result && (!request.scopeId || projectIds.size === 0 || projectIds.has(request.scopeId))).length)
                  .catch(() => undefined)
              : 0;
          return { name: pool.name!, online, offline, ...(waiting === undefined ? {} : { waiting }) };
        }),
      );
      return pools.filter((pool): pool is NonNullable<typeof pool> => pool !== null && pool.online + pool.offline > 0);
    },

    async setAutoComplete(org, project, repository, id) {
      await autoComplete(org, project, repository, id);
    },

    async clearAutoComplete(org, project, repository, id) {
      // O Azure DevOps desliga o "juntar sozinho" com o id vazio em quem ligou.
      await http.json(`${pullRequestsAt(org, project, repository)}/${id}?${API}`, {
        auth: await auth(),
        method: 'PATCH',
        body: { autoCompleteSetBy: { id: '00000000-0000-0000-0000-000000000000' } },
        repeat: 'change',
      });
    },

    async ensureScheduler(org, project) {
      const at = `${base(org)}/${encodeURIComponent(project)}`;
      const authorization = await auth();
      type Repo = { id: string; name: string };
      const repositories = await http.all<Repo>(`${at}/_apis/git/repositories?${API}`, { auth: authorization });
      let repository = repositories.find((each) => each.name.toLowerCase() === SCHEDULER_NAME);
      if (!repository) {
        const { data } = await http.json<Repo>(`${at}/_apis/git/repositories?${API}`, { auth: authorization, method: 'POST', body: { name: SCHEDULER_NAME }, repeat: 'change' });
        repository = data;
      }
      const repoAt = `${at}/_apis/git/repositories/${repository.id}`;
      // O arquivo da pipeline, na versão deste app: um de outra versão é reescrito.
      const refs = await http.all<{ name?: string; objectId?: string }>(`${repoAt}/refs?filter=heads/main&${API}`, { auth: authorization });
      const head = refs.find((ref) => ref.name === 'refs/heads/main');
      let current: string | null = null;
      if (head) {
        current = await http
          .json<{ content?: string }>(`${repoAt}/items?path=${encodeURIComponent(SCHEDULER_PATH)}&includeContent=true&$format=json&versionDescriptor.version=main&${API}`, { auth: authorization })
          .then(({ data }) => data.content ?? null)
          .catch(() => null);
      }
      if (current?.split(/\r?\n/)[0]?.trim() !== SCHEDULER_VERSION_LINE) {
        await http.json(`${repoAt}/pushes?${API}`, {
          auth: authorization,
          method: 'POST',
          body: {
            refUpdates: [{ name: 'refs/heads/main', oldObjectId: head?.objectId ?? '0'.repeat(40) }],
            commits: [
              {
                comment: `${SCHEDULER_NAME}: arquivo da versão atual do Maestro`,
                changes: [{ changeType: current === null ? 'add' : 'edit', item: { path: SCHEDULER_PATH }, newContent: { content: SCHEDULER_YAML, contentType: 'rawtext' } }],
              },
            ],
          },
          repeat: 'change',
        });
      }
      const pipelines = await http.all<{ id: number; name: string }>(`${at}/_apis/pipelines?${API}&$top=500`, { auth: authorization });
      const known = pipelines.find((each) => each.name === SCHEDULER_NAME);
      if (known) return { pipelineId: known.id };
      const { data } = await http.json<{ id?: number }>(`${at}/_apis/pipelines?${API}`, {
        auth: authorization,
        method: 'POST',
        body: { name: SCHEDULER_NAME, folder: '\\', configuration: { type: 'yaml', path: SCHEDULER_PATH, repository: { id: repository.id, name: repository.name, type: 'azureReposGit' } } },
        repeat: 'change',
      });
      if (typeof data.id !== 'number') throw new ConnectError('unexpected', 'the scheduler pipeline was not created');
      return { pipelineId: data.id };
    },

    async queueScheduler(org, project, pipelineId, input) {
      const { data } = await http.json<{ id?: number; _links?: { web?: { href?: string } } }>(`${base(org)}/${encodeURIComponent(project)}/_apis/pipelines/${pipelineId}/runs?${API}`, {
        auth: await auth(),
        method: 'POST',
        body: {
          resources: { repositories: { self: { refName: 'refs/heads/main' } } },
          templateParameters: { delayMinutes: String(input.delayMinutes), plan: input.plan, pool: input.pool },
        },
        repeat: 'change',
      });
      const id = data.id ?? 0;
      return { id, url: data._links?.web?.href ?? `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${id}` };
    },

    async schedulerRun(org, project, runId) {
      const { data } = await http.json<{ status?: string; result?: string; tags?: string[] }>(`${base(org)}/${encodeURIComponent(project)}/_apis/build/builds/${runId}?${API}`, {
        auth: await auth(),
      });
      const state = data.status !== 'completed' ? 'waiting' : data.result === 'succeeded' ? 'succeeded' : data.result === 'canceled' ? 'canceled' : 'failed';
      return { state, tags: data.tags ?? [], url: `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${runId}` };
    },

    async cancelRun(org, project, runId) {
      await http.json(`${base(org)}/${encodeURIComponent(project)}/_apis/build/builds/${runId}?${API}`, { auth: await auth(), method: 'PATCH', body: { status: 'cancelling' }, repeat: 'change' });
    },

    async abandonPullRequest(org, project, repository, id) {
      await http.json(`${pullRequestsAt(org, project, repository)}/${id}?${API}`, { auth: await auth(), method: 'PATCH', body: { status: 'abandoned' }, repeat: 'change' });
    },

    async pullRequestThread(org, project, repository, pullRequestId, input) {
      const at = `${pullRequestsAt(org, project, repository)}/${pullRequestId}/threads`;
      const content = input.text.slice(0, 150_000);
      if (input.threadId === undefined) {
        // Uma conversa nova no pull request, com o comentário e o estado dela.
        const { data } = await http.json<{ id?: number }>(`${at}?${API}`, {
          auth: await auth(),
          method: 'POST',
          body: { comments: [{ parentCommentId: 0, content, commentType: 1 }], status: input.status },
          repeat: 'change',
        });
        if (typeof data.id !== 'number') throw new ConnectError('unexpected', 'the thread has no id');
        return data.id;
      }
      // Numa que já existe: a resposta, e o estado novo.
      await http.json(`${at}/${input.threadId}/comments?${API}`, {
        auth: await auth(),
        method: 'POST',
        body: { parentCommentId: 1, content, commentType: 1 },
        repeat: 'change',
      });
      await http.json(`${at}/${input.threadId}?${API}`, { auth: await auth(), method: 'PATCH', body: { status: input.status }, repeat: 'change' });
      return input.threadId;
    },

    async pullRequestThreads(org, project, repository, pullRequestId) {
      const me = (await connectionData(org)).authenticatedUser?.id;
      type Thread = {
        id?: number;
        status?: string;
        isDeleted?: boolean;
        threadContext?: { filePath?: string; rightFileStart?: { line?: number } } | null;
        comments?: Array<{ id?: number; content?: string; commentType?: string; isDeleted?: boolean; publishedDate?: string; author?: { id?: string; displayName?: string } }>;
      };
      const { data } = await http.json<{ value?: Thread[] }>(`${pullRequestsAt(org, project, repository)}/${pullRequestId}/threads?${API}`, { auth: await auth() });
      return (data.value ?? []).flatMap((thread) => {
        if (typeof thread.id !== 'number' || thread.isDeleted) return [];
        const comments = (thread.comments ?? []).flatMap((comment) =>
          typeof comment.id === 'number' && !comment.isDeleted
            ? [
                {
                  id: comment.id,
                  by: comment.author?.displayName ?? '',
                  text: (comment.content ?? '').slice(0, 4000),
                  at: comment.publishedDate ?? '',
                  mine: Boolean(me) && comment.author?.id === me,
                  // As mensagens do próprio Azure (votos, atualizações) não são de ninguém.
                  system: comment.commentType === 'system',
                },
              ]
            : [],
        );
        if (comments.length === 0) return [];
        return [
          {
            id: thread.id,
            status: thread.status ?? 'unknown',
            ...(thread.threadContext?.filePath ? { path: thread.threadContext.filePath.replace(/^\//, '') } : {}),
            ...(thread.threadContext?.rightFileStart?.line ? { line: thread.threadContext.rightFileStart.line } : {}),
            comments,
          },
        ];
      });
    },

    async branches(org, project, repository) {
      const list = await http.all<{ name?: string }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/refs?filter=heads/&${API}`,
        { auth: await auth() },
      );
      return list.flatMap((ref) => (ref.name?.startsWith('refs/heads/') ? [ref.name.slice('refs/heads/'.length)] : []));
    },

    async deleteBranches(org, project, repository, branches) {
      if (branches.length === 0) return;
      // Apaga só se a ponta ainda é o commit que a pessoa viu: quem mexeu depois mantém a branch.
      const { data } = await http.json<{ value?: Array<{ name?: string; success?: boolean; customMessage?: string }> }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/refs?${API}`,
        {
          auth: await auth(),
          method: 'POST',
          body: branches.map((branch) => ({ name: `refs/heads/${branch.name}`, oldObjectId: branch.sha, newObjectId: '0000000000000000000000000000000000000000' })),
          repeat: 'change',
        },
      );
      const failed = (data.value ?? []).filter((each) => each.success === false);
      if (failed.length > 0) throw new Error(failed.map((each) => `${(each.name ?? '').replace('refs/heads/', '')}: ${each.customMessage ?? 'o Azure recusou'}`).join('; ').slice(0, 300));
    },

    async pullRequestInfo(org, project, repository, id) {
      const { data } = await http.json<{ status?: string; lastMergeSourceCommit?: { commitId?: string }; lastMergeCommit?: { commitId?: string } }>(
        `${pullRequestsAt(org, project, repository)}/${id}?${API}`,
        { auth: await auth() },
      );
      const status = data.status === 'completed' ? 'completed' : data.status === 'abandoned' ? 'abandoned' : 'active';
      const sourceCommit = data.lastMergeSourceCommit?.commitId;
      const mergeCommit = status === 'completed' ? data.lastMergeCommit?.commitId : undefined;
      return { status, ...(sourceCommit ? { sourceCommit } : {}), ...(mergeCommit ? { mergeCommit } : {}) };
    },

    async pullRequestStatus(org, project, repository, id) {
      const { data } = await http.json<{ status?: string }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/pullrequests/${id}?${API}`,
        { auth: await auth() },
      );
      return data.status === 'completed' ? 'completed' : data.status === 'abandoned' ? 'abandoned' : 'active';
    },

    async pipelines(org, project, signal) {
      const at = `${base(org)}/${encodeURIComponent(project)}/_apis/pipelines`;
      const authorization = await auth(signal);
      const list = await http.all<{ id: number; name: string }>(`${at}?${API}&$top=500`, { auth: authorization, signal });
      // O nome de cada repositório do projeto: a pipeline só diz o id do dela.
      const repositories = await http
        .all<{ id: string; name: string }>(`${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories?${API}`, { auth: authorization, signal })
        .catch(() => [] as Array<{ id: string; name: string }>);
      const found: AzurePipeline[] = [];
      for (const each of list) {
        const { data } = await http
          .json<{ configuration?: { type?: string; repository?: { id?: string; type?: string } } }>(`${at}/${each.id}?${API}`, { auth: authorization, signal })
          .catch(() => ({ data: {} as { configuration?: { type?: string; repository?: { id?: string; type?: string } } } }));
        const repository = data.configuration?.type === 'yaml' ? data.configuration.repository?.id : undefined;
        const named = repositories.find((candidate) => candidate.id === repository)?.name;
        found.push({ id: each.id, name: each.name, project, ...(repository ? { repositoryId: repository } : {}), ...(named ? { repository: named } : {}) });
      }
      return found;
    },

    async pipelineStages(org, project, pipelineId, branch) {
      const { data } = await http.json<{ finalYaml?: string }>(`${base(org)}/${encodeURIComponent(project)}/_apis/pipelines/${pipelineId}/preview?${API}`, {
        auth: await auth(),
        method: 'POST',
        body: { previewRun: true, resources: { repositories: { self: { refName: `refs/heads/${branch}` } } } },
      });
      return stagesInYaml(data.finalYaml ?? '');
    },

    async runPipeline(org, project, pipelineId, input) {
      const { data } = await http.json<{ id?: number; _links?: { web?: { href?: string } } }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/pipelines/${pipelineId}/runs?${API}`,
        {
          auth: await auth(),
          method: 'POST',
          // Com `commit`, roda exatamente nele (o que a Subida levou), e não na ponta da branch.
          body: {
            resources: { repositories: { self: { refName: `refs/heads/${input.branch}`, ...(input.commit ? { version: input.commit } : {}) } } },
            stagesToSkip: input.stagesToSkip,
          },
          repeat: 'change',
        },
      );
      const id = data.id ?? 0;
      return { id, url: data._links?.web?.href ?? `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${id}` };
    },

    async runPipelineWith(org, project, pipelineId, input) {
      const { data } = await http.json<{ id?: number; _links?: { web?: { href?: string } } }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/pipelines/${pipelineId}/runs?${API}`,
        {
          auth: await auth(),
          method: 'POST',
          body: { resources: { repositories: { self: { refName: `refs/heads/${input.branch}` } } }, templateParameters: input.parameters },
          repeat: 'change',
        },
      );
      const id = data.id ?? 0;
      return { id, url: data._links?.web?.href ?? `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${id}` };
    },

    async pipelineRun(org, project, runId) {
      const at = `${base(org)}/${encodeURIComponent(project)}/_apis/build/builds/${runId}`;
      const authorization = await auth();
      const [{ data: build }, { data: timeline }] = await Promise.all([
        http.json<{ status?: string; result?: string; _links?: { web?: { href?: string } } }>(`${at}?${API}`, { auth: authorization }),
        http
          .json<{ records?: AzureTimelineRecord[] }>(`${at}/timeline?${API}`, { auth: authorization })
          .catch(() => ({ data: { records: [] } })),
      ]);
      return runStateOf(build, timeline.records ?? [], `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${runId}`);
    },

    async latestPipelineRuns(org, project, pipelineIds, perPipeline, signal) {
      type Build = {
        id?: number;
        buildNumber?: string;
        status?: string;
        result?: string;
        sourceBranch?: string;
        queueTime?: string;
        startTime?: string;
        finishTime?: string;
        definition?: { id?: number };
        requestedFor?: { displayName?: string };
        _links?: { web?: { href?: string } };
      };
      const authorization = await auth(signal);
      const found: AzureBuildSummary[] = [];
      // A lista de pipelines vai no endereço: em pedaços, para o endereço não ficar longo demais.
      for (let start = 0; start < pipelineIds.length; start += 40) {
        const ids = pipelineIds.slice(start, start + 40);
        const { data } = await http.json<{ value?: Build[] }>(
          `${base(org)}/${encodeURIComponent(project)}/_apis/build/builds?definitions=${ids.join(',')}&maxBuildsPerDefinition=${perPipeline}&queryOrder=queueTimeDescending&${API}`,
          { auth: authorization, signal },
        );
        for (const build of data.value ?? []) {
          if (build.id === undefined || build.definition?.id === undefined) continue;
          const status: AzureBuildSummary['status'] =
            build.status !== 'completed'
              ? 'running'
              : build.result === 'succeeded' || build.result === 'partiallySucceeded'
                ? 'succeeded'
                : build.result === 'canceled'
                  ? 'canceled'
                  : 'failed';
          found.push({
            id: build.id,
            pipelineId: build.definition.id,
            ...(build.buildNumber ? { number: build.buildNumber } : {}),
            status,
            branch: (build.sourceBranch ?? '').replace(/^refs\/heads\//, ''),
            startedAt: build.startTime ?? build.queueTime ?? '',
            ...(build.finishTime && status !== 'running' ? { finishedAt: build.finishTime } : {}),
            ...(build.requestedFor?.displayName ? { by: build.requestedFor.displayName } : {}),
            url: build._links?.web?.href ?? `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${build.id}`,
          });
        }
      }
      return found.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    },

    async reviewRequests(org, projects, signal) {
      const me = (await connectionData(org, signal)).authenticatedUser?.id;
      if (!me) throw new ConnectError('unexpected', 'no authenticated user');
      const authorization = await auth(signal);
      type Entry = {
        pullRequestId?: number;
        title?: string;
        description?: string;
        creationDate?: string;
        sourceRefName?: string;
        targetRefName?: string;
        isDraft?: boolean;
        createdBy?: { id?: string; displayName?: string };
        repository?: { id?: string; name?: string };
        lastMergeSourceCommit?: { commitId?: string };
        reviewers?: Array<{ id?: string; vote?: number; isRequired?: boolean }>;
      };
      const found: Array<Omit<ReviewRequest, 'id' | 'ai'>> = [];
      for (const project of [...new Set(projects)]) {
        const entries: Entry[] = await http.all<Entry>(
          `${base(org)}/${encodeURIComponent(project)}/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${encodeURIComponent(me)}&${API}`,
          { auth: authorization, signal },
        );
        for (const entry of entries) {
          // Um rascunho ainda não pede revisão; um pull request da própria pessoa também não.
          if (!entry.pullRequestId || !entry.repository?.name || entry.isDraft || entry.createdBy?.id === me) continue;
          const mine = entry.reviewers?.find((reviewer) => reviewer.id === me);
          found.push({
            pullRequestId: entry.pullRequestId,
            repository: entry.repository.name,
            project,
            title: entry.title ?? '',
            ...(entry.description ? { description: entry.description.slice(0, 2000) } : {}),
            author: entry.createdBy?.displayName ?? '',
            createdAt: entry.creationDate ?? '',
            url: `${base(org)}/${encodeURIComponent(project)}/_git/${encodeURIComponent(entry.repository.name)}/pullrequest/${entry.pullRequestId}`,
            source: (entry.sourceRefName ?? '').replace(/^refs\/heads\//, ''),
            target: (entry.targetRefName ?? '').replace(/^refs\/heads\//, ''),
            vote: voteOf(mine?.vote ?? 0),
            ...(entry.repository.id ? { repositoryId: entry.repository.id } : {}),
            ...(mine?.isRequired ? { required: true } : {}),
            ...(entry.lastMergeSourceCommit?.commitId ? { commit: entry.lastMergeSourceCommit.commitId } : {}),
          });
        }
      }
      return found;
    },

    async voteOnPullRequest(org, { project, repository, pullRequestId, vote, required }) {
      const me = (await connectionData(org)).authenticatedUser?.id;
      if (!me) throw new ConnectError('unexpected', 'no authenticated user');
      const where = `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}/pullrequests/${pullRequestId}/reviewers/${encodeURIComponent(me)}?${API}`;
      try {
        // Ser revisor obrigatório continua: um PUT sem isRequired tiraria isso.
        await http.json(where, { auth: await auth(), method: 'PUT', body: { vote, ...(required ? { isRequired: true } : {}) }, repeat: 'change' });
      } catch (error) {
        if (error instanceof ConnectError) {
          const status = error.detail?.slice(0, 3);
          // 404: o pull request sumiu (ou a pessoa não o vê mais). 400/409: as regras do Azure disseram não.
          if (status === '404') throw new VoteRefusedError(said(error), true);
          if (status === '400' || status === '409' || status === '403') throw new VoteRefusedError(said(error));
        }
        throw error;
      }
    },

    async runFailureLog(org, project, runId) {
      const at = `${base(org)}/${encodeURIComponent(project)}/_apis/build/builds/${runId}`;
      const authorization = await auth();
      type TimelineRecord = {
        id?: string;
        parentId?: string;
        type?: string;
        name?: string;
        result?: string;
        log?: { id?: number };
        issues?: Array<{ type?: string; message?: string }>;
      };
      const { data: timeline } = await http.json<{ records?: TimelineRecord[] }>(`${at}/timeline?${API}`, { auth: authorization });
      const records = timeline.records ?? [];
      // O primeiro passo que falhou e tem log; os passos que vêm depois dele costumam falhar por causa dele.
      const failed = records.find((record) => record.type === 'Task' && record.result === 'failed' && record.log?.id !== undefined);
      if (!failed?.log?.id) return null;
      let stage: string | undefined;
      for (let parent = records.find((record) => record.id === failed.parentId); parent; parent = records.find((record) => record.id === parent?.parentId)) {
        if (parent.type === 'Stage') {
          stage = parent.name;
          break;
        }
      }
      // Só o fim do log: o Azure diz quantas linhas ele tem, e o pedido começa perto do fim.
      const { data: logs } = await http.json<{ value?: Array<{ id?: number; lineCount?: number }> }>(`${at}/logs?${API}`, { auth: authorization }).catch(() => ({ data: { value: [] } }));
      const count = logs.value?.find((log) => log.id === failed.log?.id)?.lineCount ?? 0;
      const start = Math.max(1, count - LOG_TAIL_LINES * 2);
      const { data: log } = await http.json<{ value?: string[] }>(`${at}/logs/${failed.log.id}?startLine=${start}&${API}`, { auth: authorization });
      const errors = (failed.issues ?? []).filter((issue) => issue.type === 'error' && issue.message).map((issue) => `##[error]${issue.message}`);
      const lines = logTail([...(log.value ?? []), ...errors].join('\n'));
      // Antes de esconder, a procura de segredos nas linhas cruas: o que achar vira aviso (o valor nunca sai daqui inteiro).
      const leaks = findSecretsInLog(log.value ?? [], start);
      return { ...(stage ? { stage } : {}), step: failed.name ?? '', lines, ...(leaks.length > 0 ? { leaks } : {}) };
    },

    async saveComment(org, project, id, commentText, commentId) {
      const at = base(org);
      const where = `${at}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments${commentId === undefined ? '' : `/${commentId}`}?${COMMENTS_API}`;
      try {
        const { data } = await http.json<{ id?: number }>(where, {
          auth: await auth(),
          method: commentId === undefined ? 'POST' : 'PATCH',
          body: { text: commentText },
          repeat: 'change',
        });
        return typeof data.id === 'number' ? data.id : (commentId ?? 0);
      } catch (error) {
        if (error instanceof ConnectError && error.kind === 'unexpected' && error.detail?.startsWith('400')) throw new CardRefusedError(said(error));
        throw error;
      }
    },

    async wikis(org, project) {
      const { data } = await http.json<{ value?: Array<{ id?: string; name?: string; type?: string }> }>(`${base(org)}/${encodeURIComponent(project)}/_apis/wiki/wikis?${API}`, { auth: await auth() });
      return (data.value ?? []).flatMap((wiki) =>
        typeof wiki.id === 'string' && typeof wiki.name === 'string' ? [{ id: wiki.id, name: wiki.name, type: wiki.type === 'codeWiki' ? ('codeWiki' as const) : ('projectWiki' as const) }] : [],
      );
    },

    async wikiPage(org, project, wikiId, path) {
      const where = `${base(org)}/${encodeURIComponent(project)}/_apis/wiki/wikis/${encodeURIComponent(wikiId)}/pages?path=${encodeURIComponent(path)}&includeContent=true&${API}`;
      try {
        const { data, headers } = await http.json<{ content?: string; remoteUrl?: string }>(where, { auth: await auth() });
        const version = headers.get('etag') ?? undefined;
        return { content: typeof data.content === 'string' ? data.content : '', ...(version ? { version } : {}), ...(data.remoteUrl ? { url: data.remoteUrl } : {}) };
      } catch (error) {
        // A página que ainda não existe volta como 404: é uma página nova, não um problema.
        if (error instanceof ConnectError && error.detail?.startsWith('404')) return null;
        throw error;
      }
    },

    async saveWikiPage(org, project, wikiId, path, content, version) {
      const where = `${base(org)}/${encodeURIComponent(project)}/_apis/wiki/wikis/${encodeURIComponent(wikiId)}/pages?path=${encodeURIComponent(path)}&${API}`;
      try {
        const { data, headers } = await http.json<{ remoteUrl?: string }>(where, {
          auth: await auth(),
          method: 'PUT',
          body: { content },
          ...(version ? { headers: { 'If-Match': version } } : {}),
          repeat: 'change',
        });
        const next = headers.get('etag') ?? undefined;
        return { ...(next ? { version: next } : {}), ...(data?.remoteUrl ? { url: data.remoteUrl } : {}) };
      } catch (error) {
        // Outra pessoa gravou a página depois que ela foi lida (ou alguém a criou enquanto isso).
        if (error instanceof ConnectError && /^(409|412)\b/.test(error.detail ?? '')) throw new CardChangedError();
        if (error instanceof ConnectError && error.kind === 'unexpected' && error.detail?.startsWith('400')) throw new CardRefusedError(said(error));
        throw error;
      }
    },

    async deleteComment(org, project, id, commentId) {
      await http.json(`${base(org)}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments/${commentId}?${COMMENTS_API}`, {
        auth: await auth(),
        method: 'DELETE',
        repeat: 'change',
      });
    },

    async attachFile(org, project, id, file) {
      const at = base(org);
      const authorization = await auth();
      // Primeiro o arquivo vai para o Azure; depois ele é ligado ao card, como um anexo.
      const { data: sent } = await http.json<{ url?: string }>(
        `${at}/${encodeURIComponent(project)}/_apis/wit/attachments?fileName=${encodeURIComponent(file.name)}&${API}`,
        { auth: authorization, method: 'POST', body: file.data, contentType: 'application/octet-stream', repeat: 'change' },
      );
      if (!sent.url) throw new ConnectError('unexpected', 'attachment without url');
      try {
        await http.json(`${at}/_apis/wit/workitems/${id}?${API}`, {
          auth: authorization,
          method: 'PATCH',
          body: [{ op: 'add', path: '/relations/-', value: { rel: 'AttachedFile', url: sent.url, attributes: { comment: file.comment } } }],
          contentType: 'application/json-patch+json',
          repeat: 'change',
        });
      } catch (error) {
        if (error instanceof ConnectError && error.kind === 'unexpected' && error.detail?.startsWith('400')) throw new CardRefusedError(said(error));
        throw error;
      }
      return { url: sent.url };
    },

    async securityAlerts(org, project, repository) {
      const at = advsecBase(org);
      if (!at) return null;
      const where = `${at}/${encodeURIComponent(project)}/_apis/alert/repositories/${encodeURIComponent(repository)}/alerts`;
      const query = `top=${SECURITY_ALERTS_TOP}&orderBy=severity&criteria.states=active&criteria.onlyDefaultBranch=true&api-version=7.2-preview.1`;
      try {
        const { data, headers } = await http.json<{ value?: unknown[]; count?: number } | unknown[]>(`${where}?${query}`, { auth: await auth() });
        const list = Array.isArray(data) ? data : (data.value ?? []);
        // A página do alerta no Azure, para "Abrir no Azure".
        const page = `${base(org)}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repository)}/alerts`;
        const alerts = list.flatMap((raw) => readAzureAlert(raw, repository, page) ?? []);
        const more = headers.get('x-ms-continuationtoken') ? 1 : 0;
        return { alerts, total: list.length + more };
      } catch (error) {
        // Sem a segurança avançada (ou sem permissão de ver alertas): o bloco some, sem erro na tela.
        if (error instanceof ConnectError && error.kind === 'no-access') return null;
        throw error;
      }
    },

    async signOut() {
      // Só o app esquece. A pessoa continua com o login no Azure CLI, para uso próprio; o login da Microsoft do app é apagado.
      cached = null;
      if (modeNow() === 'microsoft') await entra?.signOut();
    },

    async teamBranches(org, project, repository, { base: from, since, known, signal }) {
      const authorization = await auth(signal);
      const repoAt = `${base(org)}/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repository)}`;
      type Stat = { name?: string; aheadCount?: number; commit?: { commitId?: string; comment?: string; author?: { name?: string; email?: string; date?: string } } };
      // Cada branch com o último commit e quantos commits ela tem que produção não tem: um pedido só.
      const stats = await http.all<Stat>(`${repoAt}/stats/branches?baseVersionDescriptor.version=${encodeURIComponent(from)}&baseVersionDescriptor.versionType=branch&${API}`, {
        auth: authorization,
        signal,
      });
      const me = await whoAmI(org, signal);
      const sinceAt = new Date(since).getTime();
      const recent = stats
        .filter((stat) => stat.name && stat.name !== from && (stat.aheadCount ?? 0) > 0 && new Date(stat.commit?.author?.date ?? 0).getTime() >= sinceAt)
        .sort((a, b) => (b.commit?.author?.date ?? '').localeCompare(a.commit?.author?.date ?? ''))
        .slice(0, TEAM_BRANCHES_PER_REPOSITORY);
      const found: FoundBranch[] = [];
      for (const stat of recent) {
        const name = stat.name!;
        const commit = stat.commit?.commitId ?? '';
        const author = stat.commit?.author ?? {};
        let files: string[];
        let filesCut = false;
        const before = known[name];
        if (before && before.commit === commit) {
          files = before.files;
          filesCut = Boolean(before.filesCut);
        } else {
          // O que a branch muda desde onde saiu de produção: só os caminhos, sem o conteúdo.
          type Diff = { changes?: Array<{ item?: { path?: string; isFolder?: boolean } }> };
          const { data } = await http
            .json<Diff>(
              `${repoAt}/diffs/commits?baseVersion=${encodeURIComponent(from)}&baseVersionType=branch&targetVersion=${encodeURIComponent(name)}&targetVersionType=branch&diffCommonCommit=true&$top=${TEAM_FILES_PER_BRANCH + 1}&${API}`,
              { auth: authorization, signal },
            )
            .catch(() => ({ data: {} as Diff }));
          const paths = (data.changes ?? []).flatMap((change) => (change.item?.path && !change.item.isFolder ? [change.item.path.replace(/^\/+/, '')] : []));
          files = paths.slice(0, TEAM_FILES_PER_BRANCH);
          filesCut = paths.length > TEAM_FILES_PER_BRANCH;
        }
        const email = author.email?.toLowerCase();
        const mine = Boolean((me.email && email === me.email) || (me.name && author.name?.toLowerCase() === me.name));
        found.push({
          branch: name,
          author: author.name || author.email || '',
          ...(author.email ? { authorEmail: author.email } : {}),
          ...(mine ? { mine: true } : {}),
          lastCommitAt: author.date ?? '',
          lastCommit: (stat.commit?.comment ?? '').split(/\r?\n/)[0]!.slice(0, 200),
          commit,
          ahead: stat.aheadCount ?? 0,
          files,
          ...(filesCut ? { filesCut: true } : {}),
        });
      }
      return found;
    },

    async teamWorkCards(org, projects, { since, ids: wanted, signal }) {
      const at = base(org);
      const authorization = await auth(signal);
      const days = Math.max(1, Math.ceil((Date.now() - new Date(since).getTime()) / 86_400_000));
      const ids: number[] = [];
      for (const project of projects) {
        const found = await idsOf(at, project, teamWorkQuery(days), authorization, signal).catch((error: unknown) => {
          if (signal?.aborted) throw error;
          return [] as number[];
        });
        for (const id of found) if (!ids.includes(id)) ids.push(id);
      }
      // Os que as branches citam vêm junto, até o limite.
      for (const id of wanted) if (!ids.includes(id)) ids.push(id);
      const chosen = ids.slice(0, TEAM_WORK_CARDS_MAX);
      const cards: Array<AzureCard & { assignedToEmail?: string }> = [];
      for (let start = 0; start < chosen.length; start += CARDS_PER_READ) {
        const batch = chosen.slice(start, start + CARDS_PER_READ);
        const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
          `${at}/_apis/wit/workitems?ids=${batch.join(',')}&fields=${CARD_FIELDS.join(',')}&errorPolicy=omit&${API}`,
          { auth: authorization, signal },
        );
        for (const entry of data.value ?? []) {
          if (!entry?.fields) continue;
          const card = await cardOf(at, entry, authorization, signal);
          const mail = personMail(entry.fields['System.AssignedTo']);
          cards.push({ ...card, ...(mail ? { assignedToEmail: mail } : {}) });
        }
      }
      // Novo e fechado saem pela categoria (cada processo tem os seus nomes); um card citado por uma branch fica, se não foi fechado.
      const kept = cards.filter((card) => card.category === 'in-progress' || card.category === 'resolved' || (wanted.includes(card.id) && card.category === 'proposed'));
      const paths = pathsOf(kept, await ancestorsOf(at, kept, authorization, signal));
      return kept.map(
        (card): TeamCard => ({
          id: card.id,
          project: card.project,
          type: card.type,
          title: card.title,
          state: card.state,
          category: card.category,
          url: card.url,
          changedAt: card.changedAt,
          ...(card.assignedTo ? { assignedTo: card.assignedTo } : {}),
          ...(card.assignedToEmail ? { assignedToEmail: card.assignedToEmail } : {}),
          ...(card.area ? { area: card.area } : {}),
          path: paths.get(card.id) ?? [],
        }),
      );
    },

    async teamPullRequests(org, project, since, signal) {
      type Entry = {
        pullRequestId?: number;
        status?: string;
        title?: string;
        sourceRefName?: string;
        targetRefName?: string;
        closedDate?: string;
        createdBy?: { displayName?: string };
        repository?: { name?: string };
      };
      const { data } = await http.json<{ value?: Entry[] }>(`${base(org)}/${encodeURIComponent(project)}/_apis/git/pullrequests?searchCriteria.status=all&$top=300&${API}`, {
        auth: await auth(signal),
        signal,
      });
      const sinceAt = new Date(since).getTime();
      const branch = (ref: string | undefined): string => (ref ?? '').replace(/^refs\/heads\//, '');
      return (data.value ?? []).flatMap((entry): TeamPullRequest[] => {
        if (!entry.pullRequestId || !entry.repository?.name) return [];
        const active = entry.status === 'active';
        const merged = entry.status === 'completed' && new Date(entry.closedDate ?? 0).getTime() >= sinceAt;
        if (!active && !merged) return [];
        return [
          {
            id: entry.pullRequestId,
            repository: entry.repository.name,
            source: branch(entry.sourceRefName),
            target: branch(entry.targetRefName),
            status: active ? 'active' : 'completed',
            title: entry.title ?? '',
            url: `${base(org)}/${encodeURIComponent(project)}/_git/${encodeURIComponent(entry.repository.name)}/pullrequest/${entry.pullRequestId}`,
            ...(entry.createdBy?.displayName ? { author: entry.createdBy.displayName } : {}),
            ...(entry.closedDate && merged ? { closedAt: entry.closedDate } : {}),
          },
        ];
      });
    },

    async teamBuilds(org, project, since, signal) {
      type Build = {
        id?: number;
        status?: string;
        result?: string;
        sourceBranch?: string;
        queueTime?: string;
        startTime?: string;
        definition?: { name?: string };
        repository?: { name?: string };
        _links?: { web?: { href?: string } };
      };
      const { data } = await http.json<{ value?: Build[] }>(
        `${base(org)}/${encodeURIComponent(project)}/_apis/build/builds?minTime=${encodeURIComponent(since)}&queryOrder=queueTimeDescending&$top=300&${API}`,
        { auth: await auth(signal), signal },
      );
      return (data.value ?? []).flatMap((build): TeamBuild[] => {
        if (!build.sourceBranch?.startsWith('refs/heads/') || !build.repository?.name) return [];
        const status: TeamBuild['status'] =
          build.status !== 'completed' ? 'running' : build.result === 'succeeded' || build.result === 'partiallySucceeded' ? 'succeeded' : build.result === 'canceled' ? 'canceled' : 'failed';
        return [
          {
            repository: build.repository.name,
            branch: build.sourceBranch.slice('refs/heads/'.length),
            name: build.definition?.name ?? '',
            status,
            at: build.startTime ?? build.queueTime ?? '',
            url: build._links?.web?.href ?? `${base(org)}/${encodeURIComponent(project)}/_build/results?buildId=${build.id ?? 0}`,
          },
        ];
      });
    },

    async homologNotices(org, project, signal) {
      const at = base(org);
      const authorization = await auth(signal);
      const tag = NOTICE_TAG.replace(/'/g, "''");
      const ids = await idsOf(
        at,
        project,
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Tags] CONTAINS '${tag}' AND [System.ChangedDate] >= @Today - 30 ORDER BY [System.ChangedDate] DESC`,
        authorization,
        signal,
      );
      if (ids.length === 0) return [];
      const fields = ['System.Id', 'System.TeamProject', 'System.WorkItemType', 'System.Title', 'System.Description', 'System.State', 'System.CreatedBy', 'System.CreatedDate'];
      const { data } = await http.json<{ value?: Array<WorkItemEntry | null> }>(
        `${at}/_apis/wit/workitems?ids=${ids.slice(0, CARDS_PER_READ).join(',')}&fields=${fields.join(',')}&errorPolicy=omit&${API}`,
        { auth: authorization, signal },
      );
      const notices: HomologNotice[] = [];
      for (const entry of data.value ?? []) {
        if (!entry?.fields) continue;
        const read = readNoticeText(text(entry.fields['System.Description']));
        // Um card com a etiqueta e sem a linha da janela não é um aviso que o app entenda.
        if (!read) continue;
        const type = text(entry.fields['System.WorkItemType']);
        const category = await categoryOf(at, project, type, text(entry.fields['System.State']), authorization, signal);
        const creator = entry.fields['System.CreatedBy'] as { displayName?: string } | string | undefined;
        notices.push({
          id: String(entry.id),
          cardId: entry.id,
          project,
          ...read,
          by: typeof creator === 'string' ? creator.replace(/\s*<.*>$/, '') : (creator?.displayName ?? ''),
          createdAt: text(entry.fields['System.CreatedDate']),
          url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${entry.id}`,
          ...(category === 'completed' || category === 'removed' || category === 'resolved' ? { ended: true } : {}),
          ...(type ? { type } : {}),
        });
      }
      return notices;
    },

    async createHomologNotice(org, project, input) {
      const types = (await service.cardTypes?.(org, project).catch(() => [])) ?? [];
      const type = noticeCardType(types.map((each) => each.name)) ?? 'Issue';
      const who = await connectionData(org).then((data) => data.authenticatedUser?.providerDisplayName || accountOf(data), () => '');
      const fields = [
        { op: 'add' as const, path: '/fields/System.Title', value: noticeTitle(input) },
        { op: 'add' as const, path: '/fields/System.Description', value: noticeDescription({ ...input, by: who || 'alguém do time' }) },
        { op: 'add' as const, path: '/fields/System.Tags', value: NOTICE_TAG },
      ];
      const created = await service.createCard(org, project, type, fields);
      return { id: String(created.id), cardId: created.id, project, start: input.start, end: input.end, reason: input.reason, by: who, createdAt: new Date().toISOString(), url: created.url, type };
    },

    async endHomologNotice(org, project, cardId, comment) {
      const at = base(org);
      const authorization = await auth();
      const { data } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${cardId}?fields=System.WorkItemType,System.State&${API}`, { auth: authorization });
      const type = text(data.fields?.['System.WorkItemType']);
      const states = await statesIn(at, project, type, authorization);
      const closed = states.find((state) => state.category === 'completed') ?? states.find((state) => state.category === 'removed') ?? states.find((state) => state.category === 'resolved');
      if (!closed) throw new CardRefusedError(`no closed state for "${type}"`);
      if (text(data.fields?.['System.State']) !== closed.name) {
        await service.changeCard(org, cardId, [{ op: 'add', path: '/fields/System.State', value: closed.name }], data.rev);
      }
      await service.saveComment(org, project, cardId, comment).catch(() => undefined);
    },
  };
  return service;
}

/** Os cards ligados a um pull request: um só, ou os de todas as tarefas de uma Subida. */
function workItemRefsOf(input: { workItemId?: number; workItemIds?: number[] }): { workItemRefs?: Array<{ id: string }> } {
  const ids = [...new Set([...(input.workItemId ? [input.workItemId] : []), ...(input.workItemIds ?? [])])];
  return ids.length > 0 ? { workItemRefs: ids.map((id) => ({ id: String(id) })) } : {};
}
