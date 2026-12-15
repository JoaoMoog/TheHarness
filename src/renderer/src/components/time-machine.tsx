import { Bot, ChevronLeft, ChevronRight, History, Inbox } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { dayOf, frameAt } from '@shared/domain/control/time-machine';
import type { RoomFrame, TimeMark, TimelineDay } from '@shared/domain/control/time-machine';
import { clock, dayLabel } from '@shared/presentation/format/dates';
import { Button, Modal, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { KIND_DOT } from '@/components/kind';
import type { Kind } from '@/components/kind';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A máquina do tempo da Sala (ideia 7, 15/12): uma régua com as horas do dia e
 * os pontinhos do que aconteceu; arrastando, a Sala aparece como estava, em
 * cinza, com a faixa "Você está vendo ontem 15:00". Só leitura: nenhum botão
 * do passado faz nada. "Voltar para agora" fecha o modal.
 */

const m = t.timeMachine;
const DAY_MINUTES = 24 * 60;

const MARK_KIND: Record<TimeMark['kind'], Kind> = { release: 'release', error: 'danger', pipeline: 'pipeline', task: 'card' };

/** O momento (ISO) de um minuto do dia local. */
function atMinute(day: string, minute: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date, Math.floor(minute / 60), minute % 60).toISOString();
}

function minuteOf(iso: string): number {
  const date = new Date(iso);
  return date.getHours() * 60 + date.getMinutes();
}

function dayTitle(day: string, now: Date): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const at = new Date(year, month - 1, date, 12);
  const label = dayLabel(at, now);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function whenText(iso: string, now: Date): string {
  return `${dayLabel(new Date(iso), now)} ${clock(new Date(iso))}`;
}

const pipelineTone = (status: RoomFrame['pipelines'][number]['status']): Tone => (status === 'failed' ? 'danger' : status === 'running' ? 'info' : 'ok');
const releaseTone = (status: RoomFrame['releases'][number]['status']): Tone =>
  status === 'live' ? 'ok' : status === 'failed' || status === 'pipeline-failed' ? 'danger' : status === 'canceled' ? 'neutral' : 'info';

function Block({ title, kind, children, empty }: { title: string; kind: Kind; children: ReactNode; empty: boolean }): ReactNode {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-md border border-border p-3" aria-label={title}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className={cx('size-2 rounded-full', KIND_DOT[kind])} />
        {title}
      </h3>
      {empty ? <p className="text-caption text-muted-foreground">{m.allQuiet}</p> : <ul className="flex flex-col gap-1.5 text-sm">{children}</ul>}
    </section>
  );
}

