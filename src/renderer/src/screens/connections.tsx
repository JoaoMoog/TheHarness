import { Activity, CalendarDays, Cloud, Copy, Download, Folder, MessagesSquare, Plug, RefreshCw, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { ConnectableId, Connection, ConnectionId, ConnectionStatus, RepositoryDef, SystemDef } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { activeAi, isAiProvider } from '@shared/domain/ai/ai-provider';
import { variableValue } from '@shared/domain/connections/variables';
import { DATADOG_SITES, appBase, datadogConfig } from '@shared/domain/delivery/datadog';

/** Em Administração: qual das IAs o app usa quando as duas estão conectadas. */
const AI_CHOICE = 'IA_PROVEDOR';

/** Como entrar no GitHub para o Copilot: github.com, o GitHub da empresa (ghe.com) ou a conta EMU pelo login da Microsoft. */
type GithubLogin = 'github' | 'ghe' | 'entra';
const GITHUB_LOGINS: readonly GithubLogin[] = ['github', 'ghe', 'entra'];
import { Button, Code, Disclosure, Field, Panel, Pill, ScreenHeader, Select, Switch, TextInput, cx } from '@/components/kit';
import { ConnectionWatchPanel } from '@/components/connection-watch';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { HelpTip } from '@/components/help';
import { HomologGroupSettings } from '@/components/homolog-group';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';
import { RepositoryPicker } from '@/components/repository-picker';
import { DatabasesSection } from '@/components/databases';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableHeader, TableRow } from '@/components/ui/table';

const ICON: Record<ConnectionId, LucideIcon> = {
  copilot: Sparkles,
  bedrock: Cloud,
  azure: Plug,
  calendar: CalendarDays,
  folders: Folder,
  teams: MessagesSquare,
  datadog: Activity,
};

const STATUS_TONE: Record<ConnectionStatus, Tone> = {
  connected: 'ok',
  connecting: 'info',
  attention: 'warn',
  disconnected: 'neutral',
  manual: 'neutral',
  unavailable: 'neutral',
};

/** Um repositório dos sistemas da pessoa que não está neste computador. */
function NotCloned(): ReactNode {
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <TriangleAlert aria-hidden className="size-3.5 text-warning" />
      {t.connections.repositories.notCloned}
    </span>
  );
}

/** O topo de todo cartão de conexão: o que ela é, para que serve e como está. */
function CardHeader({ connection }: { connection: Connection }): ReactNode {
  const Icon = ICON[connection.id];
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
          <Icon aria-hidden className="size-5" />
        </span>
        <span className="flex min-w-0 flex-col">
          <h2 className="truncate text-base font-semibold">{t.connections.name[connection.id]}</h2>
          <span className="text-sm text-muted-foreground">{t.connections.role[connection.id]}</span>
        </span>
      </span>
      <Pill tone={STATUS_TONE[connection.status]}>{t.connections.status[connection.status]}</Pill>
    </div>
  );
}

/** O que deu errado, dito com clareza, e o que fazer a respeito. */
function Problem({ connection }: { connection: Connection }): ReactNode {
  const { api, notify, snapshot } = useApp();
  if (!connection.problem) return null;
  const kind = connection.problem.kind;
  const [title, todo] = t.connections.problem[kind];
  // O que só a TI da empresa pode consertar vem com as palavras para mandar a ela.
  const forIt = (t.connections.forIt as Partial<Record<typeof kind, (app: string) => string>>)[kind]?.(
    variableValue(snapshot.variables, 'M365_CLIENT_ID') ?? '',
  );
  return (
    <div role="alert" className="flex flex-col gap-1.5 rounded-md bg-warning-soft px-4 py-3 text-sm">
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground">{todo}</p>
      {forIt ? (
        <div className="mt-1 flex flex-col gap-2 rounded-md border border-border bg-card px-3 py-2.5">
          <p className="text-caption font-medium text-muted-foreground">{t.connections.forItTitle}</p>
          <p className="[overflow-wrap:anywhere]">{forIt}</p>
          <p>
            <Button
              size="sm"
              icon={<Copy aria-hidden className="size-4" />}
              onClick={() =>
                void (navigator.clipboard?.writeText(forIt) ?? Promise.resolve())
                  .catch(() => undefined)
                  .then(() => notify(t.connections.forItCopied))
              }
            >
              {t.connections.copyForIt}
            </Button>
          </p>
        </div>
      ) : null}
      <p className="pt-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            api.saveDiagnostics
              ? void api.saveDiagnostics().then(() => notify(t.connections.diagnosticsSaved))
              : notify(t.connections.diagnosticsDemo)
          }
        >
          {t.connections.diagnostics}
        </Button>
      </p>
    </div>
  );
}

