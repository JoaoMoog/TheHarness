import { Check, CircleDashed, Code2, Compass, Ellipsis, ExternalLink, FlaskConical, Hand, Layers, Minus, RotateCcw, Send, ShieldCheck, SkipForward, Workflow, Wrench, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { LANE_STATIONS, STATION_MASCOT, devPipelinesFor, devUrlOf, laneCounts, laneMood, laneNeedsMe, lanesOf, stationLooks } from '@shared/domain/ai/esteira';
import type { Lane, LaneStation, StationLook } from '@shared/domain/ai/esteira';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Select, TextInput, cx } from '@/components/kit';
import { Mascot } from '@/components/mascot';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useApp } from '@/lib/app';
import { hrefFor, navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * A esteira (18/12): várias tarefas, uma por linha, e as seis estações em
 * ícones. O mascote do agente da vez fica parado na estação onde a tarefa
 * está; o que passou vira um tique; a mãozinha amarela é a vez da pessoa.
 * Pouco texto: o nome de cada estação e o que acontece nela ficam na dica.
 *
 * Mora dentro do que já existe: no alto da Sala, da tela Tarefas e no Resumo
 * da tarefa (só a pista dela). Não há tela nova.
 */

const e = t.esteira;

const STATION_ICON: Record<LaneStation, typeof Compass> = {
  plan: Compass,
  code: Code2,
  send: Send,
  pipeline: Workflow,
  'dev-test': FlaskConical,
  staging: ShieldCheck,
};

/** As pistas que a tela mostra, do sistema escolhido. */
export function useLanes(): Task[] {
  const { snapshot, systemId, now } = useApp();
  return useMemo(
    () => lanesOf(snapshot.tasks.filter((task) => systemId === null || task.systemId === systemId), { now: now.toISOString() }),
    [snapshot.tasks, systemId, now],
  );
}

/** As colunas: o título, as seis estações e os botões. No celular, as estações descem para a linha de baixo. */
const GRID = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(8rem,1fr)_repeat(6,2.75rem)_auto]';

/**
 * A esteira inteira: os números do alto, os ícones das estações e uma linha
 * por tarefa. Sem pistas, nada aparece (a não ser que `always`).
 */
