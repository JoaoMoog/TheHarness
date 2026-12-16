import { ArrowUpRight, Copy, Hand, Power, PowerOff, Settings2, TriangleAlert } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  PR_ENV_DEFAULTS,
  PR_ENV_PIPELINE_YAML,
  autoStopAt,
  canStart,
  costOf,
  hoursOn,
  isLive,
  monthProjection,
  monthSpent,
  prEnvCandidates,
} from '@shared/domain/delivery/pr-environments';
import type { PrEnvCandidate, PrEnvRepo, PrEnvSettings, PrEnvStatus, PrEnvironment } from '@shared/domain/delivery/pr-environments';
import { taskRoute } from '@shared/contracts/routes';
import { pageOf } from '@shared/kernel/page';
import { Button, Code, EmptyNote, Modal, Panel, PanelHeader, Pill, Select, TextInput, cx, useDismiss } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { useFold } from '@/lib/remembered';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

const e = t.prEnv;
/** Quantos itens cada lista mostra por página. */
const PAGE = 6;

const STATUS_TONE: Record<PrEnvStatus, Tone> = { creating: 'info', up: 'ok', stopping: 'warn', down: 'neutral', failed: 'danger' };

const clock = (at: number): string => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** O custo do mês: uma barra até o teto, o que já foi e o que deve fechar. */
function MonthCost({ envs, settings, now }: { envs: readonly PrEnvironment[]; settings: PrEnvSettings; now: string }): ReactNode {
  const spent = monthSpent(envs, now);
  const projection = monthProjection(envs, settings, now);
  const cap = settings.monthlyCap;
  const share = cap > 0 ? Math.min(1, spent / cap) : 1;
  const ahead = cap > 0 ? Math.min(1, projection / cap) : 1;
  const reached = spent >= cap;
  return (
    <div className="flex flex-col gap-2 px-5 pb-4" data-testid="pr-env-month">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-caption text-muted-foreground">{e.month}</span>
        <span className="font-heading text-lg font-semibold tabular-nums">{e.spent(spent, cap)}</span>
      </div>
      <div
        className="relative h-2 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label={e.month}
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={Math.round(spent * 100) / 100}
        aria-valuetext={e.spent(spent, cap)}
      >
        <span className="absolute inset-y-0 left-0 rounded-full bg-primary/30" style={{ width: `${ahead * 100}%` }} />
        <span className={cx('absolute inset-y-0 left-0 rounded-full', reached ? 'bg-destructive' : 'bg-primary')} style={{ width: `${share * 100}%` }} />
      </div>
      <span className="text-caption text-muted-foreground">{e.projection(projection)}</span>
      {reached ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {e.capReached}
        </p>
      ) : null}
    </div>
  );
}