/** O passo que o "Conectar" está esperando: um login, um download, um código, uma escolha. */
function Step({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
  const { api, notify } = useApp();
  const step = connection.step;
  const [chosen, setChosen] = useState<string[]>(() =>
    step?.kind === 'choose-projects' ? step.projects.filter((project) => project.chosen).map((project) => project.name) : [],
  );
  // Os repositórios marcados de cada projeto novo, pelo nome; um projeto marcado começa com todos.
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  if (!step) return null;
  // O login da Microsoft (o calendário e o Azure DevOps) e o do GitHub (o Copilot) têm a mesma cara, cada um com as suas palavras.
  const words =
    connection.id === 'calendar' || connection.id === 'azure' || connection.id === 'teams'
      ? t.connections.step.microsoft
      : connection.id === 'bedrock'
        ? { ...t.connections.step, ...t.connections.step.aws }
        : t.connections.step;
  const cancel = (
    <Button size="sm" variant="ghost" onClick={() => void api.disconnect(connection.id)}>
      {t.connections.cancel}
    </Button>
  );

  if (step.kind === 'choose-projects') {
    const submit = (event: FormEvent<HTMLFormElement>): void => {
      event.preventDefault();
      if (chosen.length === 0) {
        notify(t.connections.step.noProjects);
        return;
      }
      const fresh = step.projects.filter((project) => !project.chosen && chosen.includes(project.name) && project.repositories);
      const repositories = Object.fromEntries(fresh.map((project) => [project.name, picked[project.name] ?? project.repositories ?? []]));
      void api.connect('azure', { projects: chosen, ...(fresh.length > 0 ? { repositories } : {}) });
    };
    const anyInUse = step.projects.some((project) => project.chosen);
    return (
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t.connections.step.chooseProjects}</legend>
          {step.projects.map((project) => (
            <div key={project.name} className="flex flex-col gap-2">
              <label
                className={cx(
                  'flex items-center gap-3 rounded-md border border-border px-3.5 py-2.5',
                  'has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
                  project.chosen ? 'cursor-default' : 'cursor-pointer hover:border-border-strong',
                )}
              >
                <Checkbox
                  checked={chosen.includes(project.name)}
                  disabled={project.chosen}
                  onCheckedChange={(checked) =>
                    setChosen((current) =>
                      checked === true ? [...current, project.name] : current.filter((name) => name !== project.name),
                    )
                  }
                  className="focus-visible:outline-none"
                />
                <span className="min-w-0 flex-1 font-medium">{project.name}</span>
                {project.chosen ? <span className="text-caption text-muted-foreground">{t.connections.step.alreadySystem}</span> : null}
              </label>
              {/* Um projeto novo marcado, com mais de um repositório: a pessoa escolhe quais o app usa. */}
              {!project.chosen && chosen.includes(project.name) && (project.repositories?.length ?? 0) > 1 ? (
                <div className="pl-7">
                  <RepositoryPicker
                    legend={t.connections.step.repositoriesOf(project.name)}
                    options={(project.repositories ?? []).map((name) => ({ value: name, name }))}
                    chosen={picked[project.name] ?? project.repositories ?? []}
                    onChange={(names) => setPicked((current) => ({ ...current, [project.name]: names }))}
                  />
                </div>
              ) : null}
            </div>
          ))}
          {anyInUse ? <p className="text-caption text-muted-foreground">{t.connections.step.laterInSystems}</p> : null}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" type="submit">
            {t.connections.step.continue}
          </Button>
          {cancel}
        </div>
      </form>
    );
  }

  if (step.kind === 'waiting-browser') {
    return (
      <div className="flex flex-col gap-3">
        <p className="flex items-start gap-2 text-sm">
          <RefreshCw aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
          {words.waitingBrowser}
        </p>
        <p className="text-caption text-muted-foreground">{words.useCodeHint}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => window.open(step.url, '_blank', 'noopener')}>
            {t.connections.step.openAgain}
          </Button>
          {connection.id === 'bedrock' ? null : (
            <Button size="sm" variant="ghost" onClick={() => void api.connect(connection.id, { deviceCode: true })}>
              {t.connections.step.useCode}
            </Button>
          )}
          {cancel}
        </div>
      </div>
    );
  }

  if (step.kind === 'device-code') {
    const copyAndOpen = async (): Promise<void> => {
      await navigator.clipboard?.writeText(step.code).catch(() => undefined);
      notify(words.codeCopied);
      window.open(step.url, '_blank', 'noopener');
    };
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm">{words.deviceCode}</p>
        <p className="font-mono text-2xl font-semibold tracking-[0.2em]">{step.code}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copyAndOpen()}>
            {words.copyAndOpen}
          </Button>
          {cancel}
        </div>
      </div>
    );
  }

  if (step.kind === 'downloading') {
    const said = t.connections.step.downloading(step.percent);
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{said}</p>
        <Progress aria-label={said} value={step.percent} />
        <div>{cancel}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-sm text-muted-foreground">
        <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
        {step.kind === 'waiting-login' ? t.connections.step.waitingLogin : t.connections.step.starting}
      </p>
      {cancel}
    </div>
  );
}

