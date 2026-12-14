import { Bell, ChevronRight, CircleCheck, Clock3, Compass, CornerDownLeft, MessageSquareText, Moon, RotateCcw, Search, Sparkles, Sun, Sunrise, Undo2, X } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { nowQueue, withoutSkipped } from '@shared/domain/control/now-queue';
import type { NowItem } from '@shared/domain/control/now-queue';
import { DAY_MOMENTS } from '@shared/domain/control/moment';
import type { DayMoment } from '@shared/domain/control/moment';
import { followsDay, setFollowDay } from '@shared/domain/control/layout';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { parseCommand } from '@shared/domain/control/command';
import type { CommandReading } from '@shared/domain/control/command';
import { looksLikeQuestion } from '@shared/domain/control/history';
import { routeOptionsOf } from '@shared/domain/tasks/route';
import { suggestNext } from '@shared/domain/tasks/next';
import { tasksCheckedOut } from '@shared/domain/delivery/branches';
import { freeMinutes } from '@shared/domain/calendar/calendar';
import { taskRoute } from '@shared/contracts/routes';
import { whyText } from '@shared/presentation/format/next';
import { Button, Panel, ToneIcon, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { HelpTip } from '@/components/help';
import { NextStep } from '@/components/next-step';
import { RouteTrail } from '@/components/journey';
import { useNeedLine, useNeedsMe } from '@/components/needs-me';
import { useNow } from '@/components/now';
import { useToggleFocus, useFocusMode } from '@/components/focus-mode';
import { useApp, useDayLog, useStartTask } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { ProductionIncidents } from '@/components/production-incidents';
import { isBlockHidden } from '@shared/domain/settings/functions';
import { useRoomLayout } from '@/lib/room-layout';
import { useDayMoment, useOpenedBlocks, useSkippedNow } from '@/lib/room-day';
import { commandHow, commandLabel, useObey } from '@/lib/room-command';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * A Sala mais simples (0.30.0): o cartão "Agora" no alto, a linha do momento
 * do dia, as linhas "Tudo certo" e "Para depois" no pé, e a caixa "Peça ao
 * Maestro". As regras moram em `domain/control/{now-queue,calm,moment,command}`.
 */

const s = t.sala;
/** Quantas das próximas aparecem embaixo do "Agora". */
export const NEXT_SHOWN = 3;

const TONE: Record<NowItem['tone'], Tone> = { danger: 'danger', warn: 'warn', info: 'info' };

/** O momento do dia que a Sala usa: o que a pessoa está vendo, ou nenhum quando a Sala fica sempre igual. */
export function useRoomMoment(): DayMoment | undefined {
  const [layout] = useRoomLayout();
  const moment = useDayMoment();
  return followsDay(layout) ? moment.shown : undefined;
}

/** A fila do "Agora", com a sugestão de "Por onde começo?" do mesmo jeito que o resto do app calcula. */
function useNowQueue(): NowItem[] {
  const { snapshot, now, features } = useApp();
  const needs = useNeedsMe();
  const { task: current } = useNow();
  const moment = useRoomMoment();
  return useMemo(() => {
    const checkedOut = tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch));
    const free = freeMinutes(snapshot, now);
    const suggestion = current ? null : suggestNext(snapshot, now, { checkedOut, ...(free === undefined ? {} : { freeMinutes: free }) });
    return nowQueue(snapshot, { needs, now, ...(moment ? { moment } : {}), ...(current ? { current } : {}), routeOptions: routeOptionsOf(features), suggestion });
  }, [snapshot, now, features, needs, current, moment]);
}

/* ---------------------------------------------------------------- um item */

interface ItemView {
  kind: string;
  title: ReactNode;
  plainTitle: string;
  detail?: ReactNode;
  /** Os botões que resolvem. */
  actions: ReactNode;
}

interface ViewProps<K extends NowItem['kind']> {
  item: Extract<NowItem, { kind: K }>;
  big: boolean;
  onLater?: () => void;
}