export function EsteiraBoard({ className, always = false }: { className?: string; always?: boolean }): ReactNode {
  const lanes = useLanes();
  if (lanes.length === 0 && !always) return null;
  const counts = laneCounts(lanes);
  return (
    <section aria-labelledby="esteira-title" data-esteira className={cx('flex flex-col gap-2 rounded-xl border border-border bg-card p-3 shadow-xs sm:p-4', className)}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="esteira-title" title={e.hint} className="flex items-center gap-2 text-sm font-semibold">
          <Layers aria-hidden className="size-4 text-kind-agent" />
          {e.title}
        </h2>
        <span className="flex flex-wrap items-center gap-1.5 text-caption">
          {counts.needsMe > 0 ? (
            <span data-esteira-count="needs-me" className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning">
              <Hand aria-hidden className="size-3" />
              {e.counts.needsMe(counts.needsMe)}
            </span>
          ) : null}
          {counts.moving > 0 ? (
            <span data-esteira-count="moving" className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
              <span aria-hidden className="size-1.5 rounded-full bg-kind-agent motion-safe:animate-pulse" />
              {e.counts.moving(counts.moving)}
            </span>
          ) : null}
          {counts.done > 0 ? (
            <span data-esteira-count="done" className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-success">
              <Check aria-hidden className="size-3" />
              {e.counts.done(counts.done)}
            </span>
          ) : null}
        </span>
      </header>
      {lanes.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">{e.empty}</p>
      ) : (
        <>
          <StationHeader />
          <ul aria-label={e.title} className="flex flex-col divide-y divide-border">
            {lanes.map((task) => (
              <LaneRow key={task.id} task={task} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Só a pista de uma tarefa, no Resumo dela. */
export function LaneStrip({ task }: { task: Task }): ReactNode {
  if (!task.lane || task.lane.status === 'stopped') return null;
  return (
    <section aria-label={e.title} data-lane-strip className="flex flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2">
      <StationHeader />
      <ul className="flex flex-col">
        <LaneRow task={task} hideTitle />
      </ul>
    </section>
  );
}

/** Os ícones das estações, em cima das colunas (só na tela larga: no celular, cada pista mostra os seus). */
function StationHeader(): ReactNode {
  return (
    <div aria-hidden className={cx(GRID, 'max-sm:hidden')}>
      <span />
      {LANE_STATIONS.map((station) => {
        const Icon = STATION_ICON[station];
        return (
          <span key={station} title={`${e.stations[station]}: ${e.stationHint[station]}`} className="flex flex-col items-center gap-0.5 text-[0.625rem] leading-3 text-muted-foreground">
            <Icon className="size-3.5" />
            <span className="max-w-full truncate">{e.stations[station]}</span>
          </span>
        );
      })}
      <span />
    </div>
  );
}

/** Uma tarefa na esteira: o título, as estações e o que dá para fazer agora. */
function LaneRow({ task, hideTitle = false }: { task: Task; hideTitle?: boolean }): ReactNode {
  const lane = task.lane!;
  const looks = stationLooks(lane);
  const where = e.stations[lane.station];
  const status = e.status[lane.status];
  const label = e.laneLabel(task.title, where, status);
  const needsMe = laneNeedsMe(lane);
  return (
    <li data-lane={task.id} data-station={lane.station} data-lane-status={lane.status} aria-label={label} className="flex flex-col gap-1.5 py-2 first:pt-1 last:pb-1">
      <div className={GRID}>
        {hideTitle ? (
          <span className="flex items-center gap-1.5 text-caption font-medium sm:sr-only">
            {where} · {status}
          </span>
        ) : (
          <a
            href={hrefFor(taskRoute(task))}
            title={task.title}
            className="min-w-0 truncate rounded-sm text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {task.cardId === undefined ? null : <span className="text-muted-foreground tabular-nums">#{task.cardId} </span>}
            {task.title}
          </a>
        )}
        {/* As estações: na tela larga, uma coluna cada; no celular, uma linha embaixo do título. */}
        <ol aria-hidden className="relative col-span-2 row-start-2 grid grid-cols-6 sm:col-span-6 sm:col-start-2 sm:row-start-1">
          <span className="absolute inset-x-[8.33%] top-1/2 h-px -translate-y-1/2 bg-border" />
          {LANE_STATIONS.map((station) => (
            <StationCell key={station} station={station} look={looks[station]} lane={lane} />
          ))}
        </ol>
        <span className="col-start-2 row-start-1 flex items-center justify-end gap-1 sm:col-start-8">
          <LaneActions task={task} />
        </span>
      </div>
      {needsMe || lane.devTest ? <LaneDetail task={task} /> : null}
    </li>
  );
}

/** Uma estação de uma pista: o tique do que passou, o mascote da vez, o ponto do que vem. */
function StationCell({ station, look, lane }: { station: LaneStation; look: StationLook; lane: Lane }): ReactNode {
  const tip = `${e.stations[station]}${look === 'here' ? ` · ${e.status[lane.status]}${lane.note ? ` — ${lane.note}` : ''}` : ''}`;
  return (
    <li title={tip} data-station-look={look} className="relative z-[1] flex h-9 items-center justify-center">
      {look === 'done' ? (
        <span className="grid size-5 place-items-center rounded-full bg-success text-background">
          <Check className="size-3" strokeWidth={3} />
        </span>
      ) : look === 'skipped' ? (
        <span className="grid size-5 place-items-center rounded-full border border-border bg-card text-muted-foreground">
          <Minus className="size-3" />
        </span>
      ) : look === 'here' ? (
        <span className="relative">
          <Mascot id={STATION_MASCOT[station]} mood={laneMood(lane)} size="sm" />
          {lane.status === 'waiting' ? (
            <span className="absolute -top-1 -right-1.5 grid size-4 place-items-center rounded-full bg-warning text-background shadow-xs">
              <Hand className="size-2.5" strokeWidth={2.5} />
            </span>
          ) : lane.status === 'failed' ? (
            <span className="absolute -top-1 -right-1.5 grid size-4 place-items-center rounded-full bg-destructive text-background shadow-xs">
              <X className="size-2.5" strokeWidth={3} />
            </span>
          ) : lane.status === 'done' ? (
            <span className="absolute -top-1 -right-1.5 grid size-4 place-items-center rounded-full bg-success text-background shadow-xs">
              <Check className="size-2.5" strokeWidth={3} />
            </span>
          ) : null}
        </span>
      ) : (
        <span className="grid size-5 place-items-center rounded-full border border-dashed border-border-strong bg-card text-muted-foreground/60">
          <CircleDashed className="size-2.5" />
        </span>
      )}
    </li>
  );
}

/** O botão principal da pista, quando é a vez da pessoa, e o "Mais". */
function LaneActions({ task }: { task: Task }): ReactNode {
  const { api, open, notify } = useApp();
  const lane = task.lane!;
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<unknown>) => () => {
    setBusy(true);
    void work()
      .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false));
  };
  let main: ReactNode = null;
  if (lane.station === 'send' && lane.status === 'waiting' && lane.requestId) {
    main = (
      <Button size="sm" variant="primary" busy={busy} title={e.actions.approveHint} icon={<Send aria-hidden className="size-3.5" />} onClick={run(() => api.approveChatRequest(lane.requestId!))} data-lane-action="send">
        {e.actions.approve}
      </Button>
    );
  } else if (lane.station === 'staging' && (lane.status === 'waiting' || lane.status === 'working')) {
    main = (
      <Button size="sm" variant="primary" title={e.actions.toStagingHint} icon={<ShieldCheck aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'promote', taskId: task.id, environment: 'hml' })} data-lane-action="staging">
        <span className="max-sm:sr-only">{e.actions.toStaging}</span>
      </Button>
    );
  } else if (lane.status === 'failed' && lane.station === 'dev-test') {
    main = (
      <Button size="sm" variant="primary" busy={busy} title={e.actions.fixHint} icon={<Wrench aria-hidden className="size-3.5" />} onClick={run(() => api.laneAction(task.id, 'fix'))} data-lane-action="fix">
        <span className="max-sm:sr-only">{e.actions.fix}</span>
      </Button>
    );
  } else if (lane.status === 'failed') {
    main = (
      <Button size="sm" variant="secondary" busy={busy} title={e.actions.retryHint} icon={<RotateCcw aria-hidden className="size-3.5" />} onClick={run(() => api.laneAction(task.id, 'retry'))} data-lane-action="retry">
        <span className="max-sm:sr-only">{e.actions.retry}</span>
      </Button>
    );
  }
  return (
    <>
      {main}
      <LaneMore task={task} />
    </>
  );
}

function LaneMore({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [shown, setShown] = useState(false);
  const lane = task.lane!;
  const item =
    'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
  const pick = (action: () => void) => () => {
    setShown(false);
    action();
  };
  const active = lane.status !== 'done' && lane.status !== 'stopped';
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" icon={<Ellipsis aria-hidden className="size-4" />} aria-label={`${e.actions.more}: ${task.title}`} data-lane-more />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(16rem,calc(100vw-1.5rem))] p-1.5">
        <ul className="flex flex-col">
          <li>
            <button type="button" className={item} onClick={pick(() => navigate(taskRoute(task)))}>
              <ExternalLink aria-hidden className="size-4 text-muted-foreground" />
              {e.actions.open}
            </button>
          </li>
          {active ? (
            <li>
              <button type="button" className={cx(item, 'text-destructive')} data-lane-stop onClick={pick(() => void api.laneAction(task.id, 'stop').catch((error: unknown) => notify(String(error))))}>
                <X aria-hidden className="size-4" />
                {e.actions.stop}
              </button>
            </li>
          ) : null}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Embaixo da pista, só quando é a vez da pessoa ou a dev já foi conferida:
 * a pipeline escolhida (para trocar), o endereço da dev que falta, o que o
 * agente viu na dev e os botões da estação.
 */
function LaneDetail({ task }: { task: Task }): ReactNode {
  const lane = task.lane!;
  return (
    <div className="ml-0 flex flex-col gap-1.5 rounded-md bg-muted/40 px-2.5 py-2 text-caption sm:ml-4">
      {lane.note ? (
        <p className={cx('flex items-start gap-1.5', lane.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
          {lane.status === 'failed' ? <X aria-hidden className="mt-0.5 size-3 shrink-0" /> : <Hand aria-hidden className="mt-0.5 size-3 shrink-0 text-warning" />}
          <span>{lane.note}</span>
        </p>
      ) : null}
      {lane.station === 'send' && lane.status === 'waiting' ? <PipelinePicker task={task} /> : null}
      {lane.station === 'dev-test' && lane.status === 'waiting' && !lane.devTest ? <DevAddress task={task} /> : null}
      {lane.devTest ? <DevChecks lane={lane} /> : null}
      {lane.station === 'dev-test' && lane.status !== 'working' ? <DevTestButtons task={task} /> : null}
    </div>
  );
}

/** A pipeline de cada repositório da pista: a que o agente escolheu, ou outra. */
function PipelinePicker({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const lane = task.lane!;
  const repositories = snapshot.repositories.filter((repository) => lane.pipelines.some((each) => each.repositoryId === repository.id) || task.fix?.held?.some((each) => each.repositoryId === repository.id));
  if (repositories.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      {repositories.map((repository) => {
        const chosen = lane.pipelines.find((each) => each.repositoryId === repository.id);
        const options = devPipelinesFor(snapshot.pipelines, repository.id);
        return (
          <label key={repository.id} className="flex flex-wrap items-center gap-2" title={chosen ? e.actions.pipelineHint : e.actions.noPipelineHint}>
            <Workflow aria-hidden className="size-3.5 text-muted-foreground" />
            <span className="font-medium">{repository.name}</span>
            <Select
              aria-label={`${e.actions.pipeline}: ${repository.name}`}
              value={chosen?.pipelineId ?? ''}
              wrapperClassName="w-auto min-w-40"
              className="h-7 text-caption"
              data-lane-pipeline={repository.id}
              onChange={(event) => void api.setLanePipeline(task.id, repository.id, event.target.value || null).catch((error: unknown) => notify(String(error)))}
            >
              <option value="">{e.actions.noPipeline}</option>
              {options.map((pipeline) => (
                <option key={pipeline.id} value={pipeline.id}>
                  {pipeline.name}
                </option>
              ))}
            </Select>
            {chosen?.suggested ? <span className="text-muted-foreground">✦</span> : null}
          </label>
        );
      })}
    </div>
  );
}

/** Falta o endereço da dev do sistema: escreve aqui mesmo, e a conferência roda. */
function DevAddress({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const systemId = task.systemId ?? '';
  const [value, setValue] = useState(devUrlOf(snapshot.settings, systemId) ?? '');
  const [busy, setBusy] = useState(false);
  function save(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!systemId || !/^https?:\/\//i.test(value.trim())) return;
    setBusy(true);
    void api
      .saveSettings({ devUrls: { ...snapshot.settings.devUrls, [systemId]: value.trim() } })
      .then(() => api.laneAction(task.id, 'retry'))
      .catch((error: unknown) => notify(String(error)))
      .finally(() => setBusy(false));
  }
  return (
    <form onSubmit={save} className="flex flex-wrap items-center gap-2">
      <TextInput
        type="url"
        aria-label={e.actions.devAddress}
        placeholder="https://dev.empresa.com"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="h-7 w-72 max-w-full text-caption"
        data-dev-address
      />
      <Button type="submit" size="sm" busy={busy} icon={<FlaskConical aria-hidden className="size-3.5" />}>
        {e.stations['dev-test']}
      </Button>
    </form>
  );
}

/** O que o agente viu na dev, item por item. */
function DevChecks({ lane }: { lane: Lane }): ReactNode {
  const test = lane.devTest!;
  const tone = test.verdict === 'pass' ? 'text-success' : test.verdict === 'fail' ? 'text-destructive' : 'text-warning';
  return (
    <div data-dev-test={test.verdict} className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-x-2">
        <FlaskConical aria-hidden className={cx('size-3.5', tone)} />
        <span className={cx('font-medium', tone)}>{e.devTest.verdict[test.verdict]}</span>
        <span className="text-muted-foreground">· {e.devTest.by[test.by]}</span>
      </p>
      {test.checks.length > 0 ? (
        <ul className="flex flex-col gap-0.5">
          {test.checks.map((check, index) => (
            <li key={index} className="flex items-start gap-1.5">
              {check.ok === true ? (
                <Check aria-label="ok" className="mt-0.5 size-3 shrink-0 text-success" />
              ) : check.ok === false ? (
                <X aria-label="falhou" className="mt-0.5 size-3 shrink-0 text-destructive" />
              ) : (
                <CircleDashed aria-label="sem certeza" className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
              )}
              <span>{check.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Na conferência da dev parada: o agente corrige, ou a pessoa diz que já testou. */
function DevTestButtons({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const lane = task.lane!;
  if (!lane.devTest) return null;
  const act = (action: 'fix' | 'skip-test') => () => void api.laneAction(task.id, action).catch((error: unknown) => notify(String(error)));
  return (
    <div className="flex flex-wrap gap-1.5">
      {lane.status === 'waiting' ? (
        <Button size="sm" variant="secondary" title={e.actions.fixHint} icon={<Wrench aria-hidden className="size-3.5" />} onClick={act('fix')}>
          {e.actions.fix}
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" title={e.actions.skipTestHint} icon={<SkipForward aria-hidden className="size-3.5" />} onClick={act('skip-test')} data-lane-action="skip-test">
        {e.actions.skipTest}
      </Button>
    </div>
  );
}