/** A Sala como estava: os mesmos blocos, em cinza e só leitura. */
function FrameView({ frame }: { frame: RoomFrame }): ReactNode {
  return (
    <div className="grid gap-3 opacity-90 grayscale md:grid-cols-2" data-time-frame={frame.at} inert>
      <Block title={m.sections.errors} kind="danger" empty={frame.errors.length === 0 && frame.incidents.length === 0}>
        {frame.incidents.map((incident) => (
          <li key={incident.alarm} className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate">{incident.alarm}</span>
            <Pill tone="danger">{m.alert}</Pill>
          </li>
        ))}
        {frame.errors.map((error) => (
          <li key={error.service} className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate">{error.service}</span>
            <Pill tone={error.alert ? 'danger' : 'warn'}>{error.alert ? m.alert : m.errors(error.count)}</Pill>
          </li>
        ))}
      </Block>
      <Block title={m.sections.releases} kind="release" empty={frame.releases.length === 0}>
        {frame.releases.map((release) => (
          <li key={release.name} className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate">{release.name}</span>
            <Pill tone={releaseTone(release.status)}>{m.release(release.status)}</Pill>
          </li>
        ))}
      </Block>
      <Block title={m.sections.pipelines} kind="pipeline" empty={frame.pipelines.length === 0}>
        {frame.pipelines.map((pipeline) => (
          <li key={pipeline.name} className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate">{pipeline.name}</span>
            <Pill tone={pipelineTone(pipeline.status)}>{m.pipeline[pipeline.status]}</Pill>
          </li>
        ))}
      </Block>
      <Block title={m.sections.doing} kind="card" empty={frame.doing.length === 0}>
        {frame.doing.map((task) => (
          <li key={task.title} className="flex min-w-0 items-center justify-between gap-2">
            <span className="truncate">
              {task.card ? <span className="text-muted-foreground">#{task.card} </span> : null}
              {task.title}
            </span>
            <span className="shrink-0 text-caption text-muted-foreground">{m.stage[task.stage]}</span>
          </li>
        ))}
      </Block>
      <p className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground md:col-span-2">
        <span className="flex items-center gap-1.5">
          <Inbox aria-hidden className="size-4" />
          {m.sections.waiting}: {m.waiting(frame.waiting)}
        </span>
        <span className="flex items-center gap-1.5">
          <Bot aria-hidden className="size-4" />
          {m.agents(frame.agents)}
        </span>
      </p>
    </div>
  );
}

export function TimeMachineDialog(): ReactNode {
  const { api, now, close, notify } = useApp();
  const [day, setDay] = useState<string | undefined>(undefined);
  const [data, setData] = useState<TimelineDay | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const sliderId = useId();

  useEffect(() => {
    let live = true;
    api
      .timeMachine(day)
      .then((next) => {
        if (!live) return;
        setData(next);
        // Ao abrir um dia, a régua começa no último retrato dele (no começo do dia, se ainda não há).
        const own = next.frames.filter((frame) => dayOf(frame.at) === next.day);
        setMinute(own.length > 0 ? minuteOf(own.at(-1)!.at) : 0);
      })
      .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)));
    return () => {
      live = false;
    };
  }, [api, day, notify]);

  const footer = (
    <Button variant="primary" icon={<History aria-hidden className="size-4" />} onClick={close} data-autofocus>
      {m.now}
    </Button>
  );

  if (!data || minute === null) {
    return (
      <Modal title={m.title} width="xl" onClose={close} footer={footer}>
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Spinner className="size-4" />
          {m.loading}
        </p>
      </Modal>
    );
  }

  const index = data.days.indexOf(data.day);
  const older = index >= 0 ? data.days[index + 1] : data.days[0];
  const newer = index > 0 ? data.days[index - 1] : undefined;
  const today = data.day === dayOf(now.toISOString());
  // A régua é sempre o dia inteiro (as horas embaixo batem com os pontinhos); hoje, ela não passa de agora.
  const limit = today ? minuteOf(now.toISOString()) : DAY_MINUTES - 1;
  const at = atMinute(data.day, Math.min(minute, limit));
  const frame = frameAt(data.frames, at);

  return (
    <Modal title={m.title} width="xl" onClose={close} footer={footer}>
      <div className="flex flex-col gap-4" data-time-machine={data.day}>
        <p className="text-sm text-muted-foreground">{m.intro}</p>
        {data.days.length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.empty}</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <Button size="sm" variant="ghost" disabled={!older} aria-label={m.previousDay} icon={<ChevronLeft aria-hidden className="size-4" />} onClick={() => older && setDay(older)} />
              <p className="text-sm font-semibold" aria-live="polite">
                {dayTitle(data.day, now)}
              </p>
              <Button size="sm" variant="ghost" disabled={!newer} aria-label={m.nextDay} icon={<ChevronRight aria-hidden className="size-4" />} onClick={() => newer && setDay(newer)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={sliderId} className="sr-only">
                {m.slider}
              </label>
              <div className="relative">
                <input
                  id={sliderId}
                  type="range"
                  min={0}
                  max={DAY_MINUTES - 1}
                  step={5}
                  value={Math.min(minute, limit)}
                  aria-valuetext={clock(new Date(at))}
                  onChange={(event) => setMinute(Math.min(Number(event.target.value), limit))}
                  className="w-full accent-primary"
                  data-time-slider
                />
                <div className="pointer-events-none relative h-3" aria-hidden>
                  {data.marks.map((mark, at) => (
                    <span
                      key={`${mark.at}-${at}`}
                      className={cx('absolute top-0.5 size-2 -translate-x-1/2 rounded-full', KIND_DOT[MARK_KIND[mark.kind]])}
                      style={{ left: `${(minuteOf(mark.at) / DAY_MINUTES) * 100}%` }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex justify-between text-caption text-muted-foreground tabular-nums" aria-hidden>
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>23:59</span>
              </div>
            </div>
            <p className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm font-medium text-muted-foreground" role="status" data-time-banner>
              <History aria-hidden className="size-4" />
              {m.seeing(whenText(at, now))}
            </p>
            {frame ? <FrameView frame={frame} /> : <p className="text-sm text-muted-foreground">{m.nothingYet}</p>}
            <section className="flex flex-col gap-1.5" aria-label={m.marks}>
              <h3 className="text-sm font-semibold">{m.marks}</h3>
              {data.marks.length === 0 ? (
                <p className="text-caption text-muted-foreground">{m.noMarks}</p>
              ) : (
                <ul className="flex flex-wrap gap-1.5">
                  {data.marks.slice(0, 24).map((mark, at) => (
                    <li key={`${mark.at}-${at}`}>
                      <button
                        type="button"
                        className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2 py-1 text-caption hover:bg-muted"
                        onClick={() => setMinute(minuteOf(mark.at))}
                        data-time-mark={mark.kind}
                      >
                        <span aria-hidden className={cx('size-2 rounded-full', KIND_DOT[MARK_KIND[mark.kind]])} />
                        <span className="tabular-nums text-muted-foreground">{clock(new Date(mark.at))}</span>
                        <span className="sr-only">{m.kinds[mark.kind]}:</span>
                        <span className="max-w-64 truncate">{m.mark(mark)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <p className="text-caption text-muted-foreground">{m.kept}</p>
          </>
        )}
      </div>
    </Modal>
  );
}