function NeedView({ item, big, onLater }: ViewProps<'need'>): ReactNode {
  const { notify } = useApp();
  const line = useNeedLine(item.need);
  const [busy, setBusy] = useState(false);
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: t.needsMe.kind[item.need.kind],
        title: line.title,
        plainTitle: line.title,
        detail: line.detail,
        actions: (
          <Button
            size={big ? undefined : 'sm'}
            variant={big ? 'primary' : undefined}
            busy={busy}
            aria-label={`${line.action}: ${line.title}`}
            onClick={(event) => {
              const from = event.currentTarget;
              setBusy(true);
              Promise.resolve(line.run(from))
                .then(() => item.need.kind === 'approve' && !line.opensDialog && notify(t.control.approvals.done))
                .catch(() => notify(t.control.approvals.failed))
                .finally(() => setBusy(false));
            }}
          >
            {line.action}
          </Button>
        ),
      }}
    />
  );
}

const taskTitle = (task: { cardId?: number; title: string }): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);

function TaskView({ item, big, onLater }: ViewProps<'task'>): ReactNode {
  const { now } = useApp();
  const title = taskTitle(item.task);
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: s.now.kind.task,
        title: (
          <a href={hrefFor(taskRoute(item.task))} className="hover:underline">
            {title}
          </a>
        ),
        plainTitle: title,
        detail: <RouteTrail task={item.task} now={now} />,
        actions: <NextStep task={item.task} action={item.action} compact={!big} />,
      }}
    />
  );
}

function SuggestView({ item, big, onLater }: ViewProps<'suggest'>): ReactNode {
  const { now } = useApp();
  const start = useStartTask();
  const title = taskTitle(item.task);
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: s.now.kind.suggest,
        title: (
          <a href={hrefFor(taskRoute(item.task))} className="hover:underline">
            {title}
          </a>
        ),
        plainTitle: title,
        detail: whyText(item.suggestion.reasons, now),
        actions: (
          <Button size={big ? undefined : 'sm'} variant={big ? 'primary' : undefined} icon={<Compass aria-hidden className="size-4" />} aria-label={`${s.now.suggest.action}: ${title}`} onClick={() => start(item.task)}>
            {s.now.suggest.action}
          </Button>
        ),
      }}
    />
  );
}

function DailyView({ item, big, onLater }: ViewProps<'daily'>): ReactNode {
  const { open } = useApp();
  const { skip } = useSkippedNow();
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: s.now.kind.daily,
        title: s.now.daily.title,
        plainTitle: s.now.daily.title,
        detail: s.now.daily.why,
        actions: (
          <Button
            size={big ? undefined : 'sm'}
            variant={big ? 'primary' : undefined}
            icon={<MessageSquareText aria-hidden className="size-4" />}
            onClick={() => {
              // Abrir a daily resolve o item de hoje.
              skip(item.id);
              open({ kind: 'daily' });
            }}
          >
            {s.now.daily.action}
          </Button>
        ),
      }}
    />
  );
}

function LogDayView({ item, big, onLater }: ViewProps<'log-day'>): ReactNode {
  const dayLog = useDayLog();
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: s.now.kind['log-day'],
        title: s.now.logDay.title,
        plainTitle: s.now.logDay.title,
        detail: s.now.logDay.why,
        actions: (
          <Button size={big ? undefined : 'sm'} variant={big ? 'primary' : undefined} icon={<Moon aria-hidden className="size-4" />} onClick={dayLog}>
            {s.now.logDay.action}
          </Button>
        ),
      }}
    />
  );
}

/** Quantos trabalhos parados a linha nomeia; o resto vira "e mais N". */
const RESUME_NAMED = 3;

/**
 * "N trabalhos pararam quando o app fechou": Retomar começa todos de novo, com
 * o que tinha sido pedido; Deixar assim tira a linha (o que já foi feito fica
 * na tarefa).
 */
function ResumeView({ item, big, onLater }: ViewProps<'resume'>): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState<'resume' | 'leave' | null>(null);
  const r = t.resume.now;
  const title = r.title(item.work.length);
  const named = item.work.slice(0, RESUME_NAMED);
  const more = item.work.length - named.length;
  async function act(which: 'resume' | 'leave'): Promise<void> {
    setBusy(which);
    try {
      if (which === 'resume') {
        const count = await api.resumeInterrupted();
        notify(count > 0 ? r.resumed(count) : r.failed);
      } else {
        await api.leaveInterrupted();
        notify(r.left);
      }
    } catch {
      notify(r.failed);
    } finally {
      setBusy(null);
    }
  }
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: r.kind,
        title,
        plainTitle: title,
        detail: (
          <ul className="flex flex-col gap-0.5" aria-label={title}>
            {named.map((each) => {
              const task = snapshot.tasks.find((candidate) => candidate.id === each.taskId);
              return (
                <li key={`${each.taskId}:${each.kind}`} className="min-w-0 break-words">
                  <span className="font-medium text-foreground">{t.resume.kind[each.kind]}</span>
                  {task ? (
                    <>
                      {' · '}
                      <a href={hrefFor(taskRoute(task))} className="hover:underline">
                        {taskTitle(task)}
                      </a>
                    </>
                  ) : null}
                </li>
              );
            })}
            {more > 0 ? <li>{t.resume.now.more(more)}</li> : null}
          </ul>
        ),
        actions: (
          <>
            <Button size={big ? undefined : 'sm'} variant={big ? 'primary' : undefined} busy={busy === 'resume'} disabled={busy !== null} icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => void act('resume')}>
              {r.resumeAll(item.work.length)}
            </Button>
            {big ? (
              <Button variant="ghost" busy={busy === 'leave'} disabled={busy !== null} onClick={() => void act('leave')}>
                {r.leave}
              </Button>
            ) : null}
          </>
        ),
      }}
    />
  );
}

