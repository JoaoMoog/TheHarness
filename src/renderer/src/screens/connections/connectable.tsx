import { Check, CircleSlash, Copy, RefreshCw } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ConnectableId, Connection } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { isAiProvider } from '@shared/domain/ai/ai-provider';
import { variableValue } from '@shared/domain/connections/variables';
import { Button, Field, Select, TextInput, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';
import { RepositoryPicker } from '@/components/repository-picker';
import { Progress } from '@/components/ui/progress';
import { CardHeader, GITHUB_LOGINS, Problem } from './shared';
import type { GithubLogin } from './shared';
import { EntraGuide, TeamsWork } from './teams';

/** O passo que o "Conectar" está esperando: um login, um download, um código, uma escolha. */
export function Step({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
  const { api, notify } = useApp();
  const step = connection.step;
  const [chosen, setChosen] = useState<string[]>(() =>
    step?.kind === 'choose-projects' ? step.projects.filter((project) => project.chosen || project.shared).map((project) => project.name) : [],
  );
  // Os repositórios marcados de cada projeto novo, pelo nome; um projeto marcado começa com todos (ou com os da configuração recebida).
  const [picked, setPicked] = useState<Record<string, string[]>>(() =>
    step?.kind === 'choose-projects'
      ? Object.fromEntries(step.projects.flatMap((project) => (project.sharedRepositories?.length ? [[project.name, project.sharedRepositories]] : [])))
      : {},
  );
  // O projeto que só guarda os cards dos outros: não vira sistema.
  const [cardsProject, setCardsProject] = useState(() => (step?.kind === 'choose-projects' ? (step.cardsProject ?? '') : ''));
  const cardsId = useId();
  if (!step) return null;
  // O login da Microsoft (o calendário e o Azure DevOps) e o do GitHub (o Copilot) têm a mesma cara, cada um com as suas palavras.
  const words =
    connection.id === 'calendar' || connection.id === 'azure' || connection.id === 'teams'
      ? t.connections.step.microsoft
      : connection.id === 'bedrock'
        ? { ...t.connections.step, ...t.connections.step.aws }
        : connection.id === 'datadog'
          ? { ...t.connections.step, ...t.connections.step.datadog }
          : t.connections.step;
  const cancel = (
    <Button size="sm" variant="ghost" onClick={() => void api.disconnect(connection.id)}>
      {t.connections.cancel}
    </Button>
  );

  if (step.kind === 'choose-projects') {
    const submit = (event: FormEvent<HTMLFormElement>): void => {
      event.preventDefault();
      const working = chosen.filter((name) => name !== cardsProject);
      if (working.length === 0) {
        notify(t.connections.step.noProjects);
        return;
      }
      const fresh = step.projects.filter((project) => !project.chosen && working.includes(project.name) && project.repositories);
      const repositories = Object.fromEntries(fresh.map((project) => [project.name, picked[project.name] ?? project.repositories ?? []]));
      void api.connect('azure', { projects: working, cardsProject, ...(fresh.length > 0 ? { repositories } : {}) });
    };
    // Qualquer projeto da organização pode ser o dos cards, mesmo um sem time seu nem código.
    const withBoards = step.cardsChoices ?? step.projects.map((project) => project.name);
    const anyInUse = step.projects.some((project) => project.chosen);
    return (
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t.connections.step.chooseProjects}</legend>
          {step.projects.map((project) =>
            project.name === cardsProject ? (
              // O projeto dos cards fica na lista, mas não se marca: ele não vira sistema.
              <div key={project.name} className="flex items-center gap-3 rounded-md border border-dashed border-border px-3.5 py-2.5">
                <span className="min-w-0 flex-1 font-medium">{project.name}</span>
                <span className="text-caption text-muted-foreground">{t.connections.step.cardsOnly}</span>
              </div>
            ) : (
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
                {project.chosen ? (
                  <span className="text-caption text-muted-foreground">{t.connections.step.alreadySystem}</span>
                ) : project.shared ? (
                  <span className="text-caption text-muted-foreground">{t.connections.step.fromShared}</span>
                ) : null}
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
            ),
          )}
          {anyInUse ? <p className="text-caption text-muted-foreground">{t.connections.step.laterInSystems}</p> : null}
        </fieldset>
        {withBoards.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <Field label={t.connections.cardsProject.question} htmlFor={cardsId}>
              <Select id={cardsId} value={cardsProject} onChange={(event) => setCardsProject(event.target.value)}>
                <option value="">{t.connections.cardsProject.none}</option>
                {withBoards.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-caption text-muted-foreground">{t.connections.cardsProject.hint}</p>
          </div>
        ) : null}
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
          {connection.id === 'bedrock' || connection.id === 'datadog' ? null : (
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

/**
 * O que o login do Microsoft 365 alcança: o calendário e as conversas do Teams,
 * cada um com o que o app faz com ele. O que o aplicativo não pode ler aparece
 * dito, com o que pedir à TI; o Teams conectado traz o que o agente faz.
 */
function Microsoft365Reach(): ReactNode {
  const { api, fullSnapshot: snapshot } = useApp();
  const [busy, setBusy] = useState(false);
  const m = t.connections.m365;
  const calendar = snapshot.connections.find((each) => each.id === 'calendar');
  const teams = snapshot.connections.find((each) => each.id === 'teams');
  const teamsJoins = teams !== undefined && teams.status !== 'manual' && teams.status !== 'unavailable';
  const calendarOn = calendar?.status === 'connected';
  const teamsOn = teams?.status === 'connected';
  // Fora do login: por falta de permissão (o aplicativo não pode), ou porque ainda não entrou com ele (conectado antes da 0.39, separado).
  const noPermission = (connection: Connection | undefined): boolean =>
    connection?.problem?.kind === 'm365-no-calendar' || connection?.problem?.kind === 'teams-no-chat';
  const rows: Array<{ key: string; on: boolean; text: string; more?: string; why?: 'permission' | 'not-yet' }> = [
    calendarOn
      ? { key: 'calendar', on: true, text: m.calendar.on, more: t.connections.calendarReadOnly }
      : noPermission(calendar)
        ? { key: 'calendar', on: false, text: m.calendar.off, why: 'permission' }
        : { key: 'calendar', on: false, text: m.calendar.notYet, why: 'not-yet' },
    ...(teamsJoins
      ? [
          teamsOn
            ? { key: 'teams', on: true, text: m.teams.on, more: teams?.detail || t.connections.teams.readOnly }
            : noPermission(teams)
              ? { key: 'teams', on: false, text: m.teams.off, why: 'permission' as const }
              : { key: 'teams', on: false, text: m.teams.notYet, why: 'not-yet' as const },
          // O e-mail (18/12): o mesmo login; sem Mail.Read, o app para de tentar até conectar de novo.
          calendar?.mailBlocked
            ? { key: 'mail', on: false, text: m.mail.off, why: 'permission' as const }
            : calendarOn || teamsOn
              ? { key: 'mail', on: true, text: m.mail.on, more: m.mail.readOnly }
              : { key: 'mail', on: false, text: m.mail.notYet, why: 'not-yet' as const },
        ]
      : []),
  ];
  const missing = rows.some((row) => !row.on);
  const advice = rows.some((row) => row.why === 'permission') ? m.askIt : m.notYet;
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-caption font-medium text-muted-foreground">{m.reaches}</p>
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.key} className="flex items-start gap-2 text-sm">
              {row.on ? (
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <CircleSlash aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={row.on ? 'font-medium' : 'text-muted-foreground'}>{row.text}</span>
                {row.more ? <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">{row.more}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        {missing ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 basis-56 text-caption text-muted-foreground">{advice}</p>
            <Button
              size="sm"
              busy={busy}
              onClick={() => {
                setBusy(true);
                void api.connect('calendar').finally(() => setBusy(false));
              }}
            >
              {m.reconnect}
            </Button>
          </div>
        ) : null}
      </div>
      {teamsOn ? <TeamsWork /> : null}
    </>
  );
}

/** Azure DevOps e GitHub Copilot: conectados com um botão. */
export function ConnectableCard({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
  const { api, fullSnapshot: snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState<'connect' | 'test' | 'disconnect' | null>(null);
  const orgId = useId();
  const [org, setOrg] = useState(() => variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG') ?? '');
  const clientIdId = useId();
  const [clientId, setClientId] = useState(() => variableValue(snapshot.variables, 'M365_CLIENT_ID') ?? '');
  const regionId = useId();
  const [region, setRegion] = useState(() => variableValue(snapshot.variables, 'AWS_REGION') ?? '');
  const profileId = useId();
  const [profile, setProfile] = useState(() => variableValue(snapshot.variables, 'AWS_PROFILE') ?? '');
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
  // O Microsoft 365: o calendário e o Teams com um login só, no aplicativo do Entra ID (M365_CLIENT_ID).
  const isCalendar = connection.id === 'calendar';
  // A conexão "AWS" guarda o id `bedrock` por compatibilidade: ela não é IA (a IA é só o Copilot).
  const isAws = connection.id === 'bedrock';
  const isAi = isAiProvider(connection.id);

  async function connectAws(awsLogin: 'browser' | 'profile'): Promise<void> {
    await api.connect('bedrock', { region, profile, awsLogin });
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
      notify(connection.id === 'copilot' ? t.connections.testAiOk : isAws ? t.connections.testAwsOk : t.connections.testOk(name));
  }

  const lines: string[] = [];
  if (connection.status === 'connected') {
    if (connection.account) {
      lines.push(`${t.connections.connectedAs(connection.account)}${connection.method ? ` ${t.connections.method[connection.method]}` : ''}`);
    }
    if (connection.detail) lines.push(connection.detail);
    if (isAi && snapshot.aiUsage.used > 0) lines.push(t.connections.usedThisMonth(snapshot.aiUsage.used));
    if (isAws) lines.push(t.connections.awsServes);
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
        {isCalendar ? <Microsoft365Reach /> : null}
        {/* Com a IA lá, o próximo passo é deixar que ela trabalhe sozinha. */}
        {isAi && !snapshot.settings.automatic ? (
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
      <>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run('connect', () =>
            isAws
              ? connectAws('profile')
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
        {isAws ? (
          <>
            <p className="text-sm text-muted-foreground">{t.connections.awsSignInIntro}</p>
            <div>
              <Button size="sm" variant="primary" type="button" busy={busy === 'connect'} onClick={() => void run('connect', () => connectAws('browser'))}>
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
                <div>
                  <Button size="sm" type="submit" busy={busy === 'connect'}>
                    {t.connections.awsUseProfile}
                  </Button>
                </div>
              </div>
            </details>
          </>
        ) : null}
        {isCalendar ? <p className="text-sm text-muted-foreground">{t.connections.m365.intro}</p> : null}
        {isCalendar ? <EntraGuide /> : null}
        {isCalendar ? (
          <Field label={t.connections.clientId} hint={t.connections.clientIdHint} htmlFor={clientIdId}>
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
        {isAws ? null : (
          <div>
            <Button size="sm" variant="primary" type="submit" busy={busy === 'connect'}>
              {connection.problem ? t.connections.connectAgain : t.connections.connect}
            </Button>
          </div>
        )}
      </form>
      {isAzure || connection.id === 'copilot' ? (
        <TokenWay
          connection={connection}
          onConnect={() =>
            run('connect', () =>
              api.connect(connection.id, isAzure ? { org } : { githubLogin, ...(githubLogin === 'ghe' ? { githubHost } : {}) }),
            )
          }
          busy={busy === 'connect'}
        />
      ) : null}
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

/**
 * "Outras formas de entrar": um token, para quando o login no navegador não dá
 * (a empresa bloqueia, o Azure CLI não existe). Antes ficava em Ajustes ›
 * Avançado; agora fica no cartão, onde o erro aparece. O token vai para o cofre
 * e nunca volta para a tela.
 */
function TokenWay({
  connection,
  onConnect,
  busy,
}: {
  connection: Connection & { id: ConnectableId };
  onConnect: () => Promise<void>;
  busy: boolean;
}): ReactNode {
  const { api, fullSnapshot: snapshot, notify } = useApp();
  const tokenId = useId();
  const [token, setToken] = useState('');
  if (!api.setSecret) return null;
  const isAzure = connection.id === 'azure';
  const w = t.connections.tokenWay;
  const name = isAzure ? 'AZURE_DEVOPS_PAT' : 'COPILOT_GITHUB_TOKEN';
  const kept = snapshot.variables.find((variable) => variable.name === name)?.set ?? false;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const value = token.trim();
    if (!value || !api.setSecret) return;
    setToken('');
    try {
      await api.setSecret(name, value);
      // O Azure DevOps só usa o token pessoal quando a entrada diz "pat".
      if (isAzure) await api.setVariable('AZURE_DEVOPS_ENTRADA', 'pat');
    } catch {
      notify(t.variables.secretNotKept);
      return;
    }
    await onConnect();
  }

  return (
    <details className="rounded-md border border-border px-3.5 py-2.5">
      <summary className="cursor-pointer text-sm font-medium">{w.title}</summary>
      <form className="mt-3 flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
        <p className="text-caption text-muted-foreground">{isAzure ? w.azureHint : w.githubHint}</p>
        <Field label={isAzure ? w.azureLabel : w.githubLabel} hint={kept ? w.already : undefined} htmlFor={tokenId}>
          <TextInput
            id={tokenId}
            type="password"
            value={token}
            placeholder={kept ? '••••••••' : undefined}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setToken(event.target.value)}
          />
        </Field>
        <div>
          <Button size="sm" type="submit" busy={busy} disabled={!token.trim()}>
            {w.use}
          </Button>
        </div>
      </form>
    </details>
  );
}
