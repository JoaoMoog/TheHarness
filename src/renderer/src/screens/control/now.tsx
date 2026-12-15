import { Bell, ChevronRight, CircleCheck, Clock3, Compass, CornerDownLeft, ListChecks, MessageCircle, MessageSquareText, Moon, PartyPopper, RotateCcw, Sparkles, Sun, Sunrise, Undo2, X } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { nowQueue, withoutSkipped } from '@shared/domain/control/now-queue';
import type { NowItem } from '@shared/domain/control/now-queue';
import type { DayMoment } from '@shared/domain/control/moment';
import { followsDay } from '@shared/domain/control/layout';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { parseCommand } from '@shared/domain/control/command';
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
import { openChat } from '@/lib/chat';
import { t } from '@/textos';
import { stepsOn } from '@shared/domain/habits/recipes';
import { RunRecipeButton } from '@/components/habits';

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
        // Um aviso diz de onde veio (Pipelines, Saúde de produção...): "Aviso" sozinho não diz o que é.
        kind: item.need.kind === 'alert' ? t.alerts.group[item.need.alert.group] : t.needsMe.kind[item.need.kind],
        title: line.title,
        plainTitle: line.title,
        detail: line.detail,
        actions: (
          <Button
            size="sm"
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
          <Button size="sm" variant={big ? 'primary' : undefined} icon={<Compass aria-hidden className="size-4" />} aria-label={`${s.now.suggest.action}: ${title}`} onClick={() => start(item.task)}>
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
            size="sm"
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
          <Button size="sm" variant={big ? 'primary' : undefined} icon={<Moon aria-hidden className="size-4" />} onClick={dayLog}>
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
            <Button size="sm" variant={big ? 'primary' : undefined} busy={busy === 'resume'} disabled={busy !== null} icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => void act('resume')}>
              {r.resumeAll(item.work.length)}
            </Button>
            {big ? (
              <Button size="sm" variant="ghost" busy={busy === 'leave'} disabled={busy !== null} onClick={() => void act('leave')}>
                {r.leave}
              </Button>
            ) : null}
          </>
        ),
      }}
    />
  );
}

function RecipeRunView({ item, big, onLater }: ViewProps<'recipe-run'>): ReactNode {
  const title = t.habits.recipes.nowTitle(item.recipe.name, item.release);
  const steps = stepsOn(item.recipe).map((step) => t.habits.recipes.step[step].toLowerCase()).join('; ');
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{ kind: t.habits.recipes.nowKind, title, plainTitle: title, detail: t.habits.recipes.nowRunWhy(steps), actions: <RunRecipeButton recipe={item.recipe} big={big} /> }}
    />
  );
}

function RecipeSuggestView({ item, big, onLater }: ViewProps<'recipe-suggest'>): ReactNode {
  const { open } = useApp();
  const title = t.habits.recipes.suggestTitle(item.suggestion.times);
  const steps = item.suggestion.steps.map((step) => t.habits.recipes.step[step]).join(' · ');
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: t.habits.recipes.nowKind,
        title,
        plainTitle: title,
        detail: t.habits.recipes.nowSuggestWhy(steps),
        actions: (
          <Button size="sm" variant={big ? 'primary' : undefined} icon={<ListChecks aria-hidden className="size-4" />} onClick={() => open({ kind: 'recipe' })}>
            {t.habits.recipes.look}
          </Button>
        ),
      }}
    />
  );
}