/** Azure DevOps e GitHub Copilot: conectados com um botão. */
function ConnectableCard({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState<'connect' | 'test' | 'disconnect' | null>(null);
  const orgId = useId();
  const [org, setOrg] = useState(() => variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG') ?? '');
  const clientIdId = useId();
  const [clientId, setClientId] = useState(() => variableValue(snapshot.variables, 'M365_CLIENT_ID') ?? '');
  const regionId = useId();
  const [region, setRegion] = useState(() => variableValue(snapshot.variables, 'AWS_REGION') ?? '');
  const profileId = useId();
  const [profile, setProfile] = useState(() => variableValue(snapshot.variables, 'AWS_PROFILE') ?? '');
  const modelId = useId();
  const [model, setModel] = useState(() => variableValue(snapshot.variables, 'BEDROCK_MODELO') ?? '');
  const apiKeyId = useId();
  const [apiKey, setApiKey] = useState('');
  const githubLoginId = useId();
  const githubHostId = useId();
  const [githubLogin, setGithubLogin] = useState<GithubLogin>(() => {
    const said = variableValue(snapshot.variables, 'GITHUB_ENTRADA');
    if (said === 'github' || said === 'ghe' || said === 'entra') return said;
    return variableValue(snapshot.variables, 'GITHUB_HOST') ? 'ghe' : 'github';
  });
  const [githubHost, setGithubHost] = useState(() => variableValue(snapshot.variables, 'GITHUB_HOST') ?? '');
  const name = t.connections.name[connection.id];
  const isAzure = connection.id === 'azure';
  // O calendário e o Teams entram do mesmo jeito: o aplicativo do Entra ID (M365_CLIENT_ID).
  const isCalendar = connection.id === 'calendar' || connection.id === 'teams';
  const isTeams = connection.id === 'teams';
  const isBedrock = connection.id === 'bedrock';
  const isAi = isAiProvider(connection.id);
  // Com as duas IAs conectadas, só uma trabalha: a que o app usa agora.
  const inUse = activeAi(snapshot);
  const otherAi = connection.id === 'copilot' ? 'bedrock' : 'copilot';
  const otherConnected = snapshot.connections.some((candidate) => candidate.id === otherAi && candidate.status === 'connected');

  async function connectBedrock(awsLogin: 'browser' | 'profile'): Promise<void> {
    // A chave vai cifrada para o app de computador antes de entrar; ela nunca volta para a tela.
    if (awsLogin === 'profile' && apiKey.trim() && api.setSecret) {
      await api.setSecret('AWS_BEARER_TOKEN_BEDROCK', apiKey.trim());
      setApiKey('');
      notify(t.connections.awsApiKeyKept);
    }
    await api.connect('bedrock', { region, profile, model, awsLogin });
  }

  async function run(kind: 'connect' | 'test' | 'disconnect', work: () => Promise<void>): Promise<void> {
    setBusy(kind);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  }

  async function test(): Promise<void> {
    await run('test', () => api.testConnection(connection.id));
    const after = api.getSnapshot().connections.find((candidate) => candidate.id === connection.id);
    if (after?.status === 'connected')
      notify(connection.id === 'copilot' ? t.connections.testAiOk : isBedrock ? t.connections.testBedrockOk : t.connections.testOk(name));
  }

  const lines: string[] = [];
  if (connection.status === 'connected') {
    if (connection.account) {
      lines.push(`${t.connections.connectedAs(connection.account)}${connection.method ? ` ${t.connections.method[connection.method]}` : ''}`);
    }
    if (connection.detail) lines.push(connection.detail);
    if (isAi && otherConnected) lines.push(inUse === connection.id ? t.connections.aiInUse : t.connections.aiNotInUse(t.connections.name[otherAi]));
    if (isAi && inUse === connection.id && snapshot.aiUsage.used > 0) lines.push(t.connections.usedThisMonth(snapshot.aiUsage.used));
    if (isCalendar) lines.push(isTeams ? t.connections.teams.readOnly : t.connections.calendarReadOnly);
    if (connection.checkedAt) lines.push(t.connections.checked(timeAgo(connection.checkedAt, now)));
  }

  let body: ReactNode;
  if (connection.status === 'unavailable') {
    body = <p className="text-sm text-muted-foreground">{t.local.comingSoon[connection.id]}</p>;
  } else if (connection.status === 'connecting') {
    body = <Step key={connection.step?.kind} connection={connection} />;
  } else if (connection.status === 'connected') {
    body = (
      <>
        <div className="flex flex-1 flex-col gap-0.5 text-sm text-muted-foreground">
          {lines.map((line) => (
            <p key={line} className="[overflow-wrap:anywhere]">
              {line}
            </p>
          ))}
        </div>
        {isTeams ? <TeamsWork /> : null}
        {/* Com a IA lá, o próximo passo é deixar que ela trabalhe sozinha. */}
        {isAi && inUse === connection.id && !snapshot.settings.automatic ? (
          <div className="flex flex-col items-start gap-2 rounded-md bg-accent p-3">
            <p className="text-sm text-accent-foreground">{t.connections.automaticOffer}</p>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void api.saveSettings({ automatic: true }).then(() => notify(t.connections.automaticOn))}
            >
              {t.connections.turnOnAutomatic}
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" busy={busy === 'test'} onClick={() => void test()}>
            {busy === 'test' ? t.connections.testing : isAi ? t.connections.testAi : t.connections.test}
          </Button>
          {isAi && inUse !== connection.id ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void api.setVariable(AI_CHOICE, connection.id).then(() => notify(t.connections.usingAi(name)))}
            >
              {t.connections.useThisAi}
            </Button>
          ) : null}
          {isAzure ? (
            <Button size="sm" variant="ghost" onClick={() => void api.connect('azure')}>
              {t.connections.addSystems}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            busy={busy === 'disconnect'}
            onClick={() =>
              void run('disconnect', async () => {
                await api.disconnect(connection.id);
                notify(t.connections.disconnected(name));
              })
            }
          >
            {t.connections.disconnect}
          </Button>
        </div>
      </>
    );
  } else {
    body = (
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run('connect', () =>
            isBedrock
              ? connectBedrock('profile')
              : api.connect(
                  connection.id,
                  isAzure ? { org } : isCalendar ? { clientId } : connection.id === 'copilot' ? { githubLogin, ...(githubLogin === 'ghe' ? { githubHost } : {}) } : undefined,
                ),
          );
        }}
      >
        <Problem connection={connection} />
        {connection.id === 'copilot' ? (
          <>
            <Field label={t.connections.githubLogin} hint={t.connections.githubLoginHint[githubLogin]} htmlFor={githubLoginId}>
              <Select id={githubLoginId} value={githubLogin} onChange={(event) => setGithubLogin(event.target.value as GithubLogin)}>
                {GITHUB_LOGINS.map((option) => (
                  <option key={option} value={option}>
                    {t.connections.githubLoginOption[option]}
                  </option>
                ))}
              </Select>
            </Field>
            {githubLogin === 'ghe' ? (
              <Field label={t.connections.githubHost} htmlFor={githubHostId}>
                <TextInput
                  id={githubHostId}
                  value={githubHost}
                  placeholder="https://empresa.ghe.com"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setGithubHost(event.target.value)}
                />
              </Field>
            ) : null}
          </>
        ) : null}
        {isAzure ? (
          <Field label={t.connections.org} hint={t.connections.orgHint} htmlFor={orgId}>
            <TextInput
              id={orgId}
              value={org}
              placeholder="https://dev.azure.com/empresa"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setOrg(event.target.value)}
            />
          </Field>
        ) : null}
        {isBedrock ? (
          <>
            <p className="text-sm text-muted-foreground">{t.connections.awsSignInIntro}</p>
            <div>
              <Button size="sm" variant="primary" type="button" busy={busy === 'connect'} onClick={() => void run('connect', () => connectBedrock('browser'))}>
                {connection.problem ? t.connections.awsSignInAgain : t.connections.awsSignIn}
              </Button>
            </div>
            <details className="rounded-md border border-border px-3.5 py-2.5">
              <summary className="cursor-pointer text-sm font-medium">{t.connections.awsMoreOptions}</summary>
              <div className="mt-3 flex flex-col gap-3">
                <Field label={t.connections.awsRegion} hint={t.connections.awsRegionHint} htmlFor={regionId}>
                  <TextInput
                    id={regionId}
                    value={region}
                    placeholder="us-east-1"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setRegion(event.target.value)}
                  />
                </Field>
                <Field label={t.connections.awsProfile} hint={t.connections.awsProfileHint} htmlFor={profileId}>
                  <TextInput
                    id={profileId}
                    value={profile}
                    placeholder="empresa-dev"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setProfile(event.target.value)}
                  />
                </Field>
                {api.setSecret ? (
                  <Field label={t.connections.awsApiKey} hint={t.connections.awsApiKeyHint} htmlFor={apiKeyId}>
                    <TextInput
                      id={apiKeyId}
                      type="password"
                      value={apiKey}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => setApiKey(event.target.value)}
                    />
                  </Field>
                ) : null}
                <Field label={t.connections.bedrockModel} hint={t.connections.bedrockModelHint} htmlFor={modelId}>
                  <TextInput
                    id={modelId}
                    value={model}
                    placeholder="anthropic.claude-opus-5-5"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setModel(event.target.value)}
                  />
                </Field>
                <div>
                  <Button size="sm" type="submit" busy={busy === 'connect'}>
                    {t.connections.awsUseProfile}
                  </Button>
                </div>
              </div>
            </details>
          </>
        ) : null}
        {isTeams ? <p className="text-sm text-muted-foreground">{t.connections.teams.intro}</p> : null}
        {isCalendar ? <EntraGuide /> : null}
        {isCalendar ? (
          <Field label={t.connections.clientId} hint={isTeams ? t.connections.teams.clientIdHint : t.connections.clientIdHint} htmlFor={clientIdId}>
            <TextInput
              id={clientIdId}
              value={clientId}
              placeholder="00000000-0000-0000-0000-000000000000"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setClientId(event.target.value)}
            />
          </Field>
        ) : null}
        {isBedrock ? null : (
          <div>
            <Button size="sm" variant="primary" type="submit" busy={busy === 'connect'}>
              {connection.problem ? t.connections.connectAgain : t.connections.connect}
            </Button>
          </div>
        )}
      </form>
    );
  }

  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      {body}
    </li>
  );
}

