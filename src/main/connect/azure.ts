import type { AzureProject, CardCategory } from '@shared/domain';
import { CardChangedError, CardRefusedError, ConnectError, isAbort } from '@shared/engine/services';
import type { AzureCard, AzureDiscovery, AzureRepository, AzureService, AzureSignIn, CardNow, CardState, CardTarget, StepReporter } from '@shared/engine/services';
import { NeedsLoginError } from './az';
import type { AzCli } from './az';
import type { Http } from './http';

/**
 * Azure DevOps: who is signed in, the projects, boards and repositories the
 * person can see, and their cards. The only writes are on the person's own
 * cards: creating one with "Criar card", and its state, hours and an "onde
 * parei" comment, each sent once and only if the card is still as it was read.
 *
 * Two ways in, chosen by what is kept in Ajustes › Administração: a personal
 * token (PAT), when one is kept; otherwise the Azure CLI, which signs in with
 * the client's own Microsoft rules and hands out a token for an hour.
 */

const API = 'api-version=7.1';
/** Comments on cards are still a preview in Azure DevOps' interface. */
const COMMENTS_API = 'api-version=7.1-preview.4';
const DONE_FIELD = 'Microsoft.VSTS.Scheduling.CompletedWork';
const LEFT_FIELD = 'Microsoft.VSTS.Scheduling.RemainingWork';
/** The zero directory is what an organization of personal Microsoft accounts answers: the Azure CLI cannot sign in there. */
const NO_TENANT = '00000000-0000-0000-0000-000000000000';
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** A token is asked for again this long before it runs out. */
const RENEW_BEFORE_MS = 5 * 60_000;

export interface AzureServiceOptions {
  http: Http;
  /** The Azure CLI on this computer, or null when there is none. Looked for each time: it may be installed while the app runs. */
  az: () => AzCli | null;
  /** The personal token kept in Ajustes › Administração, when there is one. */
  pat: () => string | undefined;
}