/** Um item da fila: grande na frente, numa linha entre as próximas. */
function NowItemView({ item, big, onLater }: { item: NowItem; big: boolean; onLater?: () => void }): ReactNode {
  switch (item.kind) {
    case 'need':
      return <NeedView item={item} big={big} onLater={onLater} />;
    case 'task':
      return <TaskView item={item} big={big} onLater={onLater} />;
    case 'suggest':
      return <SuggestView item={item} big={big} onLater={onLater} />;
    case 'daily':
      return <DailyView item={item} big={big} onLater={onLater} />;
    case 'log-day':
      return <LogDayView item={item} big={big} onLater={onLater} />;
    case 'resume':
      return <ResumeView item={item} big={big} onLater={onLater} />;
  }
}

function ItemIcon({ item }: { item: NowItem }): ReactNode {
  if (item.kind === 'daily') return <Sunrise aria-hidden className="size-5 shrink-0 text-kind-card" />;
  if (item.kind === 'log-day') return <Moon aria-hidden className="size-5 shrink-0 text-kind-request" />;
  if (item.kind === 'resume') return <RotateCcw aria-hidden className="size-5 shrink-0 text-warning" />;
  if (item.kind === 'task' || item.kind === 'suggest') return <Sparkles aria-hidden className="size-5 shrink-0 text-kind-card" />;
  return <ToneIcon tone={TONE[item.tone]} className="size-5 shrink-0" />;
}