/** Onde os repositórios estão neste computador. */
function RepositoriesCard({ connection }: { connection: Connection }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const azure = snapshot.connections.find((candidate) => candidate.id === 'azure');
  const inSystems = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
  const repositories = snapshot.repositories.filter((repository) => inSystems.has(repository.id));
  const cloned = repositories.filter((repository) => repository.localPath);
  const missing = repositories.length - cloned.length;
  const clonable = repositories.filter((repository) => !repository.localPath && repository.remoteUrl);
  const [cloning, setCloning] = useState<string | null>(null);

  async function clone(repositoryIds?: string[]): Promise<void> {
    setCloning(repositoryIds?.[0] ?? 'all');
    try {
      const result = await api.cloneRepositories(repositoryIds);
      const texts = t.connections.repositories;
      const first = result.failed[0];
      if (first) {
        notify(`${result.cloned.length > 0 ? `${texts.cloned(result.cloned.length)} ` : ''}${texts.cloneFailed(first.name, texts.cloneProblem[first.problem])}`);
      } else {
        notify(result.cloned.length > 0 ? texts.cloned(result.cloned.length) : texts.nothingToClone);
      }
    } finally {
      setCloning(null);
    }
  }

  async function findAgain(): Promise<void> {
    setBusy(true);
    try {
      await api.findRepositories();
      const found = api.getSnapshot().repositories.filter((repository) => inSystems.has(repository.id) && repository.localPath);
      notify(found.length > 0 ? t.connections.repositories.found(found.length) : t.connections.repositories.none);
    } finally {
      setBusy(false);
    }
  }

  let body: ReactNode;
  if (connection.status === 'unavailable') {
    body = <p className="text-sm text-muted-foreground">{t.local.comingSoon.folders}</p>;
  } else if (azure?.status !== 'connected' && repositories.length === 0) {
    body = <p className="text-sm text-muted-foreground">{t.connections.repositories.needAzure}</p>;
  } else {
    body = (
      <>
        <div className="flex flex-1 flex-col gap-0.5 text-sm text-muted-foreground">
          <p>
            {cloned.length > 0 ? t.connections.repositories.linked(cloned.length) : t.connections.repositories.none}
            {missing > 0 && cloned.length > 0 ? ` · ${t.connections.repositories.missing(missing)}` : ''}
          </p>
          {connection.detail ? <p className="[overflow-wrap:anywhere]">{t.connections.repositories.searchedIn(connection.detail)}</p> : null}
        </div>
        {repositories.length > 0 ? (
          <Disclosure summary={t.connections.repositories.list}>
            <ul className="flex flex-col gap-1.5">
              {repositories.map((repository) => (
                <li key={repository.id} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{repository.name}</span>
                  {repository.localPath ? (
                    <span className="text-muted-foreground">
                      {repository.localBranch ?? repository.baseBranch}
                      {repository.fetchedAt ? ` · ${t.connections.repositories.fetched(timeAgo(repository.fetchedAt, now))}` : ''}
                    </span>
                  ) : (
                    <>
                      <NotCloned />
                      {repository.remoteUrl ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          busy={cloning === repository.id}
                          disabled={cloning !== null}
                          aria-label={t.connections.repositories.cloneOne(repository.name)}
                          onClick={() => void clone([repository.id])}
                        >
                          {t.connections.repositories.clone}
                        </Button>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {clonable.length > 0 ? (
            <Button
              size="sm"
              variant="primary"
              busy={cloning === 'all'}
              disabled={cloning !== null}
              icon={<Download aria-hidden className="size-4" />}
              onClick={() => void clone()}
            >
              {t.connections.repositories.cloneMissing(clonable.length)}
            </Button>
          ) : null}
          <Button size="sm" busy={busy} icon={<RefreshCw aria-hidden className="size-4" />} onClick={() => void findAgain()}>
            {t.connections.repositories.findAgain}
          </Button>
        </div>
      </>
    );
  }

  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      {body}
    </li>
  );
}

/** O passo a passo do aplicativo no Entra ID: o que cadastrar, uma vez, para o calendário e o Teams. */
function EntraGuide(): ReactNode {
  const { notify } = useApp();
  const g = t.connections.entraGuide;
  return (
    <details className="rounded-md border border-border px-3.5 py-2.5 text-sm">
      <summary className="cursor-pointer font-medium">{g.title}</summary>
      <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-muted-foreground">
        {g.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="mt-3 flex flex-col gap-1.5">
        <p className="text-caption font-medium text-muted-foreground">{g.permissionsTitle}</p>
        <ul className="flex flex-wrap gap-1.5">
          {g.permissions.map(([name, why]) => (
            <li key={name} className="rounded-md border border-border px-2 py-1">
              <Code>{name}</Code> <span className="text-caption text-muted-foreground">{why}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-caption text-muted-foreground">{g.personal}</p>
      <p className="mt-2">
        <Button
          size="sm"
          type="button"
          icon={<Copy aria-hidden className="size-4" />}
          onClick={() =>
            void (navigator.clipboard?.writeText(g.forIt) ?? Promise.resolve())
              .catch(() => undefined)
              .then(() => notify(t.connections.forItCopied))
          }
        >
          {g.copy}
        </Button>
      </p>
    </details>
  );
}

/** Teams conectado: o que o agente faz com as mensagens, e se o card no board é criado sozinho. */
function TeamsWork(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const id = useId();
  const w = t.connections.teams;
  const card = variableValue(snapshot.variables, 'TEAMS_CARD') === 'fazer' ? 'fazer' : 'propor';
  return (
    <div className="flex flex-col gap-3 rounded-md bg-accent p-3 text-sm text-accent-foreground">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {w.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      {snapshot.settings.automatic ? null : <p className="text-caption">{w.automaticOff}</p>}
      <Field label={w.cardLabel} htmlFor={id}>
        <Select
          id={id}
          value={card}
          onChange={(event) => void api.setVariable('TEAMS_CARD', event.target.value).then(() => notify(w.cardSaved))}
        >
          <option value="propor">{w.cardOption.propor}</option>
          <option value="fazer">{w.cardOption.fazer}</option>
        </Select>
      </Field>
      <HomologGroupSettings />
    </div>
  );
}

/** Datadog conectado: o que o Maestro faz com ele, o ambiente olhado e "Ler agora". */
function DatadogWork(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const envId = useId();
  const w = t.connections.datadog;
  const [env, setEnv] = useState(() => variableValue(snapshot.variables, 'DATADOG_AMBIENTE') ?? '');
  const [reading, setReading] = useState(false);
  const saved = variableValue(snapshot.variables, 'DATADOG_AMBIENTE') ?? '';
  async function saveEnv(): Promise<void> {
    if (env.trim() === saved) return;
    await api.setVariable('DATADOG_AMBIENTE', env.trim() || null);
    notify(w.saved);
  }
  async function readNow(): Promise<void> {
    setReading(true);
    try {
      await api.refreshDatadog();
      notify(w.readDone);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setReading(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-md bg-accent p-3 text-sm text-accent-foreground">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {w.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void saveEnv();
        }}
      >
        <div className="min-w-0 flex-1 basis-44">
          <Field label={w.envLabel} hint={w.envHint} htmlFor={envId}>
            <TextInput id={envId} value={env} placeholder="prod" autoComplete="off" spellCheck={false} onChange={(event) => setEnv(event.target.value)} onBlur={() => void saveEnv()} />
          </Field>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" busy={reading} onClick={() => void readNow()}>
          {w.readNow}
        </Button>
        <a
          className="inline-flex items-center text-sm font-medium underline underline-offset-2"
          href={`${appBase(datadogConfig(snapshot.variables).site)}/monitors/manage`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.datadog.openMonitors}
        </a>
      </div>
    </div>
  );
}

/**
 * O Datadog: o site, o token (ou as duas chaves antigas), e depois o que ele
 * alimenta. O token vai cifrado para o app de computador e nunca volta.
 */
function DatadogCard({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const w = t.connections.datadog;
  const [busy, setBusy] = useState<'connect' | 'test' | 'disconnect' | null>(null);
  const siteId = useId();
  const tokenId = useId();
  const apiKeyId = useId();
  const appKeyId = useId();
  const [site, setSite] = useState(() => datadogConfig(snapshot.variables).site);
  const [token, setToken] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [appKey, setAppKey] = useState('');
  const kept = (name: string): boolean => snapshot.variables.some((variable) => variable.name === name && variable.set);
  const hasCredentials = kept('DATADOG_TOKEN') || (kept('DATADOG_API_KEY') && kept('DATADOG_APP_KEY'));
  const name = t.connections.name.datadog;

  async function run(kind: 'connect' | 'test' | 'disconnect', work: () => Promise<void>): Promise<void> {
    setBusy(kind);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  }

  async function connect(): Promise<void> {
    const typedToken = token.trim();
    const typedKeys = apiKey.trim() && appKey.trim();
    if (api.setSecret && !typedToken && !typedKeys && !hasCredentials) {
      notify(w.needToken);
      return;
    }
    // Os segredos vão cifrados para o app de computador antes de entrar; nunca voltam para a tela.
    if (api.setSecret) {
      if (typedToken) await api.setSecret('DATADOG_TOKEN', typedToken);
      else if (typedKeys) {
        await api.setSecret('DATADOG_TOKEN', null);
        await api.setSecret('DATADOG_API_KEY', apiKey.trim());
        await api.setSecret('DATADOG_APP_KEY', appKey.trim());
      }
      if (typedToken || typedKeys) notify(w.tokenKept);
    }
    setToken('');
    setApiKey('');
    setAppKey('');
    await api.connect('datadog', { datadogSite: site });
  }

  let body: ReactNode;
  if (connection.status === 'unavailable') {
    body = <p className="text-sm text-muted-foreground">{t.local.comingSoon.datadog}</p>;
  } else if (connection.status === 'connecting') {
    body = <Step key={connection.step?.kind} connection={connection} />;
  } else if (connection.status === 'connected') {
    const lines = [
      ...(connection.account ? [`${t.connections.connectedAs(connection.account)}${connection.method ? ` ${t.connections.method[connection.method]}` : ''}`] : []),
      ...(connection.detail ? [connection.detail] : []),
      w.readOnly,
      ...(connection.checkedAt ? [t.connections.checked(timeAgo(connection.checkedAt, now))] : []),
    ];
    body = (
      <>
        <div className="flex flex-1 flex-col gap-0.5 text-sm text-muted-foreground">
          {lines.map((line) => (
            <p key={line} className="[overflow-wrap:anywhere]">
              {line}
            </p>
          ))}
        </div>
        <DatadogWork />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            busy={busy === 'test'}
            onClick={() =>
              void run('test', async () => {
                await api.testConnection('datadog');
                if (api.getSnapshot().connections.find((each) => each.id === 'datadog')?.status === 'connected') notify(t.connections.testOk(name));
              })
            }
          >
            {busy === 'test' ? t.connections.testing : t.connections.test}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            busy={busy === 'disconnect'}
            onClick={() =>
              void run('disconnect', async () => {
                await api.disconnect('datadog');
                notify(t.connections.disconnected(name));
              })
            }
          >
            {t.connections.disconnect}
          </Button>
        </div>
      </>
    );
  } else {
    body = (
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run('connect', connect);
        }}
      >
        <Problem connection={connection} />
        <p className="text-sm text-muted-foreground">{w.intro}</p>
        <Field label={w.site} hint={w.siteHint} htmlFor={siteId}>
          <Select id={siteId} value={site} onChange={(event) => setSite(event.target.value as typeof site)}>
            {DATADOG_SITES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        {api.setSecret ? (
          <>
            <Field label={w.token} hint={hasCredentials ? `${w.tokenAlready} ${w.tokenHint}` : w.tokenHint} htmlFor={tokenId}>
              <TextInput
                id={tokenId}
                type="password"
                value={token}
                placeholder={hasCredentials ? '••••••••' : 'ddpat_…'}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setToken(event.target.value)}
              />
            </Field>
            <details className="rounded-md border border-border px-3.5 py-2.5">
              <summary className="cursor-pointer text-sm font-medium">{w.keys}</summary>
              <div className="mt-3 flex flex-col gap-3">
                <p className="text-caption text-muted-foreground">{w.keysHint}</p>
                <Field label={w.apiKey} htmlFor={apiKeyId}>
                  <TextInput id={apiKeyId} type="password" value={apiKey} autoComplete="off" spellCheck={false} onChange={(event) => setApiKey(event.target.value)} />
                </Field>
                <Field label={w.appKey} htmlFor={appKeyId}>
                  <TextInput id={appKeyId} type="password" value={appKey} autoComplete="off" spellCheck={false} onChange={(event) => setAppKey(event.target.value)} />
                </Field>
              </div>
            </details>
          </>
        ) : null}
        <div>
          <Button size="sm" variant="primary" type="submit" busy={busy === 'connect'}>
            {connection.problem ? t.connections.connectAgain : t.connections.connect}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      {body}
    </li>
  );
}

function TeamsCard({ connection }: { connection: Connection }): ReactNode {
  const { snapshot } = useApp();
  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      <p className="text-sm text-muted-foreground">{snapshot.isSampleData ? t.connections.teamsDetail : t.local.teamsDetail}</p>
    </li>
  );
}

/** Uma das perguntas de "onde ele fica?" de um sistema. */
function Where({
  id,
  question,
  project,
  projects,
  onProject,
  children,
}: {
  id: string;
  question: string;
  project: string;
  projects: string[];
  onProject: (project: string) => void;
  children?: ReactNode;
}): ReactNode {
  // Um projeto que não está mais na lista continua aparecendo, para nada mudar sozinho.
  const options = project && !projects.includes(project) ? [project, ...projects] : projects;
  return (
    <div className="grid items-end gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <p className="self-center font-medium">{question}</p>
      <Field label={t.connections.project} htmlFor={id}>
        <Select id={id} value={project} onChange={(event) => onProject(event.target.value)}>
          {options.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function RepositoryRow({ repository }: { repository: RepositoryDef }): ReactNode {
  const { api, features, notify } = useApp();
  const [draft, setDraft] = useState(repository);
  const dirty = JSON.stringify(draft) !== JSON.stringify(repository);

  async function save(): Promise<void> {
    await api.saveRepository(draft);
    notify(t.connections.saved(draft.name));
  }

  const input = 'h-9 min-w-28 font-mono text-caption';
  return (
    <TableRow className="align-middle">
      <th scope="row" className="px-5 py-2.5 text-left font-medium">
        <span className="flex flex-col">
          {repository.name}
          {repository.localPath ? (
            <Code className="font-normal whitespace-nowrap text-muted-foreground">{repository.localPath}</Code>
          ) : (
            <span className="text-caption font-normal">
              <NotCloned />
            </span>
          )}
        </span>
      </th>
      <td className="px-2 py-2.5">
        <TextInput
          id={`base-${repository.id}`}
          aria-label={`${t.connections.baseBranch}: ${repository.name}`}
          className={input}
          value={draft.baseBranch}
          onChange={(event) => setDraft({ ...draft, baseBranch: event.target.value })}
        />
      </td>
      {/* A branch de cada ambiente faz parte do caminho até a produção, que precisa de pipelines. */}
      {(features.pipelines || features.promote ? ENVIRONMENT_ORDER : []).map((environment) => (
        <td key={environment} className="px-2 py-2.5">
          <TextInput
            id={`${environment}-${repository.id}`}
            aria-label={`${t.connections.environmentBranch(t.environment[environment])}: ${repository.name}`}
            className={input}
            value={draft.environmentBranches[environment]}
            onChange={(event) =>
              setDraft({ ...draft, environmentBranches: { ...draft.environmentBranches, [environment]: event.target.value } })
            }
          />
        </td>
      ))}
      <td className="px-5 py-2.5 text-right">
        <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} onClick={save}>
          {t.common.save}
        </Button>
      </td>
    </TableRow>
  );
}

function SystemCard({ system }: { system: SystemDef }): ReactNode {
  const { api, snapshot, features, notify } = useApp();
  const [draft, setDraft] = useState(system);
  const aiId = useId();
  // A chave da IA fica guardada no instante em que é virada; só o resto espera o "Salvar".
  const dirty = JSON.stringify({ ...draft, aiAllowed: system.aiAllowed }) !== JSON.stringify(system);
  const projects = snapshot.azureProjects;
  const withBoards = projects.filter((project) => project.boards.length > 0).map((project) => project.name);
  const withCode = projects.filter((project) => project.repositories.length > 0).map((project) => project.name);
  const withPipelines = projects.filter((project) => project.pipelines.length > 0).map((project) => project.name);
  const boards = projects.find((project) => project.name === draft.cards.azureProject)?.boards ?? [];
  const boardOptions = draft.cards.board && !boards.includes(draft.cards.board) ? [draft.cards.board, ...boards] : boards;
  const repositories = snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id));
  const tableId = `repositories-${system.id}`;
  // Os repositórios que dá para escolher: os do projeto do código, e os que o sistema já usa de outro projeto.
  const choosable = snapshot.repositories
    .filter((repository) => repository.azureProject === draft.code.azureProject || system.repositoryIds.includes(repository.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const used = choosable.filter((repository) => draft.repositoryIds.includes(repository.id)).length;

  async function save(): Promise<void> {
    await api.saveSystem({ ...draft, aiAllowed: system.aiAllowed });
    notify(t.connections.saved(draft.name));
  }

  async function remove(): Promise<void> {
    if (!window.confirm(t.connections.removeSystemConfirm(system.name))) return;
    await api.removeSystem(system.id);
    notify(t.connections.removedSystem(system.name));
  }

  return (
    <Panel aria-labelledby={`system-${system.id}-title`}>
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h3 id={`system-${system.id}-title`} className="text-lg font-semibold">
          {system.name}
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} onClick={save}>
            {t.common.save}
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => void remove()}>
            {t.connections.removeSystem}
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-5 px-5 py-5">
        {features.ai ? (
          <div className="flex items-start justify-between gap-4 rounded-md bg-muted px-4 py-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span id={aiId} className="font-medium">
                {t.connections.aiAllowed}
              </span>
              <span className="text-sm text-muted-foreground">{t.connections.aiAllowedHint}</span>
            </span>
            <Switch checked={system.aiAllowed} labelledBy={aiId} onChange={(aiAllowed) => void api.saveSystem({ ...system, aiAllowed })} />
          </div>
        ) : null}

        <Where
          id={`cards-project-${system.id}`}
          question={t.connections.whereCards}
          project={draft.cards.azureProject}
          projects={withBoards}
          onProject={(azureProject) => {
            const first = projects.find((project) => project.name === azureProject)?.boards[0] ?? '';
            setDraft({ ...draft, cards: { azureProject, board: first } });
          }}
        >
          <Field label={t.connections.board} htmlFor={`cards-board-${system.id}`}>
            <Select
              id={`cards-board-${system.id}`}
              value={draft.cards.board}
              onChange={(event) => setDraft({ ...draft, cards: { ...draft.cards, board: event.target.value } })}
            >
              {boardOptions.map((board) => (
                <option key={board} value={board}>
                  {board}
                </option>
              ))}
            </Select>
          </Field>
        </Where>

        <Where
          id={`code-project-${system.id}`}
          question={t.connections.whereCode}
          project={draft.code.azureProject}
          projects={withCode}
          onProject={(azureProject) => setDraft({ ...draft, code: { azureProject } })}
        >
          <p className="pb-2.5 text-sm text-muted-foreground">
            {choosable.length > 0 ? t.connections.repositoryPicker.inUse(used, choosable.length) : t.connections.repositoriesChosen(0)}
          </p>
        </Where>
        {choosable.length > 0 ? (
          <Disclosure summary={t.connections.repositoryPicker.choose}>
            <RepositoryPicker
              legend={t.connections.repositoryPicker.choose}
              options={choosable.map((repository) => ({ value: repository.id, name: repository.name }))}
              chosen={draft.repositoryIds}
              onChange={(repositoryIds) => setDraft({ ...draft, repositoryIds })}
            />
          </Disclosure>
        ) : (
          <p className="text-sm text-muted-foreground">{t.connections.repositoryPicker.noneKnown}</p>
        )}

        {features.pipelines || features.promote ? (
          <Where
            id={`pipelines-project-${system.id}`}
            question={t.connections.wherePipelines}
            project={draft.pipelines.azureProject}
            projects={withPipelines}
            onProject={(azureProject) => setDraft({ ...draft, pipelines: { azureProject } })}
          >
            <p className="pb-2.5 text-sm text-muted-foreground">{t.connections.pipelinesChosen(system.pipelineIds.length)}</p>
          </Where>
        ) : null}
      </div>

      {repositories.length > 0 ? (
        <div tabIndex={0} role="region" aria-labelledby={tableId} className="relative overflow-x-auto border-t border-border pb-2">
          <Table className={features.pipelines || features.promote ? 'min-w-[50rem]' : 'min-w-[32rem]'}>
            <caption id={tableId} className="sr-only">
              {t.connections.repository}: {system.name}
            </caption>
            <TableHeader>
              <TableRow className="text-left text-caption text-muted-foreground hover:bg-transparent">
                <th scope="col" className="px-5 py-2.5 font-medium">
                  {t.connections.repository}
                </th>
                <th scope="col" className="px-2 py-2.5 font-medium" title={t.connections.baseBranchHint}>
                  {t.connections.baseBranch}
                </th>
                {(features.pipelines || features.promote ? ENVIRONMENT_ORDER : []).map((environment) => (
                  <th key={environment} scope="col" className="px-2 py-2.5 font-medium">
                    {t.connections.environmentBranch(t.environment[environment])}
                  </th>
                ))}
                <td className="px-5 py-2.5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {repositories.map((repository) => (
                <RepositoryRow key={repository.id} repository={repository} />
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </Panel>
  );
}

const isConnectable = (connection: Connection): connection is Connection & { id: ConnectableId } =>
  connection.id === 'azure' ||
  connection.id === 'copilot' ||
  connection.id === 'bedrock' ||
  connection.id === 'calendar' ||
  // O Teams só se conecta onde o app consegue ler as conversas; senão, é copiar e colar.
  (connection.id === 'teams' && connection.status !== 'manual');

/** A ordem em que os cartões aparecem: o que conectar primeiro vem primeiro. */
const ORDER: readonly ConnectionId[] = ['azure', 'copilot', 'bedrock', 'calendar', 'folders', 'teams', 'datadog'];

export function ConnectionsScreen(): ReactNode {
  const { snapshot, features } = useApp();
  const nothingYet = snapshot.connections.every((connection) => connection.status === 'unavailable' || connection.status === 'manual');
  const connections = ORDER.flatMap((id) => snapshot.connections.find((connection) => connection.id === id) ?? []);
  return (
    <>
      <ScreenHeader title={t.connections.title} help={<HelpTip topic="connections" />} intro={nothingYet ? t.local.connectionsIntro : t.connections.intro} />
      {nothingYet ? null : <ConnectionWatchPanel />}
      <ul className="grid gap-4 md:grid-cols-2">
        {connections.map((connection) =>
          connection.id === 'datadog' ? (
            <DatadogCard key={connection.id} connection={connection as Connection & { id: ConnectableId }} />
          ) : isConnectable(connection) ? (
            <ConnectableCard key={connection.id} connection={connection} />
          ) : connection.id === 'folders' ? (
            <RepositoriesCard key={connection.id} connection={connection} />
          ) : (
            <TeamsCard key={connection.id} connection={connection} />
          ),
        )}
      </ul>

      {/* Os bancos de dados que os agentes consultam, só lendo. */}
      <DatabasesSection />

      {/* Dizer onde cada sistema fica só faz sentido quando já existe um Azure para olhar. */}
      {features.azure && snapshot.systems.length > 0 ? (
        <section className="flex flex-col gap-4 pt-2">
          <div>
            <h2 className="text-xl font-semibold">{t.connections.systems}</h2>
            <p className="mt-1 text-muted-foreground">{t.connections.systemsIntro}</p>
          </div>
          {snapshot.systems.map((system) => (
            <SystemCard key={system.id} system={system} />
          ))}
        </section>
      ) : null}
    </>
  );
}
