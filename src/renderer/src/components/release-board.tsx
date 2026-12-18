import {
  BadgeCheck,
  Bug,
  CalendarClock,
  Check,
  CircleDashed,
  CircleDot,
  Clock3,
  Flame,
  FlaskConical,
  GitMerge,
  Hourglass,
  Loader2,
  Megaphone,
  Rocket,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Swords,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { BOARD_COLUMNS, STALE_DAYS, releaseBoard } from '@shared/domain/delivery/release-board';
import type { BoardColumn, BoardEvent, BoardGate, BoardItem, GateId, GateState, ReleaseBoard } from '@shared/domain/delivery/release-board';
import { queueAhead, testedTogether } from '@shared/domain/delivery/rehearsal';
import type { Rehearsal } from '@shared/domain/delivery/rehearsal';
import { defectTotals, defectTone } from '@shared/domain/quality/defects';
import { reachOf } from '@shared/domain/delivery/branch-health';
import { clock, dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { Avatar, Button, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * As subidas numa visão só (18/12, plano aprovado pelo João). A esteira leva
 * as tarefas até a homologação; daqui para a frente, o mesmo caminho até
 * produção, do time todo:
 *
 * - `ReleaseStrip`: a faixa de quatro números logo abaixo da esteira, na Sala.
 *   Um clique abre o quadro em modal.
 * - `ReleaseBoardView`: os próximos dias úteis em cima (Subidas, entradas
 *   marcadas, produção fechada) e as cinco colunas embaixo, cada linha com as
 *   conferências em ícones.
 * - `HomologSteps`: o que o "Subir para Homologação" confere antes (ensaio da
 *   junção, os testes, a fila).
 * - `TestedTogetherNote`: na Subida, o que foi testado junto com o que fica.
 *
 * Pouco texto: o nome de cada coisa fica na dica (title) e no leitor de tela.
 */

const s = t.subidas;

/** O quadro do sistema escolhido, refeito quando o retrato muda. */
export function useReleaseBoard(): ReleaseBoard {
  const { snapshot, now, systemId } = useApp();
  return useMemo(() => releaseBoard(snapshot, { now, systemId }), [snapshot, now, systemId]);
}

/* ---------------------------------------------------------------- portões */

const GATE_ICON: Record<GateId, typeof Check> = {
  fresh: GitMerge,
  tests: Bug,
  rehearsal: FlaskConical,
  review: Sparkles,
  consent: BadgeCheck,
};

const GATE_TONE: Record<GateState, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  fail: 'text-destructive',
  run: 'text-kind-agent motion-safe:animate-pulse',
  none: 'text-muted-foreground/40',
};

/** As conferências de uma linha, em ícones; o estado também vai em texto para o leitor de tela. */
export function GateIcons({ gates, className }: { gates: readonly BoardGate[]; className?: string }): ReactNode {
  if (gates.length === 0) return null;
  return (
    <ul className={cx('flex items-center gap-1', className)} data-gates>
      {gates.map((gate) => {
        const Icon = GATE_ICON[gate.id];
        const label = s.gates.line(s.gates.names[gate.id], s.gates.states[gate.state]);
        return (
          <li key={gate.id} title={label} data-gate={gate.id} data-state={gate.state} className="relative grid size-5 place-items-center">
            <Icon aria-hidden className={cx('size-3.5', GATE_TONE[gate.state])} />
            {gate.state === 'fail' ? <span aria-hidden className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-destructive" /> : null}
            <span className="sr-only">{label}</span>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ faixa */

function StripTile({ icon, value, tip, tone, testId }: { icon: ReactNode; value: string; tip: string; tone?: 'warn' | 'ok'; testId: string }): ReactNode {
  return (
    <span
      title={tip}
      data-release-tile={testId}
      className={cx(
        'inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-caption',
        tone === 'warn' ? 'bg-warning-soft font-medium text-warning' : tone === 'ok' ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground',
      )}
    >
      {icon}
      <span className="truncate">{value}</span>
      <span className="sr-only">· {tip}</span>
    </span>
  );
}

/**
 * A faixa das subidas, logo abaixo da esteira: em teste, com de acordo, a
 * próxima Subida e os choques. Sem nada no caminho, não aparece.
 */
export function ReleaseStrip({ className }: { className?: string }): ReactNode {
  const { open, now } = useApp();
  const board = useReleaseBoard();
  const { counts, next } = board;
  if (counts.queue + counts.testing + counts.consent === 0 && !next && board.columns.live.length === 0) return null;
  return (
    <section aria-label={s.strip.label} data-release-strip className={cx('rounded-xl border border-border bg-card shadow-xs', className)}>
      <button
        type="button"
        onClick={() => open({ kind: 'release-board' })}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring sm:px-4"
        title={s.board.hint}
      >
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Rocket aria-hidden className="size-4 text-kind-release" />
          {s.board.title}
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <StripTile testId="testing" icon={<FlaskConical aria-hidden className="size-3.5" />} value={s.strip.testing(counts.queue + counts.testing)} tip={s.strip.tip.testing} />
          <StripTile testId="consent" icon={<BadgeCheck aria-hidden className="size-3.5" />} value={s.strip.consent(counts.consent)} tip={s.strip.tip.consent} tone={counts.consent > 0 ? 'ok' : undefined} />
          <StripTile
            testId="next"
            icon={next?.hotfix ? <Flame aria-hidden className="size-3.5" /> : <CalendarClock aria-hidden className="size-3.5" />}
            value={next ? s.strip.next(dayAndTime(next.at, now).toLowerCase(), next.count) : s.strip.noNext}
            tip={s.strip.tip.next}
          />
          <StripTile
            testId="clashes"
            icon={<Swords aria-hidden className="size-3.5" />}
            value={counts.clashes > 0 ? s.strip.clashes(counts.clashes) : s.strip.noClash}
            tip={s.strip.tip.clashes}
            tone={counts.clashes > 0 ? 'warn' : undefined}
          />
        </span>
        <span className="text-caption font-medium text-primary">{s.board.open}</span>
      </button>
    </section>
  );
}

/* ------------------------------------------------------------- calendário */

const EVENT_ICON: Record<BoardEvent['kind'], typeof Rocket> = { release: Rocket, hotfix: Flame, homolog: ShieldCheck, notice: Megaphone };
const EVENT_TONE: Record<BoardEvent['kind'], string> = {
  release: 'border-kind-release/40 bg-kind-release/10',
  hotfix: 'border-destructive/40 bg-destructive-soft',
  homolog: 'border-border bg-muted',
  notice: 'border-warning/40 bg-warning-soft',
};

function Calendar({ board }: { board: ReleaseBoard }): ReactNode {
  return (
    <section aria-label={s.board.calendar} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <CalendarClock aria-hidden className="size-4 text-muted-foreground" />
        {s.board.calendar}
      </h3>
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" data-board-days>
        {board.days.map((day) => (
          <li
            key={day.day}
            data-board-day={day.day}
            className={cx('flex min-h-24 flex-col gap-1.5 rounded-lg border p-2', day.today ? 'border-primary/60' : 'border-border', day.frozen && 'bg-muted/60')}
          >
            <p className="flex items-center justify-between gap-1 text-caption">
              <span className={cx('font-semibold', day.today && 'text-primary')}>
                {s.board.weekdays[day.weekday]} {day.day.slice(8, 10)}
                {day.today ? <span className="font-normal text-muted-foreground"> · {s.board.today}</span> : null}
              </span>
              {day.frozen ? (
                <span title={s.board.frozen} className="text-primary">
                  <Snowflake aria-hidden className="size-3.5" />
                  <span className="sr-only">{s.board.frozen}</span>
                </span>
              ) : null}
            </p>
            {day.events.length === 0 ? (
              <p className="text-caption text-muted-foreground">{day.frozen ? s.board.frozen : s.board.nothingThisDay}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {day.events.slice(0, 3).map((event) => {
                  const Icon = EVENT_ICON[event.kind];
                  return (
                    <li key={`${event.kind}:${event.at}:${event.title}`} title={`${s.board.events[event.kind]}: ${event.title}`} className={cx('flex items-center gap-1.5 rounded-md border px-1.5 py-1 text-caption', EVENT_TONE[event.kind])}>
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      <span className="shrink-0 font-medium tabular-nums">{clock(new Date(event.at))}</span>
                      <span className="truncate">{event.title}</span>
                      <span className="sr-only">· {s.board.events[event.kind]}</span>
                    </li>
                  );
                })}
                {day.events.length > 3 ? <li className="text-caption text-muted-foreground">{s.board.more(day.events.length - 3)}</li> : null}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ----------------------------------------------------------------- quadro */

const COLUMN_ICON: Record<BoardColumn, typeof Rocket> = { queue: CircleDot, testing: FlaskConical, consent: BadgeCheck, scheduled: CalendarClock, live: Rocket };
/** Quantas linhas cada coluna mostra antes do "+N". */
const COLUMN_ROWS = 6;

function ItemRow({ item }: { item: BoardItem }): ReactNode {
  const { snapshot, open, now } = useApp();
  // Um clique mostra o resumo do que é (pedido do João, 18/12): a tarefa, a Subida ou a branch do colega.
  const teamBranchId = item.key.startsWith('team:') ? item.key.slice('team:'.length) : undefined;
  const dismissAndGo = (): void => {
    if (item.taskId) open({ kind: 'peek', target: { kind: 'task', taskId: item.taskId } });
    else if (item.releaseId) open({ kind: 'peek', target: { kind: 'release', releaseId: item.releaseId } });
    else if (teamBranchId) open({ kind: 'peek', target: { kind: 'team-branch', branchId: teamBranchId } });
  };
  const clickable = Boolean(item.taskId || item.releaseId || teamBranchId);
  const task = item.taskId ? snapshot.tasks.find((each) => each.id === item.taskId) : undefined;
  const inProd = task ? reachOf(task.reach, 'prod') : undefined;
  const inHml = task ? reachOf(task.reach, 'hml') : undefined;
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        {item.hotfix ? <Flame aria-label={s.board.hotfix} className="size-3.5 shrink-0 text-destructive" /> : null}
        <span className="line-clamp-2 font-medium">{item.title}</span>
        {item.cardId !== undefined ? <span className="shrink-0 text-caption text-muted-foreground">#{item.cardId}</span> : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
        {item.mine ? <span className="text-primary">{s.board.you}</span> : item.owner ? <span className="inline-flex items-center gap-1"><Avatar name={item.owner} size="sm" />{item.owner.split(' ')[0]}</span> : null}
        {item.at ? (
          <span className="inline-flex items-center gap-1">
            <Clock3 aria-hidden className="size-3" />
            {dayAndTime(item.at, now).toLowerCase()}
          </span>
        ) : null}
        {item.count !== undefined ? <span>{s.board.tasks(item.count)}</span> : null}
        {inProd && item.column !== 'live' ? (
          <span data-reach="prod" className="inline-flex items-center gap-0.5 rounded-full bg-success/10 px-1.5 text-success">
            <Rocket aria-hidden className="size-3" />
            {t.branches.reach.inProd}
          </span>
        ) : inHml && item.column === 'queue' ? (
          <span data-reach="hml" className="inline-flex items-center gap-0.5 rounded-full bg-muted px-1.5">
            <ShieldCheck aria-hidden className="size-3" />
            {t.branches.reach.inHml}
          </span>
        ) : null}
        {item.stale ? (
          <span title={s.board.stale(STALE_DAYS)} className="inline-flex items-center text-warning">
            <Hourglass aria-hidden className="size-3.5" />
            <span className="sr-only">{s.board.stale(STALE_DAYS)}</span>
          </span>
        ) : null}
        {item.clash ? (
          <span title={s.board.clash(item.clash.with, item.clash.files)} data-clash className="inline-flex items-center gap-0.5 text-warning">
            <Swords aria-hidden className="size-3.5" />
            <span className="sr-only">{s.board.clash(item.clash.with, item.clash.files)}</span>
          </span>
        ) : null}
        <GateIcons gates={item.gates} className="ml-auto" />
      </span>
    </>
  );
  return (
    <li data-board-item={item.key} data-mine={item.mine || undefined}>
      {clickable ? (
        <button type="button" onClick={dismissAndGo} aria-haspopup="dialog" className="flex w-full flex-col gap-1 rounded-md border border-border bg-card px-2.5 py-2 text-left text-sm hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {body}
        </button>
      ) : item.url ? (
        <a href={item.url} target="_blank" rel="noreferrer" className="flex flex-col gap-1 rounded-md border border-dashed border-border px-2.5 py-2 text-sm hover:border-border-strong">
          {body}
        </a>
      ) : (
        <div className="flex flex-col gap-1 rounded-md border border-dashed border-border px-2.5 py-2 text-sm">{body}</div>
      )}
    </li>
  );
}

function Column({ column, items }: { column: BoardColumn; items: readonly BoardItem[] }): ReactNode {
  const [all, setAll] = useState(false);
  const Icon = COLUMN_ICON[column];
  const shown = all ? items : items.slice(0, COLUMN_ROWS);
  return (
    <section aria-labelledby={`board-col-${column}`} data-board-column={column} className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted/40 p-2">
      <h3 id={`board-col-${column}`} title={s.board.columnHint[column]} className="flex items-center gap-1.5 px-0.5 text-caption font-semibold">
        <Icon aria-hidden className="size-3.5 text-muted-foreground" />
        {s.board.columns[column]}
        <span className="ml-auto rounded-full bg-card px-1.5 font-normal tabular-nums text-muted-foreground">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="px-0.5 text-caption text-muted-foreground">{s.board.empty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {shown.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </ul>
      )}
      {items.length > COLUMN_ROWS ? (
        <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
          {all ? s.board.less : s.board.more(items.length - COLUMN_ROWS)}
        </Button>
      ) : null}
    </section>
  );
}

/** A legenda dos ícones de conferência, numa linha. */
function GateLegend(): ReactNode {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground" aria-hidden>
      {(Object.keys(GATE_ICON) as GateId[]).map((id) => {
        const Icon = GATE_ICON[id];
        return (
          <span key={id} className="inline-flex items-center gap-1">
            <Icon className="size-3.5" />
            {s.gates.names[id]}
          </span>
        );
      })}
      <span className="inline-flex items-center gap-1">
        <Swords className="size-3.5 text-warning" />
        {s.board.clashLegend}
      </span>
    </p>
  );
}

/** O quadro inteiro: o calendário e as cinco colunas. */
export function ReleaseBoardView(): ReactNode {
  const board = useReleaseBoard();
  const mine = [...board.columns.queue, ...board.columns.testing, ...board.columns.consent].flatMap((item) => (item.taskId ? [item.taskId] : []));
  return (
    <div className="flex flex-col gap-4" data-release-board>
      <Calendar board={board} />
      {mine.length > 0 ? (
        <div className="flex justify-end">
          <CheckReachButton taskIds={mine} label={t.branches.reach.checkAll} />
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {BOARD_COLUMNS.map((column) => (
          <Column key={column} column={column} items={board.columns[column]} />
        ))}
      </div>
      <GateLegend />
    </div>
  );
}

/* --------------------------------------------- antes de subir para homologação */

function RehearsalLine({ rehearsal }: { rehearsal: Rehearsal | undefined }): ReactNode {
  if (!rehearsal) return null;
  const r = s.rehearsal;
  const tone = rehearsal.status === 'passed' ? 'text-success' : rehearsal.status === 'running' ? 'text-kind-agent' : rehearsal.status === 'not-run' ? 'text-warning' : 'text-destructive';
  const Icon = rehearsal.status === 'passed' ? Check : rehearsal.status === 'running' ? Loader2 : rehearsal.status === 'not-run' ? TriangleAlert : X;
  return (
    <div className="flex flex-col gap-1" data-rehearsal={rehearsal.status}>
      <p className={cx('flex items-center gap-1.5 text-sm font-medium', tone)}>
        <Icon aria-hidden className={cx('size-4', rehearsal.status === 'running' && 'motion-safe:animate-spin')} />
        {r.status[rehearsal.status]}
      </p>
      {rehearsal.status === 'passed' ? (
        <p className="text-caption text-muted-foreground">{rehearsal.repos.map((repo) => repo.repository).join(' · ')}</p>
      ) : null}
      <ul className={cx('flex flex-col gap-0.5 text-caption text-muted-foreground', rehearsal.status === 'passed' && 'hidden')}>
        {rehearsal.repos.map((repo) => (
          <li key={repo.repository} className="flex flex-col">
            {repo.problem ? <span>{`${repo.repository}: ${repo.problem}`}</span> : null}
            {repo.conflicts.map((conflict) => (
              <span key={conflict.branch} className="text-destructive">
                {r.conflicts(conflict.branch, conflict.files.slice(0, 3))}
              </span>
            ))}
            {!repo.problem && repo.conflicts.length === 0 && repo.tests ? (
              <span>{`${repo.repository}: ${repo.tests.status === 'passed' ? r.status.passed : repo.tests.status === 'failed' ? r.status.failed : r.noTests}`}</span>
            ) : null}
            {!repo.problem && repo.conflicts.length === 0 && !repo.tests && rehearsal.status !== 'running' ? <span>{`${repo.repository}: ${r.noTests}`}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DefectsLine({ task }: { task: Task }): ReactNode {
  const d = s.defects;
  const score = task.defects;
  if (!score) return <p className="text-caption text-muted-foreground">{d.none}</p>;
  if (score.status === 'running')
    return (
      <p className="flex items-center gap-1.5 text-sm text-kind-agent">
        <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
        {d.running}
      </p>
    );
  const { planted, caught } = defectTotals(score);
  const tone = defectTone(score);
  const reasons = [...new Set(score.runs.map((run) => run.reason).filter((reason) => reason !== undefined))];
  const escaped = score.runs.flatMap((run) => run.defects.filter((defect) => !defect.caught).map((defect) => ({ file: defect.file, line: defect.line })));
  return (
    <div className="flex flex-col gap-1" data-defects={tone}>
      {planted > 0 ? (
        <p className={cx('flex items-center gap-1.5 text-sm font-medium', tone === 'ok' ? 'text-success' : tone === 'fail' ? 'text-destructive' : 'text-warning')}>
          <Bug aria-hidden className="size-4" />
          {d.score(caught, planted)}
        </p>
      ) : null}
      {reasons.map((reason) => (
        <p key={reason} className="text-caption text-muted-foreground">
          {d.reason[reason]}
        </p>
      ))}
      {score.problem ? <p className="text-caption text-muted-foreground">{score.problem}</p> : null}
      {escaped.slice(0, 3).map((defect) => (
        <p key={`${defect.file}:${defect.line}`} className="text-caption text-muted-foreground">
          {d.escaped(defect.file, defect.line)}
        </p>
      ))}
    </div>
  );
}

/**
 * O que o "Subir para Homologação" confere antes de abrir o pull request: o
 * ensaio da junção com a homologação de agora, se os testes pegam defeitos e
 * quem está na frente na fila. Os dois botões só rodam neste computador.
 */
export function HomologSteps({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState<'rehearse' | 'defects' | null>(null);
  const ahead = queueAhead(snapshot, task.id);
  const rehearsal = task.rehearsal?.hml;
  const run = async (what: 'rehearse' | 'defects'): Promise<void> => {
    setBusy(what);
    try {
      if (what === 'rehearse') await api.rehearse({ taskIds: [task.id], environment: 'hml' });
      else await api.plantDefects(task.id);
    } catch {
      notify(s.rehearsal.failed);
    } finally {
      setBusy(null);
    }
  };
  const box = 'flex flex-col gap-2 rounded-md border border-border p-3';
  return (
    <section className="grid gap-2 sm:grid-cols-3" data-homolog-steps aria-label={s.rehearsal.title}>
      <div className={box} title={s.rehearsal.hint}>
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <FlaskConical aria-hidden className="size-4 text-kind-agent" />
          {s.rehearsal.title}
        </h3>
        <RehearsalLine rehearsal={rehearsal} />
        <Button size="sm" busy={busy === 'rehearse' || rehearsal?.status === 'running'} onClick={() => void run('rehearse')} data-testid="rehearse">
          {rehearsal ? s.rehearsal.again : s.rehearsal.run}
        </Button>
      </div>
      <div className={box} title={s.defects.hint}>
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Bug aria-hidden className="size-4 text-kind-agent" />
          {s.defects.title}
        </h3>
        <DefectsLine task={task} />
        <Button size="sm" busy={busy === 'defects' || task.defects?.status === 'running'} onClick={() => void run('defects')} data-testid="plant-defects">
          {s.defects.run}
        </Button>
      </div>
      <div className={box} title={s.queue.hint}>
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <CircleDashed aria-hidden className="size-4 text-muted-foreground" />
          {s.queue.title}
        </h3>
        {ahead.length === 0 ? (
          <p className="text-caption text-muted-foreground">{s.queue.empty}</p>
        ) : (
          <>
            <p className="text-sm font-medium text-warning">{s.queue.ahead(ahead.length)}</p>
            <ul className="flex flex-col gap-0.5 text-caption text-muted-foreground">
              {ahead.slice(0, 4).map((each) => (
                <li key={`${each.title}:${each.owner ?? ''}`} className="truncate">
                  {each.owner ? `${each.title} · ${each.owner.split(' ')[0]}` : each.title}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- na Subida */

/** Antes da Subida: o que foi testado em homologação junto com outra que mexe nos mesmos arquivos e fica. */
export function TestedTogetherNote({ taskIds }: { taskIds: readonly string[] }): ReactNode {
  const { snapshot } = useApp();
  const found = testedTogether(snapshot, taskIds);
  if (found.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5 rounded-md bg-warning-soft px-4 py-3" data-tested-together title={s.together.hint}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Swords aria-hidden className="size-4 text-warning" />
        {s.together.title}
      </h3>
      <ul className="flex flex-col gap-1 text-sm">
        {found.slice(0, 5).map((each) => (
          <li key={`${each.taskId}:${each.other}`}>{s.together.line(each.title, each.other, each.owner, each.files.slice(0, 3))}</li>
        ))}
      </ul>
      <p className="text-caption text-muted-foreground">{s.together.hint}</p>
    </section>
  );
}

/** O ensaio da Subida (produção + só as tarefas dela), com o botão. */
export function ReleaseRehearsal({ taskIds }: { taskIds: readonly string[] }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const tasks = snapshot.tasks.filter((task) => taskIds.includes(task.id));
  // O ensaio fica guardado em cada tarefa: vale o da última vez que estas mesmas tarefas foram ensaiadas juntas.
  const latest = tasks
    .map((task) => task.rehearsal?.prod)
    .filter((each): each is Rehearsal => each !== undefined)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const run = async (): Promise<void> => {
    setBusy(true);
    try {
      await api.rehearse({ taskIds: [...taskIds], environment: 'prod' });
    } catch {
      notify(s.rehearsal.failed);
    } finally {
      setBusy(false);
    }
  };
  if (taskIds.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border p-3" data-release-rehearsal title={s.rehearsal.hintProd}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <FlaskConical aria-hidden className="size-4 text-kind-agent" />
        {s.rehearsal.titleProd}
      </h3>
      <p className="text-caption text-muted-foreground">{s.rehearsal.hintProd}</p>
      <RehearsalLine rehearsal={latest} />
      <span>
        <Button size="sm" busy={busy || latest?.status === 'running'} onClick={() => void run()} data-testid="rehearse-release">
          {latest ? s.rehearsal.again : s.rehearsal.run}
        </Button>
      </span>
    </section>
  );
}

/* ------------------------------------------------------------ onde está */

/** O botão do agente que confere no git onde as tarefas estão. */
export function CheckReachButton({ taskIds, label }: { taskIds: readonly string[]; label?: string }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const running = snapshot.tasks.some((task) => taskIds.includes(task.id) && task.reach?.status === 'running');
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={<GitMerge aria-hidden className="size-4" />}
      busy={busy || running}
      title={t.branches.reach.hint}
      data-testid="check-reach"
      onClick={async () => {
        setBusy(true);
        try {
          await api.checkReach([...taskIds]);
        } catch {
          notify(s.rehearsal.failed);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy || running ? t.branches.reach.checking : (label ?? t.branches.reach.check)}
    </Button>
  );
}

function ReachCell({ task, where }: { task: Task; where: 'hml' | 'prod' }): ReactNode {
  const r = t.branches.reach;
  const value = reachOf(task.reach, where);
  const state = value === true ? r.yes : value === false ? r.no : r.unknown;
  const Icon = value === true ? Check : value === false ? X : CircleDashed;
  return (
    <span data-reach-cell={where} data-value={String(value)} className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption', value === true ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')}>
      <Icon aria-hidden className="size-3.5" />
      {r.line(where === 'hml' ? r.hml : r.prod, state)}
    </span>
  );
}

/** As duas pílulas de "onde está", para a lista de uma Subida; nada antes de conferir. */
export function ReachBadges({ task }: { task: Task }): ReactNode {
  if (!task.reach || task.reach.status === 'running') return null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <ReachCell task={task} where="hml" />
      <ReachCell task={task} where="prod" />
    </span>
  );
}

/** Onde a tarefa está: homologação e produção, cada uma com um tique, um traço ou um "?". */
export function ReachLine({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  const r = t.branches.reach;
  if (!task.repositories.some((entry) => entry.branch)) return null;
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border p-3" data-reach title={r.hint}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <GitMerge aria-hidden className="size-4 text-kind-agent" />
        {r.title}
      </h3>
      {task.reach && task.reach.status !== 'running' ? (
        <>
          <ReachBadges task={task} />
          <p className="text-caption text-muted-foreground">
            {r.when(timeAgo(task.reach.at, now))}
            {task.reach.repos.filter((repo) => repo.problem).map((repo) => ` · ${repo.repository}: ${repo.problem}`)}
          </p>
        </>
      ) : !task.reach ? (
        <p className="text-caption text-muted-foreground">{r.never}</p>
      ) : null}
      <span>
        <CheckReachButton taskIds={[task.id]} />
      </span>
    </section>
  );
}