function DeliveredView({ item, big, onLater }: ViewProps<'delivered'>): ReactNode {
  const { open } = useApp();
  const title = t.rituals.card.nowTitle(item.release);
  return (
    <ItemLayout
      item={item}
      big={big}
      onLater={onLater}
      view={{
        kind: t.rituals.card.nowKind,
        title,
        plainTitle: title,
        detail: t.rituals.card.nowWhy,
        actions: (
          <Button size="sm" variant={big ? 'primary' : undefined} icon={<PartyPopper aria-hidden className="size-4" />} onClick={() => open({ kind: 'delivery-card', releaseId: item.releaseId })}>
            {t.rituals.card.nowAction}
          </Button>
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
    case 'recipe-run':
      return <RecipeRunView item={item} big={big} onLater={onLater} />;
    case 'recipe-suggest':
      return <RecipeSuggestView item={item} big={big} onLater={onLater} />;
    case 'delivered':
      return <DeliveredView item={item} big={big} onLater={onLater} />;
  }
}

function ItemIcon({ item }: { item: NowItem }): ReactNode {
  if (item.kind === 'daily') return <Sunrise aria-hidden className="size-5 shrink-0 text-kind-card" />;
  if (item.kind === 'log-day') return <Moon aria-hidden className="size-5 shrink-0 text-kind-request" />;
  if (item.kind === 'resume') return <RotateCcw aria-hidden className="size-5 shrink-0 text-warning" />;
  if (item.kind === 'recipe-run' || item.kind === 'recipe-suggest') return <ListChecks aria-hidden className="size-5 shrink-0 text-kind-request" />;
  if (item.kind === 'delivered') return <PartyPopper aria-hidden className="size-5 shrink-0 text-kind-release" />;
  if (item.kind === 'task' || item.kind === 'suggest') return <Sparkles aria-hidden className="size-5 shrink-0 text-kind-card" />;
  return <ToneIcon tone={TONE[item.tone]} className="size-5 shrink-0" />;
}

/** O tipo do item num selo pequeno: diz o que é antes do título (Pipelines, PR para revisar, Daily...). */
function KindChip({ children }: { children: ReactNode }): ReactNode {
  return <span className="inline-flex h-5 shrink-0 items-center rounded-sm bg-muted px-1.5 text-caption font-medium whitespace-nowrap text-muted-foreground">{children}</span>;
}

function ItemLayout({ item, big, view, onLater }: { item: NowItem; big: boolean; view: ItemView; onLater?: (() => void) | undefined }): ReactNode {
  if (big) {
    // O item da frente: o tipo, o que é e por quê à esquerda; os botões que resolvem à direita (embaixo, na tela estreita).
    return (
      <div className="flex flex-col gap-x-4 gap-y-2.5 lg:flex-row lg:items-center" data-now-item={item.kind}>
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <ItemIcon item={item} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <KindChip>{view.kind}</KindChip>
              <p className="min-w-0 font-heading text-base leading-snug font-semibold break-words">{view.title}</p>
            </div>
            {view.detail ? <div className="line-clamp-2 text-sm text-muted-foreground">{view.detail}</div> : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 lg:pl-0">
          {view.actions}
          {onLater ? (
            <Button variant="ghost" size="sm" icon={<Clock3 aria-hidden className="size-4" />} title={s.now.laterHint} aria-label={`${s.now.later}: ${view.plainTitle}`} onClick={onLater}>
              {s.now.later}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  // Uma das próximas, numa linha só: o tipo num selo, o título e o botão.
  return (
    <li className="flex items-center gap-2.5 px-4 py-1.5" data-now-next={item.kind}>
      <span className="[&_svg]:size-4">
        <ItemIcon item={item} />
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <KindChip>{view.kind}</KindChip>
        <span className="min-w-0 shrink truncate text-sm font-medium" title={view.plainTitle}>
          {view.title}
        </span>
        {/* O porquê, cortado, quando é só texto: ajuda a entender sem abrir. */}
        {typeof view.detail === 'string' ? (
          <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground max-lg:hidden" title={view.detail}>
            {view.detail}
          </span>
        ) : null}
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
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-1.5">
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
      {/* Os erros em produção moram aqui: são o que há de mais urgente, e assim o mesmo problema não aparece em dois blocos.
          Na tela larga ficam lado a lado com a fila, para o "Agora" não empurrar a Sala para baixo. */}
      <div className="grid border-t border-border xl:auto-cols-fr xl:grid-flow-col">
        {incidentsShown ? <ProductionIncidents inNow /> : null}
        <div className="flex min-w-0 flex-col">
          <div className="bg-primary/[0.04] px-4 py-3">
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
                  <Button size="sm" icon={<Sun aria-hidden className="size-4" />} onClick={toggleFocus}>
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
              <h3 className="px-4 pt-2 text-caption font-semibold text-muted-foreground">{s.now.next}</h3>
              <ul className="divide-y divide-border">
                {next.map((item) => (
                  <NowItemView key={item.id} item={item} big={false} />
                ))}
              </ul>
            </section>
          ) : null}
          {putAside > 0 ? (
            <div className="border-t border-border px-4 py-1.5">
              <Button size="sm" variant="ghost" icon={<Undo2 aria-hidden className="size-3.5" />} onClick={restore}>
                {s.now.restore(putAside)}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

/* ---------------------------------------------------- o momento do dia */

const MOMENT_ICON: Record<DayMoment, typeof Sun> = { morning: Sunrise, day: Sun, evening: Moon };

/**
 * O momento do dia num selo pequeno, ao lado do relógio (0.46.0): a faixa inteira saiu da Sala
 * para sobrar menos coisa à vista. O porquê fica na dica; desligar, em "O que eu vejo".
 */
export function MomentChip(): ReactNode {
  const [layout] = useRoomLayout();
  const moment = useDayMoment();
  if (!followsDay(layout)) return null;
  const Icon = MOMENT_ICON[moment.shown];
  const why = s.moment.why[moment.shown];
  return (
    <span data-moment={moment.shown} title={why} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-caption text-muted-foreground">
      <Icon aria-hidden className="size-3.5 text-primary" />
      {s.moment.names[moment.shown]}
      <span className="sr-only"> · {why}</span>
    </span>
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
 * "Peça ao Maestro": uma caixa no alto da Sala onde a pessoa escreve o que quer.
 * Um pedido que a regra entende ("sobe o #4521 para homologação", "foco 30 min")
 * mostra o que vai acontecer antes de fazer; o resto (uma pergunta, um pedido
 * mais solto) vai para a conversa com o Maestro, ao lado (uma porta só).
 */
export function AskBox({ className }: { className?: string }): ReactNode {
  const { snapshot, now } = useApp();
  const obey = useObey();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const typed = text.trim();
  const command = useMemo(() => parseCommand(text, snapshot, now), [text, snapshot, now]);

  function clear(): void {
    setText('');
    field.current?.focus();
  }

  function toChat(): void {
    if (!typed) return;
    openChat({ ask: typed });
    setText('');
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (command) {
      obey(command);
      setText('');
      return;
    }
    toChat();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Escape' && text) {
      event.preventDefault();
      event.stopPropagation();
      setText('');
    }
  }

  const showExamples = focused && !typed;
  const open_ = typed.length > 0 || showExamples;

  return (
    <div
      className={cx('relative min-w-0', className)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <form aria-label={s.ask.label} onSubmit={submit} className="flex h-10 items-center gap-2 rounded-md border border-border bg-background px-3 has-[input:focus-visible]:border-primary has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring/30">
        <Sparkles aria-hidden className="size-4 shrink-0 text-primary" />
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
          <Kbd className="whitespace-nowrap max-md:hidden">{t.chat.shortcut}</Kbd>
        )}
      </form>
      {open_ ? (
        <div id={`${id}-preview`} data-ask-preview aria-live="polite" className="absolute inset-x-0 top-[calc(100%+0.375rem)] z-30 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg">
          {command ? (
            <div className="flex flex-col gap-2">
              <span className="text-caption font-semibold tracking-[0.06em] text-primary uppercase">{s.ask.willDo}</span>
              <p className="text-sm font-semibold">{commandLabel(command, snapshot, now)}</p>
              <p className="text-caption text-muted-foreground">{s.ask.how[commandHow(command)]}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" icon={<CornerDownLeft aria-hidden className="size-3.5" />} onClick={() => submitNow()}>
                  {s.ask.doIt}
                </Button>
                <Button size="sm" variant="ghost" icon={<MessageCircle aria-hidden className="size-3.5" />} onClick={toChat}>
                  {s.ask.toChat}
                </Button>
              </div>
            </div>
          ) : typed ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" icon={<MessageCircle aria-hidden className="size-3.5" />} onClick={toChat}>
                  {s.ask.toChat}
                </Button>
                <Kbd>Enter</Kbd>
              </div>
              <p className="text-caption text-muted-foreground">{s.ask.toChatHint}</p>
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