function ItemLayout({ item, big, view, onLater }: { item: NowItem; big: boolean; view: ItemView; onLater?: (() => void) | undefined }): ReactNode {
  if (big) {
    // O item da frente, grande: o tipo, o que é, por quê, e o botão que resolve.
    return (
      <div className="flex flex-col gap-3" data-now-item={item.kind}>
        <div className="flex items-start gap-3">
          <ItemIcon item={item} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-caption font-medium text-muted-foreground">{view.kind}</span>
            <p className="font-heading text-lg leading-snug font-semibold break-words">{view.title}</p>
            {view.detail ? <div className="text-sm text-muted-foreground">{view.detail}</div> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pl-8 max-sm:pl-0 [&_button]:h-10 [&_button]:px-5">
          {view.actions}
          {onLater ? (
            <Button variant="ghost" icon={<Clock3 aria-hidden className="size-4" />} title={s.now.laterHint} aria-label={`${s.now.later}: ${view.plainTitle}`} onClick={onLater}>
              {s.now.later}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  // Uma das próximas, numa linha.
  return (
    <li className="flex items-start gap-3 px-4 py-2" data-now-next={item.kind}>
      <span className="mt-0.5">
        <ItemIcon item={item} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-caption font-medium text-muted-foreground">{view.kind}</span>
        <span className="text-sm font-medium break-words">{view.title}</span>
      </span>
      <span className="flex shrink-0 flex-wrap justify-end gap-1.5">{view.actions}</span>
    </li>
  );
}

/**
 * "Agora": a coisa mais importante do momento, grande, com o botão que resolve;
 * embaixo, as próximas da fila e o caminho para a caixa inteira. Ocupa o lugar
 * do bloco "Precisa de mim" (o mesmo nome na Sala do meu jeito e nas Funções).
 */
export function NowCard(): ReactNode {
  const { open } = useApp();
  const queue = useNowQueue();
  const needs = useNeedsMe();
  const { skipped, skip, restore } = useSkippedNow();
  const { on: focusing } = useFocusMode();
  const toggleFocus = useToggleFocus();
  const id = useId();
  const ahead = withoutSkipped(queue, skipped);
  const front = ahead[0];
  const next = ahead.slice(1, 1 + NEXT_SHOWN);
  const putAside = queue.length - ahead.length;
  const [said, setSaid] = useState('');
  const incidentsShown = !isBlockHidden('incidents', useHiddenFunctions());

  return (
    <Panel aria-labelledby={id} data-tour="needsMe" className="gap-0 overflow-hidden border-primary/50 py-0 shadow-sm">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 pt-3 pb-2">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Sparkles aria-hidden className="size-3.5" />
            {s.now.title}
          </h2>
          <HelpTip topic="needsMe" />
        </span>
        {front ? <span className="text-caption text-muted-foreground tabular-nums">{s.now.position(1, ahead.length)}</span> : null}
        <Button size="sm" variant="ghost" className="ml-auto" icon={<Bell aria-hidden className="size-4" />} onClick={() => open({ kind: 'alerts', tab: 'needs' })}>
          {needs.length > 0 ? s.now.seeAll(needs.length) : s.now.openBox}
          <ChevronRight aria-hidden className="size-3.5" />
        </Button>
      </header>
      {/* Os erros em produção moram aqui: são o que há de mais urgente, e assim o mesmo problema não aparece em dois blocos. */}
      {incidentsShown ? <ProductionIncidents inNow /> : null}
      <div className="border-t border-border bg-primary/[0.04] px-4 py-4">
        {front ? (
          <NowItemView
            key={front.id}
            item={front}
            big
            onLater={() => {
              skip(front.id);
              setSaid(s.now.laterDone);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-3" aria-live="polite">
            <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
            <div className="min-w-0 flex-1">
              <p className="font-heading text-base font-semibold">{s.now.empty}</p>
              {focusing ? null : <p className="text-sm text-muted-foreground">{s.now.emptyHint}</p>}
            </div>
            {focusing ? null : (
              <Button icon={<Sun aria-hidden className="size-4" />} onClick={toggleFocus}>
                {t.focusMode.start}
              </Button>
            )}
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </div>
      {next.length > 0 ? (
        <section aria-label={s.now.next} className="border-t border-border">
          <h3 className="px-4 pt-2.5 text-caption font-semibold text-muted-foreground">{s.now.next}</h3>
          <ul className="divide-y divide-border">
            {next.map((item) => (
              <NowItemView key={item.id} item={item} big={false} />
            ))}
          </ul>
        </section>
      ) : null}
      {putAside > 0 ? (
        <div className="border-t border-border px-4 py-2">
          <Button size="sm" variant="ghost" icon={<Undo2 aria-hidden className="size-3.5" />} onClick={restore}>
            {s.now.restore(putAside)}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

/* ---------------------------------------------------- o momento do dia */

const MOMENT_ICON: Record<DayMoment, typeof Sun> = { morning: Sunrise, day: Sun, evening: Moon };

/**
 * A linha do momento do dia, logo abaixo das ações: diz em que momento a Sala
 * está e o que subiu por causa dele, deixa espiar os outros momentos e
 * desligar. Assim a Sala nunca muda sem dizer por quê.
 */
export function MomentBar(): ReactNode {
  const { notify } = useApp();
  const [layout, change] = useRoomLayout();
  const moment = useDayMoment();
  if (!followsDay(layout)) return null;
  const Icon = MOMENT_ICON[moment.shown];
  return (
    <div data-moment={moment.shown} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <span className="flex min-w-[min(100%,18rem)] flex-1 items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0 text-primary" />
        <span className="min-w-0">
          <strong className="font-semibold">{s.moment.names[moment.shown]}</strong>
          <span className="text-muted-foreground"> · {moment.previewing ? s.moment.seeing(s.moment.names[moment.shown]) : s.moment.why[moment.shown]}</span>
          {moment.previewing ? <span className="text-muted-foreground"> {s.moment.why[moment.shown]}</span> : null}
        </span>
      </span>
      <div role="group" aria-label={s.moment.label} className="flex flex-wrap items-center gap-1">
        {DAY_MOMENTS.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={moment.shown === each}
            onClick={() => moment.setPreview(each === moment.real ? null : each)}
            className={cx(
              'inline-flex h-7 min-w-6 cursor-pointer items-center gap-1 rounded-md px-2 text-caption font-medium',
              moment.shown === each ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {s.moment.names[each]}
          </button>
        ))}
      </div>
      {moment.previewing ? (
        <Button size="sm" variant="ghost" onClick={() => moment.setPreview(null)}>
          {s.moment.backToNow}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            change((current) => setFollowDay(current, false));
            notify(s.moment.offDone);
          }}
        >
          {s.moment.off}
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------ Tudo certo e Para depois */

/**
 * O pé da Sala calma: os blocos sem nada a dizer ("Tudo certo") e os de outra
 * hora do dia ("Para depois"), cada um um botão que abre o bloco agora.
 */
export function CalmLines({ calm, later }: { calm: readonly RoomBlockId[]; later: ReadonlyArray<{ block: RoomBlockId; back: DayMoment }> }): ReactNode {
  const [, openBlock] = useOpenedBlocks();
  if (calm.length === 0 && later.length === 0) return null;
  const name = (block: RoomBlockId): string => t.roomLayout.block[block].split(' · ')[0]!;
  const chip = 'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-caption font-medium hover:border-border-strong hover:bg-muted';
  return (
    <section aria-label={s.calm.label} data-calm-lines className="flex flex-col gap-2 rounded-lg border border-dashed border-border-strong bg-card/40 px-4 py-3">
      {calm.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-success" title={s.calm.allGoodHint}>
            <CircleCheck aria-hidden className="size-4" />
            {s.calm.allGood}
          </span>
          <ul className="flex flex-wrap gap-1.5">
            {calm.map((block) => (
              <li key={block}>
                <button type="button" className={chip} aria-label={s.calm.show(name(block))} onClick={() => openBlock(block)}>
                  {name(block)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {later.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground" title={s.calm.laterHint}>
            <Clock3 aria-hidden className="size-4" />
            {s.calm.later}
          </span>
          <ul className="flex flex-wrap gap-1.5">
            {later.map(({ block, back }) => (
              <li key={block}>
                <button type="button" className={chip} aria-label={`${s.calm.show(name(block))} · ${s.calm.back[back]}`} onClick={() => openBlock(block)}>
                  {name(block)}
                  <span className="text-muted-foreground">· {s.calm.back[back]}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <Button size="sm" variant="ghost" onClick={() => openBlock('all', [...calm, ...later.map((each) => each.block)])}>
          {s.calm.showAll}
        </Button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------ Peça ao Maestro */

/**
 * "Peça ao Maestro": uma caixa no alto da Sala onde a pessoa escreve o que quer
 * ("sobe o #4521 para homologação", "foco 30 min") e o Maestro mostra o que vai
 * fazer antes de fazer. O que não é pedido vira busca (ou pergunta ao
 * histórico), no Ctrl K, já digitado.
 */
export function AskBox({ className }: { className?: string }): ReactNode {
  const { api, snapshot, now, open } = useApp();
  const obey = useObey();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  // O que o Copilot leu, preso ao texto que ele leu: mudou o texto, vale de novo a regra fixa.
  const [reading, setReading] = useState<{ text: string; result: CommandReading | null } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const typed = text.trim();
  const byRule = useMemo(() => parseCommand(text, snapshot, now), [text, snapshot, now]);
  const read = reading && reading.text === typed ? reading : null;
  const asking = read !== null && read.result === null;
  const byAi = !byRule && read?.result?.command ? read.result.command : null;
  const command = byRule ?? byAi;
  const question = !command && typed.length > 0 && looksLikeQuestion(typed);
  // O Copilot só entra quando a regra não entendeu, o texto parece um pedido (duas palavras ou mais) e ainda não foi lido.
  const canAskAi = !byRule && !question && !read && snapshot.features.ai && typed.split(/\s+/).length >= 2;

  function clear(): void {
    setText('');
    setReading(null);
    field.current?.focus();
  }

  function search(): void {
    open({ kind: 'search', query: typed });
    setText('');
    setReading(null);
  }

  function askAi(): void {
    const asked = typed;
    setReading({ text: asked, result: null });
    void api
      .understandCommand(asked)
      .catch((): CommandReading => ({ command: null, why: 'failed' }))
      .then((result) => setReading((current) => (current && current.text === asked ? { text: asked, result } : current)));
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (asking) return;
    if (command) {
      obey(command);
      setText('');
      setReading(null);
      return;
    }
    if (canAskAi) return askAi();
    if (typed) search();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Escape' && text) {
      event.preventDefault();
      event.stopPropagation();
      setText('');
      setReading(null);
    }
  }

  const showExamples = focused && !typed;
  const open_ = typed.length > 0 || showExamples;
  const aiProblem = !command && read?.result && read.result.command === null ? read.result.why : null;
  const shortTyped = typed.length > 40 ? `${typed.slice(0, 39)}…` : typed;

  return (
    <div
      className={cx('relative min-w-0', className)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <form role="search" aria-label={s.ask.label} aria-busy={asking || undefined} onSubmit={submit} className="flex h-10 items-center gap-2 rounded-md border border-border bg-background px-3 has-[input:focus-visible]:border-primary has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring/30">
        <Sparkles aria-hidden className={cx('size-4 shrink-0 text-primary', asking && 'motion-safe:animate-pulse')} />
        <label htmlFor={id} className="sr-only">
          {s.ask.label}
        </label>
        <input
          id={id}
          ref={field}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={s.ask.placeholder}
          autoComplete="off"
          aria-describedby={open_ ? `${id}-preview` : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus-visible:outline-none"
        />
        {text ? (
          <button type="button" onClick={clear} aria-label={s.ask.clear} title={s.ask.clear} className="grid size-6 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden className="size-4" />
          </button>
        ) : (
          <Kbd className="whitespace-nowrap max-md:hidden">Ctrl K</Kbd>
        )}
      </form>
      {open_ ? (
        <div id={`${id}-preview`} data-ask-preview aria-live="polite" className="absolute inset-x-0 top-[calc(100%+0.375rem)] z-30 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg">
          {command ? (
            <div className="flex flex-col gap-2">
              <span className="flex flex-wrap items-center gap-2 text-caption font-semibold tracking-[0.06em] text-primary uppercase">
                {s.ask.willDo}
                {byAi ? (
                  <span data-ask-by-ai className="rounded-full border border-border px-2 py-0.5 text-caption font-medium tracking-normal text-muted-foreground normal-case">
                    {s.ask.byAi}
                  </span>
                ) : null}
              </span>
              <p className="text-sm font-semibold">{commandLabel(command, snapshot, now)}</p>
              <p className="text-caption text-muted-foreground">{s.ask.how[commandHow(command)]}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" icon={<CornerDownLeft aria-hidden className="size-3.5" />} onClick={() => submitNow()}>
                  {s.ask.doIt}
                </Button>
                <Button size="sm" variant="ghost" onClick={clear}>
                  {s.ask.clear}
                </Button>
              </div>
            </div>
          ) : asking ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Sparkles aria-hidden className="size-3.5 text-primary motion-safe:animate-pulse" />
              {s.ask.asking}
            </p>
          ) : typed ? (
            <div className="flex flex-col gap-2">
              {question ? null : <p className="text-caption text-muted-foreground">{aiProblem === 'not-understood' ? s.ask.aiNotUnderstood : aiProblem === 'failed' ? s.ask.aiFailed : s.ask.notUnderstood}</p>}
              <div className="flex flex-wrap gap-2">
                {canAskAi ? (
                  <Button size="sm" variant="primary" icon={<Sparkles aria-hidden className="size-3.5" />} onClick={askAi} title={s.ask.askAiHint}>
                    {s.ask.askAi}
                  </Button>
                ) : null}
                <Button size="sm" icon={<Search aria-hidden className="size-3.5" />} onClick={search}>
                  {question ? s.ask.question(shortTyped) : s.ask.search(shortTyped)}
                </Button>
              </div>
              {canAskAi ? <p className="text-caption text-muted-foreground">{s.ask.askAiHint}</p> : null}
              {question ? null : <Examples onPick={(value) => setText(value)} />}
            </div>
          ) : (
            <Examples onPick={(value) => setText(value)} />
          )}
        </div>
      ) : null}
    </div>
  );

  function submitNow(): void {
    if (!command) return;
    obey(command);
    setText('');
    setReading(null);
  }
}

function Examples({ onPick }: { onPick: (value: string) => void }): ReactNode {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption font-semibold text-muted-foreground">{s.ask.examples}</span>
      <ul className="flex flex-wrap gap-1.5">
        {s.ask.exampleList.map((example) => (
          <li key={example}>
            <button
              type="button"
              onClick={() => onPick(example)}
              className="inline-flex min-h-7 cursor-pointer items-center rounded-full border border-border bg-background px-2.5 text-caption hover:border-border-strong hover:bg-muted"
            >
              {example}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
