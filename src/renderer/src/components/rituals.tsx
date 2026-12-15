import { ChevronLeft, ChevronRight, Copy, Download, Image as ImageIcon, Pause, Play, RotateCcw, Send, Sparkles, TimerReset } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DAILY_SECONDS, dailySummaryText, teamDaily } from '@shared/domain/rituals/team-daily';
import type { DailyPerson } from '@shared/domain/rituals/team-daily';
import { RETRO_METRICS, RETRO_PERIODS, retroText } from '@shared/domain/rituals/retro';
import type { RetroMetric } from '@shared/domain/rituals/retro';
import { cardReleases, deliveryCard, deliveryCardText } from '@shared/domain/rituals/delivery-card';
import type { DeliveryCard } from '@shared/domain/rituals/delivery-card';
import { teamGroupOf } from '@shared/domain/rituals/team-group';
import { Avatar, Button, CancelButton, Field, Modal, Pill, Segmented, Select, TextInput, cx } from '@/components/kit';
import { StatTile } from '@/components/stat-tile';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { downloadFile } from '@/lib/download';
import { t } from '@/textos';

/**
 * "Para o time" (0.50.0): o modo daily na tela compartilhada, a retrospectiva
 * pronta e o cartão de entrega. Tudo em modal; o que vai para o grupo do time
 * no Teams vira um pedido em "Para aprovar" (`postToTeam`).
 */

const r = t.rituals;

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------- postar no grupo do time */

/**
 * "Postar no grupo do time": o post vai para "Para aprovar". Sem grupo
 * escolhido, o botão fica parado e diz por quê.
 */
