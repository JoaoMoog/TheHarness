import type { AzureProject } from '@shared/domain';
import { ConnectError, isAbort } from '@shared/engine/services';
import type { AzureDiscovery, AzureRepository, AzureService, AzureSignIn, StepReporter } from '@shared/engine/services';
import { NeedsLoginError } from './az';
import type { AzCli } from './az';
import type { Http } from './http';

/**
 * Azure DevOps, read only: who is signed in, and the projects, boards and
 * repositories the person can see. Nothing here changes anything in Azure.
 *
 * Two ways in, chosen by what is kept in Ajustes › Administração: a personal
 * token (PAT), when one is kept; otherwise the Azure CLI, which signs in with
 * the client's own Microsoft rules and hands out a token for an hour.
 */

const API = 'api-version=7.1';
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

/** The organization's address without a slash at the end. */
const base = (org: string): string => org.replace(/\/+$/, '');

/** Who is signed in, as Azure DevOps shows them: their e-mail when it says, else their name. */
function accountOf(data: ConnectionData): string {
  const user = data.authenticatedUser;
  return user?.properties?.Account?.$value || user?.providerDisplayName || '';
}

export function createAzureService({ http, az, pat }: AzureServiceOptions): AzureService {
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

    async signOut() {
      // Only the app forgets. The person stays signed in to the Azure CLI, for their own use.
      cached = null;
    },
  };
}