function LiveRow({ env, settings, now, repositoryName }: { env: PrEnvironment; settings: PrEnvSettings; now: string; repositoryName: string }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState<'stop' | 'keep' | null>(null);
  const stop = async (): Promise<void> => {
    setBusy('stop');
    await api.stopPrEnvironment(env.id);
    setBusy(null);
    notify(e.stopped(env.name));
  };
  const keep = async (): Promise<void> => {
    setBusy('keep');
    await api.keepPrEnvironment(env.id);
    setBusy(null);
    notify(e.kept);
  };
  const running = env.status === 'up' || env.status === 'creating';
  return (
    <li className="flex flex-col gap-2 px-5 py-3.5" data-env={env.name}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            {env.taskId ? (
              <a href={hrefFor(taskRoute({ id: env.taskId }))} className="truncate font-medium hover:underline">
                {env.title}
              </a>
            ) : (
              <span className="truncate font-medium">{env.title}</span>
            )}
            <Pill tone={STATUS_TONE[env.status]}>{e.status[env.status]}</Pill>
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
            <span>{repositoryName}</span>
            <Code>{env.name}</Code>
            {env.pullRequestId !== undefined ? <span>{e.pr(env.pullRequestId)}</span> : null}
          </span>
          {env.url && env.status === 'up' ? (
            <a href={env.url} target="_blank" rel="noreferrer" className="inline-flex w-fit max-w-full items-center gap-1 truncate text-sm text-primary hover:underline">
              {env.url.replace(/^https?:\/\//, '')}
              <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
            </a>
          ) : null}
          {env.problem ? (
            <span role="alert" className="text-caption text-destructive">
              {env.problem}
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 basis-56 flex-col items-start gap-1 text-sm sm:items-end">
          <span className="font-medium tabular-nums">{e.cost(costOf(env, now))}</span>
          <span className="text-caption text-muted-foreground">
            {e.on(e.hours(hoursOn(env, now)))} · {e.usd(env.hourlyCost)}/h
          </span>
          {running ? <span className="text-caption text-muted-foreground">{e.autoStop(clock(autoStopAt(env, settings)))}</span> : null}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <Button size="sm" variant="secondary" busy={busy === 'keep'} disabled={busy !== null} icon={<Hand aria-hidden className="size-4" />} onClick={() => void keep()}>
            {e.keep}
          </Button>
        ) : null}
        {running || env.stopFailed ? (
          <Button size="sm" variant="secondary" busy={busy === 'stop'} disabled={busy !== null} icon={<PowerOff aria-hidden className="size-4" />} onClick={() => void stop()}>
            {env.stopFailed ? e.stopAgain : e.stop}
          </Button>
        ) : null}
        {env.runUrl ? (
          <a href={env.runUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-caption text-muted-foreground hover:underline">
            {e.run}
            <ArrowUpRight aria-hidden className="size-3" />
          </a>
        ) : null}
      </div>
    </li>
  );
}

function CandidateRow({ candidate, envs, settings, now }: { candidate: PrEnvCandidate; envs: readonly PrEnvironment[]; settings: PrEnvSettings; now: string }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const check = canStart(envs, settings, candidate, now);
  const start = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const result = await api.startPrEnvironment(candidate.key);
    setBusy(false);
    if (result.ok) notify(e.started(candidate.pullRequestId !== undefined ? `pr-${candidate.pullRequestId}` : candidate.branch));
    else setProblem([e.refused[result.reason], result.said].filter(Boolean).join(' '));
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3" data-candidate={candidate.key}>
      <span className="flex min-w-0 flex-1 basis-72 flex-col gap-0.5">
        <span className="truncate font-medium">{candidate.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
          <span>{candidate.repositoryName}</span>
          <Code className="max-w-full truncate">{candidate.branch}</Code>
          {candidate.pullRequestId !== undefined ? <span>{e.pr(candidate.pullRequestId)}</span> : null}
          {candidate.author ? <span>{e.author(candidate.author)}</span> : null}
        </span>
        {problem ? (
          <span role="alert" className="text-caption text-destructive">
            {problem}
          </span>
        ) : !check.ok && check.reason === 'cap' ? (
          <span className="text-caption text-warning">{e.refused['cap']}</span>
        ) : null}
      </span>
      <span className="flex flex-col items-start gap-1 sm:items-end">
        <Button size="sm" busy={busy} disabled={!check.ok} icon={<Power aria-hidden className="size-4" />} onClick={() => void start()} aria-label={`${e.start}: ${candidate.title} (${candidate.repositoryName})`}>
          {e.start}
        </Button>
        <span className="text-caption text-muted-foreground">{e.startHint(check.estimate)}</span>
      </span>
    </li>
  );
}

/** Ambientes de teste por PR, em Entregas › Ambientes: o custo do mês, os ligados, o que pode ligar e o que já desligou. */
export function PrEnvironmentsPanel(): ReactNode {
  const { snapshot, features, open, now: clockNow } = useApp();
  const [candidatePage, setCandidatePage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const now = clockNow.toISOString();
  const settings = snapshot.settings.prEnvironments;
  const envs = snapshot.prEnvironments ?? [];
  const nameOf = (repositoryId: string): string => snapshot.repositories.find((each) => each.id === repositoryId)?.name ?? repositoryId;
  const candidates = useMemo(
    () => prEnvCandidates({ settings, repositories: snapshot.repositories, tasks: snapshot.tasks, reviewRequests: snapshot.reviewRequests }),
    [settings, snapshot.repositories, snapshot.tasks, snapshot.reviewRequests],
  );
  const live = envs.filter(isLive).concat(envs.filter((env) => env.status === 'failed' && !env.stopFailed && !env.stoppedAt));
  // Recolhido por padrão quando nada está ligado: com muitos projetos, a tela fica curta.
  const [unfolded, setUnfolded] = useFold('ambientes:teste-por-pr', live.length > 0);
  const bodyId = useId();
  if (!features.pipelines) return null;
  const liveKeys = new Set(envs.filter(isLive).map((env) => `${env.repositoryId}#${env.branch}`));
  const free = candidates.filter((candidate) => !liveKeys.has(candidate.key));
  const monthFrom = new Date(clockNow.getFullYear(), clockNow.getMonth(), 1).toISOString();
  const past = envs.filter((env) => env.status === 'down' && (env.stoppedAt ?? env.startedAt) >= monthFrom);
  const candidateSlice = pageOf(free, candidatePage, PAGE);
  const historySlice = pageOf(past, historyPage, PAGE);
  const configured = Boolean(settings && settings.repos.length > 0);
  return (
    <Panel aria-labelledby="pr-env-title" data-testid="pr-environments">
      <PanelHeader
        id="pr-env-title"
        title={e.title}
        fold={{ open: unfolded, onToggle: setUnfolded, controls: bodyId }}
        summary={configured ? <span className="text-caption text-muted-foreground">{e.liveCount(live.filter(isLive).length)}</span> : null}
        action={
          <span className="flex items-center gap-1">
            <HelpTip topic="prEnvironments" />
            <Button size="sm" variant="secondary" icon={<Settings2 aria-hidden className="size-4" />} onClick={() => open({ kind: 'pr-env-settings' })}>
              {e.configure}
            </Button>
          </span>
        }
      />
      {unfolded ? (
        <div id={bodyId}>
          <p className="max-w-prose px-5 pb-3 text-sm text-muted-foreground">{e.intro}</p>
          {!configured || !settings ? (
            <div className="px-5 pb-5">
              <EmptyNote>{e.notConfigured}</EmptyNote>
            </div>
          ) : (
            <>
              <MonthCost envs={envs} settings={settings} now={now} />
              <section aria-labelledby="pr-env-live" className="border-t border-border">
                <h3 id="pr-env-live" className="flex items-center gap-2 px-5 pt-3 text-sm font-semibold">
                  {e.live}
                  <span className="text-caption font-normal text-muted-foreground">{e.liveCount(live.length)}</span>
                </h3>
                {live.length === 0 ? (
                  <p className="px-5 py-3 text-sm text-muted-foreground">{e.noneLive}</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {live.map((env) => (
                      <LiveRow key={env.id} env={env} settings={settings} now={now} repositoryName={nameOf(env.repositoryId)} />
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="pr-env-candidates" className="border-t border-border">
                <h3 id="pr-env-candidates" className="px-5 pt-3 text-sm font-semibold">
                  {e.candidates}
                </h3>
                {free.length === 0 ? (
                  <p className="px-5 py-3 text-sm text-muted-foreground">{e.noCandidates}</p>
                ) : (
                  <>
                    <ul className="divide-y divide-border">
                      {candidateSlice.items.map((candidate) => (
                        <CandidateRow key={candidate.key} candidate={candidate} envs={envs} settings={settings} now={now} />
                      ))}
                    </ul>
                    <Pager label={e.candidates} page={candidateSlice} onPage={setCandidatePage} className="px-5 pb-3" />
                  </>
                )}
              </section>
              <section aria-labelledby="pr-env-history" className="border-t border-border">
                <h3 id="pr-env-history" className="px-5 pt-3 text-sm font-semibold">
                  {e.history}
                </h3>
                {past.length === 0 ? (
                  <p className="px-5 py-3 text-sm text-muted-foreground">{e.noHistory}</p>
                ) : (
                  <>
                    <ul className="divide-y divide-border">
                      {historySlice.items.map((env) => (
                        <li key={env.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5 text-sm" data-env={env.name}>
                          <span className="flex min-w-0 flex-1 basis-64 flex-col">
                            <span className="truncate">{env.title}</span>
                            <span className="text-caption text-muted-foreground">
                              {nameOf(env.repositoryId)} · {env.name}
                              {env.stopReason ? ` · ${e.reason[env.stopReason]}` : ''}
                            </span>
                          </span>
                          <span className="text-caption tabular-nums text-muted-foreground">{e.totalCost(costOf(env, now), e.hours(hoursOn(env, now)))}</span>
                        </li>
                      ))}
                    </ul>
                    <Pager label={e.history} page={historySlice} onPage={setHistoryPage} className="px-5 pb-3" />
                  </>
                )}
              </section>
              <p className="border-t border-border px-5 py-3 text-caption text-muted-foreground">{e.estimateNote}</p>
            </>
          )}
        </div>
      ) : null}
    </Panel>
  );
}

/** Configurar: qual pipeline de cada repositório, quanto custa por hora, o endereço e quando desliga sozinho. */
export function PrEnvSettingsDialog(): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const dismiss = useDismiss();
  const id = useId();
  const d = e.dialog;
  const current = snapshot.settings.prEnvironments;
  const used = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
  const repositories = snapshot.repositories.filter((repository) => used.has(repository.id));
  const [repos, setRepos] = useState<PrEnvRepo[]>(() => current?.repos ?? []);
  const [idle, setIdle] = useState(String(current?.idleHours ?? PR_ENV_DEFAULTS.idleHours));
  const [max, setMax] = useState(String(current?.maxHours ?? PR_ENV_DEFAULTS.maxHours));
  const [endOfDay, setEndOfDay] = useState(current ? (current.endOfDay === undefined ? '' : String(current.endOfDay)) : String(PR_ENV_DEFAULTS.endOfDay));
  const [cap, setCap] = useState(String(current?.monthlyCap ?? PR_ENV_DEFAULTS.monthlyCap));
  const [busy, setBusy] = useState(false);
  const number = (value: string, fallback: number): number => {
    const parsed = Number(value.replace(',', '.'));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  };
  const toggle = (repositoryId: string, on: boolean): void =>
    setRepos((list) =>
      on
        ? [...list, { repositoryId, pipelineId: snapshot.pipelines.find((pipeline) => pipeline.repositoryId === repositoryId)?.id ?? '', hourlyCost: 0.2 }]
        : list.filter((repo) => repo.repositoryId !== repositoryId),
    );
  const change = (repositoryId: string, patch: Partial<PrEnvRepo>): void =>
    setRepos((list) => list.map((repo) => (repo.repositoryId === repositoryId ? { ...repo, ...patch } : repo)));
  const save = async (): Promise<void> => {
    setBusy(true);
    const next: PrEnvSettings = {
      repos: repos.filter((repo) => repo.pipelineId),
      idleHours: number(idle, PR_ENV_DEFAULTS.idleHours),
      maxHours: number(max, PR_ENV_DEFAULTS.maxHours),
      ...(endOfDay === '' ? {} : { endOfDay: Number(endOfDay) }),
      monthlyCap: number(cap, PR_ENV_DEFAULTS.monthlyCap),
    };
    await api.saveSettings({ prEnvironments: next });
    setBusy(false);
    notify(d.saved);
    dismiss();
  };
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(PR_ENV_PIPELINE_YAML);
      notify(d.copied);
    } catch {
      // Sem área de transferência: o texto segue à vista para copiar à mão.
    }
  };
  return (
    <Modal
      title={d.title}
      onClose={close}
      width="lg"
      footer={
        <Button variant="primary" busy={busy} onClick={() => void save()}>
          {d.save}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{d.intro}</p>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold">{d.repos}</legend>
          {repositories.length === 0 ? <p className="text-sm text-muted-foreground">{d.noRepos}</p> : null}
          {repositories.map((repository) => {
            const repo = repos.find((each) => each.repositoryId === repository.id);
            const checkId = `${id}-${repository.id}`;
            const pipelines = snapshot.pipelines.filter((pipeline) => pipeline.azureProject === repository.azureProject);
            return (
              <div key={repository.id} className="flex flex-col gap-3 rounded-lg border border-border p-3" data-repository={repository.id}>
                <span className="flex items-center gap-2 text-sm">
                  <Checkbox id={checkId} checked={Boolean(repo)} onCheckedChange={(checked) => toggle(repository.id, checked === true)} />
                  <label htmlFor={checkId} className="font-medium">
                    {d.use(repository.name)}
                  </label>
                </span>
                {repo ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-sm">
                      <span className="font-medium">{d.pipeline}</span>
                      <Select value={repo.pipelineId} onChange={(event) => change(repository.id, { pipelineId: event.target.value })}>
                        <option value="">{d.noPipeline}</option>
                        {pipelines.map((pipeline) => (
                          <option key={pipeline.id} value={pipeline.id}>
                            {pipeline.name}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                      <span className="font-medium">{d.hourly}</span>
                      <TextInput inputMode="decimal" value={String(repo.hourlyCost).replace('.', ',')} onChange={(event) => change(repository.id, { hourlyCost: number(event.target.value, 0) })} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
                      <span className="font-medium">{d.url}</span>
                      <TextInput value={repo.urlPattern ?? ''} placeholder="https://{nome}.teste.empresa.com" onChange={(event) => change(repository.id, { urlPattern: event.target.value })} />
                      <span className="text-caption text-muted-foreground">{d.urlHint}</span>
                    </label>
                  </div>
                ) : null}
              </div>
            );
          })}
          <p className="text-caption text-muted-foreground">{d.hourlyHint}</p>
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold">{d.rules}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{d.idle}</span>
              <TextInput inputMode="decimal" value={idle} onChange={(event) => setIdle(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{d.max}</span>
              <TextInput inputMode="decimal" value={max} onChange={(event) => setMax(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{d.endOfDay}</span>
              <Select value={endOfDay} onChange={(event) => setEndOfDay(event.target.value)}>
                <option value="">{d.endOfDayNever}</option>
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={String(hour)}>
                    {String(hour).padStart(2, '0')}:00
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{d.cap}</span>
              <TextInput inputMode="decimal" value={cap} onChange={(event) => setCap(event.target.value)} />
              <span className="text-caption text-muted-foreground">{d.capHint}</span>
            </label>
          </div>
        </fieldset>
        <details className="rounded-lg border border-border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{d.template}</summary>
          <div className="flex flex-col gap-2 border-t border-border p-3">
            <Button size="sm" variant="secondary" className="self-start" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
              {d.copy}
            </Button>
            <pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 text-xs leading-relaxed">{PR_ENV_PIPELINE_YAML}</pre>
          </div>
        </details>
      </div>
    </Modal>
  );
}