export function PostToTeamButton({
  origin,
  text,
  image,
  releaseId,
  primary = true,
  size,
}: {
  origin: 'daily' | 'retro' | 'notes' | 'delivery';
  text: () => string;
  image?: () => Promise<string | undefined>;
  releaseId?: string;
  primary?: boolean;
  size?: 'sm';
}): ReactNode {
  const { api, snapshot, notify } = useApp();
  const group = teamGroupOf(snapshot.variables);
  const [busy, setBusy] = useState(false);
  const why = useId();
  async function post(): Promise<void> {
    setBusy(true);
    try {
      const picture = image ? await image() : undefined;
      await api.postToTeam({ origin, text: text(), ...(picture ? { image: picture } : {}), ...(releaseId ? { releaseId } : {}) });
      notify(r.post.queued);
    } catch {
      notify(t.control.approvals.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        variant={primary ? 'primary' : 'secondary'}
        size={size}
        busy={busy}
        disabled={!group}
        aria-describedby={group ? undefined : why}
        icon={<Send aria-hidden className="size-4" />}
        title={group ? r.teamGroup.intro : r.teamGroup.missing}
        onClick={() => void post()}
        data-post-team={origin}
      >
        {group ? `${r.post.toTeam} · ${group.chatName}` : r.post.toTeam}
      </Button>
      {group ? null : (
        <span id={why} className="max-w-72 text-right text-caption text-muted-foreground">
          {r.teamGroup.missing}
        </span>
      )}
    </span>
  );
}

function CopyButton({ text }: { text: () => string }): ReactNode {
  const { notify } = useApp();
  return (
    <Button icon={<Copy aria-hidden className="size-4" />} onClick={() => void copyText(text()).then((ok) => notify(ok ? r.post.copied : r.post.copyFailed))}>
      {r.post.copy}
    </Button>
  );
}

/* ------------------------------------------------------------ modo daily */

const clock = (seconds: number): string => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

function DailyColumn({ title, lines, tone }: { title: string; lines: string[]; tone?: 'danger' }): ReactNode {
  return (
    <section className={cx('flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:p-6 lg:min-h-64', tone === 'danger' && lines.length > 0 && 'border-destructive/60 bg-destructive-soft/40')} aria-label={title}>
      <h3 className={cx('text-sm font-semibold tracking-wide text-muted-foreground uppercase', tone === 'danger' && lines.length > 0 && 'text-destructive')}>{title}</h3>
      {lines.length === 0 ? (
        <p className="text-lg text-muted-foreground sm:text-xl xl:text-2xl">{r.daily.nothing}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {lines.map((line) => (
            <li key={line} className="text-lg leading-snug break-words sm:text-xl xl:text-2xl">
              {line}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * O modo daily: a tela compartilhada passa pessoa por pessoa, com letra
 * grande e 2 minutos para cada uma; no fim, os travados e o resumo para o
 * grupo do time (que espera o "Aprovar").
 */
export function TeamDailyDialog(): ReactNode {
  const { snapshot, now, close } = useApp();
  const d = r.daily;
  const me = snapshot.connections.find((connection) => connection.id === 'azure')?.account?.split('@')[0] ?? '';
  const people = useMemo(() => teamDaily(snapshot, now, me ? me.charAt(0).toUpperCase() + me.slice(1) : d.me), [snapshot, now, me, d.me]);
  const total = people.length;
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(DAILY_SECONDS);
  const [running, setRunning] = useState(true);
  const atEnd = index >= total;
  const person: DailyPerson | undefined = people[index];

  const go = useCallback(
    (to: number) => {
      setIndex(Math.max(0, Math.min(total, to)));
      setLeft(DAILY_SECONDS);
      setRunning(true);
    },
    [total],
  );

  useEffect(() => {
    if (!running || atEnd) return;
    const timer = window.setInterval(() => setLeft((value) => value - 1), 1000);
    return () => window.clearInterval(timer);
  }, [running, atEnd, index]);

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === 'ArrowRight') go(index + 1);
      else if (event.key === 'ArrowLeft') go(index - 1);
      else if (event.key === ' ' && !(target instanceof HTMLButtonElement)) {
        event.preventDefault();
        setRunning((value) => !value);
      } else return;
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, index]);

  const over = left < 0;
  const stuck = people.flatMap((each) => each.stuck.map((line) => ({ who: each.name, line })));

  return (
    <Modal
      title={d.title}
      onClose={close}
      width="full"
      kind="request"
      footer={
        <>
          <span className="mr-auto hidden text-caption text-muted-foreground md:inline">{d.keys}</span>
          <Button icon={<ChevronLeft aria-hidden className="size-4" />} disabled={index === 0} onClick={() => go(index - 1)}>
            {d.prev}
          </Button>
          {atEnd ? (
            <>
              <CopyButton text={() => dailySummaryText(people, now)} />
              <PostToTeamButton origin="daily" text={() => dailySummaryText(people, now)} />
            </>
          ) : (
            <Button variant="primary" onClick={() => go(index + 1)} data-autofocus>
              {index === total - 1 ? d.end : d.next}
              <ChevronRight aria-hidden className="size-4" />
            </Button>
          )}
        </>
      }
    >
      <div className="flex h-full flex-col gap-5" data-team-daily>
        <nav aria-label={d.title} className="flex flex-wrap items-center gap-1.5">
          {people.map((each, at) => (
            <button
              key={each.key}
              type="button"
              aria-current={at === index ? 'step' : undefined}
              onClick={() => go(at)}
              className={cx(
                'rounded-full border px-3 py-1 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                at === index ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                each.stuck.length > 0 && at !== index && 'border-destructive/60',
              )}
            >
              {each.mine ? d.me : each.name}
            </button>
          ))}
          <button
            type="button"
            aria-current={atEnd ? 'step' : undefined}
            onClick={() => go(total)}
            className={cx('rounded-full border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', atEnd ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted')}
          >
            {d.stuckTitle}
          </button>
        </nav>

        {!snapshot.team ? <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">{d.noTeam}</p> : null}

        {person && !atEnd ? (
          <>
            <header className="flex flex-wrap items-center gap-4">
              <Avatar name={person.name} />
              <div className="min-w-0 flex-1">
                <p className="text-caption text-muted-foreground">{d.of(index + 1, total)}</p>
                <h3 className="font-heading text-3xl font-semibold break-words sm:text-4xl">{person.mine ? d.me : person.name}</h3>
              </div>
              <div className="flex flex-col items-end gap-1" role="timer" aria-live="off" aria-label={clock(left)}>
                <span className={cx('font-heading text-5xl font-semibold tabular-nums', over ? 'text-destructive' : left <= 20 ? 'text-warning' : 'text-foreground')}>{over ? `+${clock(-left)}` : clock(left)}</span>
                {over ? <span className="text-caption text-destructive">{d.overTime}</span> : null}
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" icon={running ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />} onClick={() => setRunning((value) => !value)}>
                    {running ? d.pause : d.resume}
                  </Button>
                  <Button size="sm" variant="ghost" icon={<TimerReset aria-hidden className="size-4" />} onClick={() => setLeft(DAILY_SECONDS)}>
                    {d.restart}
                  </Button>
                </span>
              </div>
            </header>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className={cx('h-full rounded-full transition-[width] duration-1000 ease-linear', over ? 'bg-destructive' : 'bg-primary')} style={{ width: `${Math.min(100, Math.max(0, ((DAILY_SECONDS - left) / DAILY_SECONDS) * 100))}%` }} />
            </div>
            <div className="grid flex-1 content-start gap-4 lg:grid-cols-3">
              <DailyColumn title={d.yesterday} lines={person.yesterday} />
              <DailyColumn title={d.today} lines={person.today} />
              <DailyColumn title={d.stuck} lines={person.stuck} tone="danger" />
            </div>
          </>
        ) : (
          <section aria-label={d.stuckTitle} className="flex flex-col gap-3">
            <h3 className="font-heading text-3xl font-semibold">{d.stuckTitle}</h3>
            {stuck.length === 0 ? (
              <p className="text-xl text-muted-foreground">{d.noStuck}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {stuck.map((each) => (
                  <li key={`${each.who}:${each.line}`} className="flex flex-wrap items-baseline gap-x-3 rounded-lg border border-destructive/50 bg-destructive-soft/30 px-4 py-3 text-lg">
                    <span className="font-semibold">{each.who}</span>
                    <span className="min-w-0 break-words">{each.line}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ retrospectiva */

export function RetroDialog(): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const v = r.retro;
  const saved = snapshot.retro?.last;
  const [days, setDays] = useState<string>(String(saved?.days ?? 14));
  const [busy, setBusy] = useState<'make' | 'ai' | 'agree' | null>(null);
  const [agreement, setAgreement] = useState('');
  const [metric, setMetric] = useState<RetroMetric>('review-wait');
  const agreementId = useId();
  const metricId = useId();
  const retro = saved;

  async function make(ai: boolean): Promise<void> {
    setBusy(ai ? 'ai' : 'make');
    try {
      const made = await api.makeRetro(Number(days), { ai });
      if (ai && made.by !== 'ai') notify(v.noAi);
    } catch {
      notify(t.control.approvals.failed);
    } finally {
      setBusy(null);
    }
  }

  // Abrir sem retro guardada (ou com outra duração) já monta a de agora, pela regra.
  useEffect(() => {
    if (!saved) void make(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const n = retro?.numbers;
  return (
    <Modal
      title={v.title}
      onClose={close}
      width="lg"
      kind="card"
      footer={
        <>
          <CancelButton />
          {retro ? (
            <>
              <CopyButton text={() => retroText(retro)} />
              <PostToTeamButton origin="retro" text={() => retroText(retro)} />
            </>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4" data-retro>
        <p className="text-sm text-muted-foreground">{v.intro}</p>
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/40 p-3">
          <Segmented size="sm" label={v.periodLabel} value={days} onChange={setDays} options={RETRO_PERIODS.map((value) => ({ value: String(value), label: v.period(value) }))} />
          <Button className="ml-auto" variant={retro ? 'secondary' : 'primary'} busy={busy === 'make'} icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => void make(false)}>
            {busy === 'make' ? v.making : retro ? v.remake : v.make}
          </Button>
        </div>
        {retro && n ? (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label={v.closed} value={n.closed} hint={v.closedDiff(n.closedBefore)} />
              <StatTile label={v.reviewWait} value={v.reviewWaitValue(n.reviewWait)} tone={n.reviewWait >= 2 ? 'warn' : undefined} />
              <StatTile label={v.reworks} value={n.reworks} tone={n.reworks > 0 ? 'warn' : undefined} />
              <StatTile label={v.production} value={n.incidents + n.troubled} tone={n.incidents + n.troubled > 0 ? 'danger' : undefined} />
            </div>
            {retro.previous ? (
              <section className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-4 py-3" aria-label={v.previousTitle}>
                <span className="text-sm font-semibold">{v.previousTitle}</span>
                <Pill tone={retro.previous.better === true ? 'ok' : retro.previous.better === false ? 'danger' : 'neutral'}>{v.better[String(retro.previous.better) as 'true' | 'false' | 'null']}</Pill>
                <p className="w-full text-sm text-muted-foreground">{v.previous(retro.previous.agreement.text, v.metric[retro.previous.agreement.metric], retro.previous.agreement.value, retro.previous.now)}</p>
              </section>
            ) : null}
            <section className="flex flex-col gap-2" aria-label={v.forTalk}>
              <header className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">{v.forTalk}</h3>
                <Button size="sm" variant="ghost" className="ml-auto" busy={busy === 'ai'} disabled={!snapshot.features.ai} title={snapshot.features.ai ? undefined : v.noAi} icon={<Sparkles aria-hidden className="size-4" />} onClick={() => void make(true)}>
                  {busy === 'ai' ? v.rewriting : v.rewrite}
                </Button>
              </header>
              <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
                {retro.questions.map((question) => (
                  <li key={question} className="break-words">
                    {question}
                  </li>
                ))}
              </ol>
              <p className="text-caption text-muted-foreground">{retro.by === 'ai' ? v.byAi : v.byRules}</p>
            </section>
            <section className="flex flex-col gap-2 rounded-lg border border-border p-3" aria-labelledby={`${agreementId}-title`}>
              <h3 id={`${agreementId}-title`} className="text-sm font-semibold">
                {v.agreementTitle}
              </h3>
              <p className="text-caption text-muted-foreground">{v.agreementHint}</p>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1 basis-56">
                  <Field label={v.agreementLabel} htmlFor={agreementId}>
                    <TextInput id={agreementId} value={agreement} placeholder={v.agreementPlaceholder} maxLength={200} onChange={(event) => setAgreement(event.target.value)} />
                  </Field>
                </div>
                <div className="min-w-56 flex-1 basis-56 sm:flex-none">
                  <Field label={v.metricLabel} htmlFor={metricId}>
                    <Select id={metricId} value={metric} onChange={(event) => setMetric(event.target.value as RetroMetric)}>
                      {RETRO_METRICS.map((each) => (
                        <option key={each} value={each}>
                          {v.metric[each]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button
                  busy={busy === 'agree'}
                  disabled={!agreement.trim()}
                  onClick={() => {
                    setBusy('agree');
                    void api
                      .saveRetroAgreement({ text: agreement, metric })
                      .then(() => {
                        notify(v.agreementSaved);
                        setAgreement('');
                      })
                      .finally(() => setBusy(null));
                  }}
                >
                  {v.saveAgreement}
                </Button>
              </div>
              {snapshot.retro?.agreement ? <p className="text-caption text-muted-foreground">{`“${snapshot.retro.agreement.text}” · ${v.metric[snapshot.retro.agreement.metric]}`}</p> : null}
            </section>
          </>
        ) : busy === 'make' ? (
          <p className="text-sm text-muted-foreground">{v.making}</p>
        ) : null}
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------- cartão de entrega */

const CARD_W = 1200;
const CARD_H = 675;

/** Quebra o texto em linhas que cabem na largura. */
function wrap(context: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
      if (lines.length === max) break;
    } else line = next;
  }
  if (lines.length < max && line) lines.push(line);
  if (lines.length === max && words.join(' ').length > lines.join(' ').length) lines[max - 1] = `${lines[max - 1]!.replace(/\s+\S*$/, '')}…`;
  return lines;
}

/** Desenha o cartão numa imagem PNG (no próprio computador) e devolve o base64, sem o prefixo. */
export function drawDeliveryCard(card: DeliveryCard): { canvas: HTMLCanvasElement; base64: string } | null {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const c = r.card;
  const font = (size: number, weight = 600): string => `${weight} ${size}px "Geist Variable", system-ui, sans-serif`;
  const gradient = context.createLinearGradient(0, 0, CARD_W, CARD_H);
  gradient.addColorStop(0, '#3b2370');
  gradient.addColorStop(1, '#14365f');
  context.fillStyle = gradient;
  context.fillRect(0, 0, CARD_W, CARD_H);
  context.fillStyle = 'rgba(255,255,255,0.06)';
  context.beginPath();
  context.arc(CARD_W - 120, 90, 220, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = 'rgba(255,255,255,0.75)';
  context.font = font(28, 500);
  context.fillText(`${c.deliveredOn(card.liveAt)}${card.system ? ` · ${card.system}` : ''}`, 72, 96);
  context.fillStyle = '#ffffff';
  context.font = font(58, 700);
  let y = 180;
  for (const line of wrap(context, card.headline, CARD_W - 144, 2)) {
    context.fillText(line, 72, y);
    y += 70;
  }
  context.font = font(28, 500);
  context.fillStyle = 'rgba(255,255,255,0.9)';
  y += 6;
  for (const line of card.lines.slice(0, 3)) {
    for (const part of wrap(context, `• ${line}`, CARD_W - 144, 1)) {
      context.fillText(part, 72, y);
      y += 42;
    }
  }
  const stats: Array<[number, string]> = [
    [card.changes, c.changes(card.changes)],
    [card.askedBy, c.askedBy(card.askedBy)],
    ...(card.errors === undefined ? [] : ([[card.errors, c.errors(card.errors)]] as Array<[number, string]>)),
  ];
  let x = 72;
  for (const [value, label] of stats) {
    context.fillStyle = '#ffffff';
    context.font = font(64, 700);
    context.fillText(String(value), x, CARD_H - 92);
    context.fillStyle = 'rgba(255,255,255,0.75)';
    context.font = font(24, 500);
    context.fillText(label, x, CARD_H - 54);
    x += Math.max(220, context.measureText(label).width + 80);
  }
  context.fillStyle = 'rgba(255,255,255,0.55)';
  context.font = font(22, 600);
  context.textAlign = 'right';
  context.fillText('Maestro', CARD_W - 72, CARD_H - 54);
  const base64 = canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  return { canvas, base64 };
}

/** O cartão como a tela mostra (o mesmo desenho da imagem, em HTML, para ler e para o leitor de tela). */
function CardPreview({ card }: { card: DeliveryCard }): ReactNode {
  const c = r.card;
  return (
    <figure className="flex aspect-[16/9] w-full flex-col justify-between overflow-hidden rounded-xl bg-[linear-gradient(140deg,#3b2370,#14365f)] p-5 text-[#fff] shadow-md sm:p-8" aria-label={c.title} data-delivery-card>
      <div className="flex flex-col gap-2">
        <p className="text-xs text-[#ffffffbf] sm:text-sm">
          {c.deliveredOn(card.liveAt)}
          {card.system ? ` · ${card.system}` : ''}
        </p>
        <p className="font-heading text-xl leading-tight font-bold sm:text-3xl">{card.headline}</p>
        <ul className="hidden flex-col gap-0.5 text-sm text-[#ffffffe6] sm:flex">
          {card.lines.slice(0, 3).map((line) => (
            <li key={line} className="truncate">
              • {line}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex items-end gap-6 sm:gap-10">
        <Stat value={card.changes} label={c.changes(card.changes)} />
        <Stat value={card.askedBy} label={c.askedBy(card.askedBy)} />
        {card.errors === undefined ? null : <Stat value={card.errors} label={c.errors(card.errors)} />}
        <span className="ml-auto text-xs font-semibold text-[#ffffff8c]">Maestro</span>
      </div>
    </figure>
  );
}

function Stat({ value, label }: { value: number; label: string }): ReactNode {
  return (
    <span className="flex flex-col">
      <span className="font-heading text-2xl font-bold tabular-nums sm:text-4xl">{value}</span>
      <span className="text-xs text-[#ffffffbf] sm:text-sm">{label}</span>
    </span>
  );
}

export function DeliveryCardDialog({ releaseId }: { releaseId?: string }): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const c = r.card;
  const releases = useMemo(() => cardReleases(snapshot, now), [snapshot, now]);
  const [picked, setPicked] = useState(releaseId && releases.some((each) => each.id === releaseId) ? releaseId : releases[0]?.id);
  const release = releases.find((each) => each.id === picked);
  const card = release ? deliveryCard(snapshot, release) : null;
  const pickId = useId();

  async function copyImage(): Promise<void> {
    if (!card || !release) return;
    const drawn = drawDeliveryCard(card);
    try {
      if (!drawn || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('no clipboard');
      const blob = await new Promise<Blob | null>((resolve) => drawn.canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no image');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      notify(c.imageCopied);
      void api.didThis('delivery-card', release.id);
    } catch {
      notify(c.imageFailed);
    }
  }

  function download(): void {
    if (!card || !release) return;
    const drawn = drawDeliveryCard(card);
    if (!drawn) return;
    const bytes = Uint8Array.from(atob(drawn.base64), (char) => char.charCodeAt(0));
    downloadFile(c.fileName(release.name), [bytes], 'image/png');
    void api.didThis('delivery-card', release.id);
  }

  return (
    <Modal
      title={c.title}
      onClose={close}
      width="lg"
      kind="release"
      footer={
        <>
          <CancelButton />
          {card && release ? (
            <>
              <Button icon={<Download aria-hidden className="size-4" />} onClick={download}>
                {c.download}
              </Button>
              <Button icon={<ImageIcon aria-hidden className="size-4" />} onClick={() => void copyImage()}>
                {c.copyImage}
              </Button>
              <PostToTeamButton origin="delivery" releaseId={release.id} text={() => deliveryCardText(snapshot, release)} image={async () => drawDeliveryCard(card)?.base64} />
            </>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          {c.intro}
          <HelpTip topic="approvals" />
        </p>
        {releases.length === 0 || !card ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">{c.none}</p>
        ) : (
          <>
            {releases.length > 1 ? (
              <Field label={c.pick} htmlFor={pickId}>
                <Select id={pickId} value={picked} onChange={(event) => setPicked(event.target.value)}>
                  {releases.map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <CardPreview card={card} />
          </>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------- Ajustes › Teams › time */

/** Em Ajustes › Conexões › Teams: o grupo do time, onde a daily, a retro, as notas e o cartão são postados (com aprovação). */
export function TeamGroupSettings(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const id = useId();
  const g = r.teamGroup;
  const chosen = teamGroupOf(snapshot.variables);
  const [groups, setGroups] = useState<Array<{ id: string; name: string; members: number }> | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const s = t.homologGroup.settings;

  async function load(): Promise<void> {
    setLoading(true);
    setProblem(null);
    try {
      setGroups(await api.homologGroups());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }

  async function choose(value: string): Promise<void> {
    if (!value) {
      await api.setVariable('TEAMS_TIME_GRUPO', null);
      await api.setVariable('TEAMS_TIME_NOME', null);
      notify(g.cleared);
      return;
    }
    const group = groups?.find((each) => each.id === value);
    await api.setVariable('TEAMS_TIME_GRUPO', value);
    await api.setVariable('TEAMS_TIME_NOME', group?.name ?? null);
    notify(g.saved);
  }

  const options = [...(groups ?? [])];
  if (chosen && !options.some((each) => each.id === chosen.chatId)) options.unshift({ id: chosen.chatId, name: chosen.chatName, members: 0 });

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 border-t border-border/70 pt-3" data-testid="team-group-settings">
      <h3 id={`${id}-title`} className="font-semibold">
        {g.title}
      </h3>
      <p>{g.intro}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <Field label={g.title} htmlFor={id}>
            <Select id={id} value={chosen?.chatId ?? ''} onChange={(event) => void choose(event.target.value)}>
              <option value="">{g.none}</option>
              {options.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.members > 0 ? `${group.name} (${s.members(group.members)})` : group.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button size="sm" busy={loading} onClick={() => void load()}>
          {loading ? s.loading : s.load}
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-destructive">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