interface ConnectionData {
  authenticatedUser?: {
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

interface WorkItemEntry {
  id: number;
  rev: number;
  fields?: Record<string, unknown>;
}

/** The fields of a card the app shows; Azure is asked for these only. */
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
  'System.ChangedDate',
];

/** The person's cards in a project, changed in the last 90 days: the newest first. */
const MY_CARDS =
  'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me AND [System.ChangedDate] >= @Today - 90 ORDER BY [System.ChangedDate] DESC';

/** Azure reads at most this many cards in one request. */
const CARDS_PER_READ = 200;
/** Azure's names for where a state is in a card's life. */
const CATEGORIES: Readonly<Record<string, CardCategory>> = {
  Proposed: 'proposed',
  InProgress: 'in-progress',
  Resolved: 'resolved',
  Completed: 'completed',
  Removed: 'removed',
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The organization's address without a slash at the end. */
const base = (org: string): string => org.replace(/\/+$/, '');

/** Who is signed in, as Azure DevOps shows them: their e-mail when it says, else their name. */
function accountOf(data: ConnectionData): string {
  const user = data.authenticatedUser;
  return user?.properties?.Account?.$value || user?.providerDisplayName || '';
}

export function createAzureService({ http, az, pat }: AzureServiceOptions): AzureService {
  /** The states of each card type, per project, in Azure's order: read once, they rarely change. */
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
          // Asked again next time.
          states.delete(key);
          return [] as CardState[];
        });
      states.set(key, known);
    }
    return known;
  }

  /** Where a state is in the card's life. One the app cannot read counts as open: it is never taken for done. */
  async function categoryOf(at: string, project: string, type: string, state: string, authorization: string, signal?: AbortSignal): Promise<CardCategory> {
    return (await statesIn(at, project, type, authorization, signal)).find((known) => known.name === state)?.category ?? 'in-progress';
  }

  /** Whether each card type has hours, per project: read once. */
  const hours = new Map<string, Promise<boolean>>();

  /** The card's revision, state and hours right now. */
  async function cardNowAt(at: string, id: number, authorization: string): Promise<CardNow> {
    const { data } = await http.json<WorkItemEntry>(
      `${at}/_apis/wit/workitems/${id}?fields=System.TeamProject,System.WorkItemType,System.State,${DONE_FIELD},${LEFT_FIELD}&${API}`,
      { auth: authorization },
    );
    const fields = data.fields ?? {};
    const state = text(fields['System.State']);
    const hoursIn = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
    return {
      rev: data.rev,
      state,
      category: await categoryOf(at, text(fields['System.TeamProject']), text(fields['System.WorkItemType']), state, authorization),
      done: hoursIn(fields[DONE_FIELD]),
      left: hoursIn(fields[LEFT_FIELD]),
    };
  }

  /** What a refusal says, without the status in front. */
  const said = (error: ConnectError): string => (error.detail ?? '').replace(/^\d{3}\s*/, '').trim();

  /** A card as the app keeps it, from what Azure answered. */
  async function cardOf(at: string, entry: WorkItemEntry, authorization: string, signal?: AbortSignal): Promise<AzureCard> {
    const fields = entry.fields ?? {};
    const project = text(fields['System.TeamProject']);
    const type = text(fields['System.WorkItemType']);
    const state = text(fields['System.State']);
    const priority = Number(fields['Microsoft.VSTS.Common.Priority']);
    const due = text(fields['Microsoft.VSTS.Scheduling.TargetDate']).slice(0, 10);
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
      url: `${at}/${encodeURIComponent(project)}/_workitems/edit/${entry.id}`,
      changedAt: text(fields['System.ChangedDate']),
    };
  }

  /** Where each team's new cards go: read once. */
  const targets = new Map<string, Promise<CardTarget>>();

  /** The person's own cards in a project matching a query: only their numbers. */
  async function idsOf(at: string, project: string, query: string, authorization: string, signal?: AbortSignal): Promise<number[]> {
    // A query is a read, even sent by POST: it may be asked again when Azure is busy.
    const { data } = await http.json<{ workItems?: Array<{ id?: number }> }>(`${at}/${encodeURIComponent(project)}/_apis/wit/wiql?$top=500&${API}`, {
      auth: authorization,
      signal,
      method: 'POST',
      body: { query },
      repeat: 'read',
    });
    return (data.workItems ?? []).flatMap((item) => (typeof item.id === 'number' ? [item.id] : []));
  }

  /** The CLI's token while it lasts, and the directory it is for. */
  let cached: { token: string; expiresAt: number; tenant?: string } | null = null;
  let tenantInUse: string | undefined;

  /** The directory an organization belongs to, asked without signing in. */
  async function tenantOf(org: string, signal: AbortSignal): Promise<string | undefined> {
    const headers = await http.peek(`${base(org)}/_apis/connectionData`, signal);
    if (!headers) return undefined;
    const direct = headers.get('x-vss-resourcetenant')?.split(',').map((value) => value.trim()).find((value) => GUID.test(value));
    const fromChallenge = /authorization_uri=https:\/\/login\.(?:microsoftonline\.com|windows\.net)\/([0-9a-f-]{36})/i.exec(headers.get('www-authenticate') ?? '')?.[1];
    const tenant = (direct ?? fromChallenge)?.toLowerCase();
    return tenant && tenant !== NO_TENANT ? tenant : undefined;
  }

  /** The Authorization header for the next request: the PAT, or a token from the CLI that is still good. */
  async function auth(signal?: AbortSignal): Promise<string> {
    const token = pat();
    if (token) return `Basic ${Buffer.from(`:${token}`).toString('base64')}`;
    if (cached && cached.expiresAt - RENEW_BEFORE_MS > Date.now()) return `Bearer ${cached.token}`;
    const cli = az();
    if (!cli) throw new ConnectError('az-missing');
    try {
      cached = await cli.token(tenantInUse, signal);
    } catch (error) {
      // The CLI's own sign-in ran out: "Conectar" again opens it.
      if (error instanceof NeedsLoginError) throw new ConnectError('az-login-failed', error.detail);
      throw error;
    }
    return `Bearer ${cached.token}`;
  }

  async function connectionData(org: string, signal?: AbortSignal): Promise<ConnectionData> {
    const { data } = await http.json<ConnectionData>(`${base(org)}/_apis/connectionData`, { auth: await auth(signal), signal });
    return data;
  }

  async function signInWithCli(org: string, tenantId: string | undefined, step: StepReporter, signal: AbortSignal): Promise<string | undefined> {
    const cli = az();
    if (!cli) throw new ConnectError('az-missing');
    const tenant = tenantId ?? (await tenantOf(org, signal));
    tenantInUse = tenant;
    try {
      // Signed in already (on the command line, or the last time): nothing to ask the person.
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

  return {
    async signIn({ org, tenantId, step, signal }): Promise<AzureSignIn> {
      cached = null;
      const usesPat = Boolean(pat());
      const tenant = usesPat ? tenantId : await signInWithCli(org, tenantId, step, signal);
      try {
        const data = await connectionData(org, signal);
        return { account: accountOf(data), method: usesPat ? 'pat' : 'az', org: base(org), ...(tenant ? { tenantId: tenant } : {}) };
      } catch (error) {
        if (isAbort(error)) throw error;
        // Signed in to Microsoft, but Azure DevOps said no: this account does not belong to this organization.
        if (!usesPat && error instanceof ConnectError && error.kind === 'token-invalid') throw new ConnectError('no-access', error.detail);
        throw error;
      }
    },

    async discover(org): Promise<AzureDiscovery> {
      const signal = AbortSignal.timeout(120_000);
      const at = base(org);
      const authorization = await auth(signal);
      const [projects, teams, repositories] = await Promise.all([
        http.all<ProjectEntry>(`${at}/_apis/projects?${API}&$top=500`, { auth: authorization, signal }),
        // The teams the person is in: a project's board is a team's backlog.
        http.all<TeamEntry>(`${at}/_apis/teams?$mine=true&$top=1000&api-version=7.1-preview.3`, { auth: authorization, signal }).catch(() => [] as TeamEntry[]),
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
          // A card deleted in the meantime comes back empty.
          if (entry?.fields) cards.push(await cardOf(at, entry, authorization, signal));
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

    cardTarget(org, project, team) {
      const key = [base(org), project, team].join('\n');
      let target = targets.get(key);
      if (!target) {
        target = (async (): Promise<CardTarget> => {
          const at = base(org);
          const authorization = await auth();
          const teamAt = `${at}/${encodeURIComponent(project)}/${encodeURIComponent(team)}`;
          const [area, backlog] = await Promise.all([
            http.json<{ defaultValue?: string }>(`${teamAt}/_apis/work/teamsettings/teamfieldvalues?${API}`, { auth: authorization }),
            http.json<{ requirementBacklog?: { defaultWorkItemType?: { name?: string }; workItemTypes?: Array<{ name?: string }> } }>(
              `${teamAt}/_apis/work/backlogconfiguration?${API}`,
              { auth: authorization },
            ),
          ]);
          const requirements = backlog.data.requirementBacklog;
          return {
            // The type the team's backlog adds: User Story, Product Backlog Item, Requirement...
            type: requirements?.defaultWorkItemType?.name ?? requirements?.workItemTypes?.[0]?.name ?? 'User Story',
            areaPath: area.data.defaultValue || project,
          };
        })();
        // A failure is asked again next time.
        target.catch(() => targets.delete(key));
        targets.set(key, target);
      }
      return target;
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
          body: fields,
          contentType: 'application/json-patch+json',
          // Only asking whether it would take it can be asked again; a creation never is.
          repeat: options.validateOnly ? 'read' : 'change',
        }));
      } catch (error) {
        // Azure's rules said no: what it said goes to the person.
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

    async statesOf(org, project, type) {
      const at = base(org);
      return statesIn(at, project, type, await auth());
    },

    async hasHours(org, project, type) {
      const at = base(org);
      const key = `${at}\n${project}\n${type}`;
      let known = hours.get(key);
      if (!known) {
        known = (async () => {
          const { data } = await http.json<{ value?: Array<{ referenceName?: string }> }>(
            `${at}/${encodeURIComponent(project)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/fields?${API}`,
            { auth: await auth() },
          );
          const names = new Set((data.value ?? []).map((field) => field.referenceName));
          return names.has(DONE_FIELD) && names.has(LEFT_FIELD);
        })();
        // A failure is asked again next time.
        known.catch(() => hours.delete(key));
        hours.set(key, known);
      }
      return known;
    },

    async cardNow(org, id) {
      return cardNowAt(base(org), id, await auth());
    },

    async changeCard(org, id, changes, rev) {
      const at = base(org);
      const authorization = await auth();
      let changed: WorkItemEntry;
      try {
        ({ data: changed } = await http.json<WorkItemEntry>(`${at}/_apis/wit/workitems/${id}?${API}`, {
          auth: authorization,
          method: 'PATCH',
          // Only if nobody changed the card since it was read: nothing is overwritten.
          body: [{ op: 'test', path: '/rev', value: rev }, ...changes],
          contentType: 'application/json-patch+json',
          // A change is never sent twice: one that may have happened is checked first.
          repeat: 'change',
        }));
      } catch (error) {
        if (!(error instanceof ConnectError) || error.kind !== 'unexpected') throw error;
        const status = error.detail?.slice(0, 3);
        if (status === '409' || status === '412') throw new CardChangedError();
        if (status === '400') {
          // A revision that no longer matches also says 400: the card itself tells which it was.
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
        done: typeof fields[DONE_FIELD] === 'number' ? (fields[DONE_FIELD] as number) : null,
        left: typeof fields[LEFT_FIELD] === 'number' ? (fields[LEFT_FIELD] as number) : null,
      };
    },

    async comments(org, project, id) {
      const at = base(org);
      const { data } = await http.json<{ comments?: Array<{ id?: number; text?: string }> }>(
        `${at}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments?$top=20&order=desc&${COMMENTS_API}`,
        { auth: await auth() },
      );
      return (data.comments ?? []).flatMap((comment) => (typeof comment.id === 'number' ? [{ id: comment.id, text: text(comment.text) }] : []));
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

    async signOut() {
      // Only the app forgets. The person stays signed in to the Azure CLI, for their own use.
      cached = null;
    },
  };
}
