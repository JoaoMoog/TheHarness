import { Copy, RefreshCw } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ConnectableId, Connection } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { activeAi, isAiProvider } from '@shared/domain/ai/ai-provider';
import { variableValue } from '@shared/domain/connections/variables';
import { Button, Field, Select, TextInput, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';
import { RepositoryPicker } from '@/components/repository-picker';
import { Progress } from '@/components/ui/progress';
import { AI_CHOICE, CardHeader, GITHUB_LOGINS, Problem } from './shared';
import type { GithubLogin } from './shared';
import { EntraGuide, TeamsWork } from './teams';

/** O passo que o "Conectar" está esperando: um login, um download, um código, uma escolha. */
export function Step({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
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
export function ConnectableCard({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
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
