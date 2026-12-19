import { Bell, ChevronRight, CircleCheck, Clock3, Compass, ListChecks, MessageSquareText, PartyPopper, RotateCcw, Siren, Sparkles, Sun, Sunrise, Undo2 } from 'lucide-react';
import { createContext, useContext, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { nowQueue, withoutSkipped } from '@shared/domain/control/now-queue';
import type { NowItem } from '@shared/domain/control/now-queue';
import type { DayMoment } from '@shared/domain/control/moment';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { routeOptionsOf } from '@shared/domain/tasks/route';
import { suggestNext } from '@shared/domain/tasks/next';
import { tasksCheckedOut } from '@shared/domain/delivery/branches';
import { freeMinutes } from '@shared/domain/calendar/calendar';
import { taskRoute } from '@shared/contracts/routes';
import { incidentGroups } from '@shared/domain/delivery/incident';
import { whyText } from '@shared/presentation/format/next';
import { Button, Modal, Panel, ToneIcon, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { NextStep } from '@/components/next-step';
import { RouteTrail } from '@/components/journey';
import { useNeedLine, useNeedsMe } from '@/components/needs-me';
import { useNow } from '@/components/now';
import { useToggleFocus, useFocusMode } from '@/components/focus-mode';
import { useApp, useStartTask } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { ProductionIncidents } from '@/components/production-incidents';
import { isBlockHidden } from '@shared/domain/settings/functions';
import { useDayMoment, useOpenedBlocks, useSkippedNow } from '@/lib/room-day';
import { hrefFor } from '@/lib/router';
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

/** O momento do dia, para o "Agora" (a daily de manhã) e a conversa. A Sala não muda de lugar por ele (0.64.0). */
export function useRoomMoment(): DayMoment {
  return useDayMoment().shown;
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

/**
 * O jeito do "Agora" (0.127.0, pedido do João: "a parte do agora está muito poluída... se ele quiser ver detalhe, ele abre o modal"):
 * no Dashboard cada coisa é uma linha curta, sem botões; o modal "Agora" mostra tudo, com os botões que resolvem.
 */
const SummaryLook = createContext(false);

function ItemLayout({ item, big, view, onLater }: { item: NowItem; big: boolean; view: ItemView; onLater?: (() => void) | undefined }): ReactNode {
  const summary = useContext(SummaryLook);
  const { open } = useApp();
  if (summary) {
    return (
      <li data-now-summary={item.kind} data-front={big || undefined} className="min-w-0">
        <button
          type="button"
          onClick={() => open({ kind: 'now' })}
          title={view.plainTitle}
          className={cx(
            'flex w-full min-w-0 cursor-pointer items-center gap-2.5 px-4 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
            big ? 'py-2.5' : 'py-1.5',
          )}
        >
          <span className={cx(!big && '[&_svg]:size-4')}>
            <ItemIcon item={item} />
          </span>
          <KindChip>{view.kind}</KindChip>
          <span className={cx('min-w-0 flex-1 truncate', big ? 'font-heading text-base font-semibold' : 'text-sm font-medium')}>{view.plainTitle}</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </li>
    );
  }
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

/** Tudo o que o "Agora" sabe, com os botões que resolvem: o conteúdo do modal "Agora". */
function NowBody(): ReactNode {
  const queue = useNowQueue();
  const { skipped, skip, restore } = useSkippedNow();
  const { on: focusing } = useFocusMode();
  const toggleFocus = useToggleFocus();
  const ahead = withoutSkipped(queue, skipped);
  const front = ahead[0];
  const next = ahead.slice(1);
  const putAside = queue.length - ahead.length;
  const [said, setSaid] = useState('');
  const incidentsShown = !isBlockHidden('incidents', useHiddenFunctions());
  return (
    <>
      {/* Os erros em produção moram aqui: são o que há de mais urgente, e assim o mesmo problema não aparece em dois blocos.
          Em cima da fila, com a largura toda (0.65.0): lado a lado, as duas metades tinham alturas diferentes e sobrava espaço. */}
      <div className="flex flex-col border-t border-border">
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
    </>
  );
}

/** Uma linha só para os erros em produção, no resumo: quantos e o primeiro. */
function IncidentsLine(): ReactNode {
  const { snapshot, open } = useApp();
  const active = useMemo(() => incidentGroups(snapshot.incidents ?? []).filter((group) => group.active), [snapshot.incidents]);
  if (active.length === 0) return null;
  const first = active[0]!;
  return (
    <li data-now-summary="incidents" className="min-w-0">
      <button
        type="button"
        onClick={() => open({ kind: 'now' })}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 bg-destructive-soft/50 px-4 py-1.5 text-left hover:bg-destructive-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <Siren aria-hidden className="size-4 shrink-0 text-destructive" />
        <span className="shrink-0 text-sm font-semibold text-destructive">{s.now.incidents(active.length)}</span>
        <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">{first.latest.alarm}</span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

/**
 * "Agora" no Dashboard: um resumo de poucas linhas (os erros em produção numa, a coisa mais importante maior, as
 * próximas embaixo). Um clique em qualquer linha, ou em "Ver tudo", abre o modal com o detalhe e os botões.
 */
export function NowCard(): ReactNode {
  const { open } = useApp();
  const queue = useNowQueue();
  const { skipped } = useSkippedNow();
  const id = useId();
  const ahead = withoutSkipped(queue, skipped);
  const shown = ahead.slice(0, 1 + NEXT_SHOWN);
  const rest = ahead.length - shown.length;
  const incidentsShown = !isBlockHidden('incidents', useHiddenFunctions());

  return (
    <Panel aria-labelledby={id} data-tour="needsMe" data-now-card className="gap-0 overflow-hidden border-primary/50 py-0 shadow-sm">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-1.5">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Sparkles aria-hidden className="size-3.5" />
            {s.now.title}
          </h2>
          <HelpTip topic="needsMe" />
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => open({ kind: 'now' })}>
          {s.now.details}
          <ChevronRight aria-hidden className="size-3.5" />
        </Button>
      </header>
      <ul className="flex flex-col divide-y divide-border border-t border-border">
        {incidentsShown ? <IncidentsLine /> : null}
        {shown.length === 0 ? (
          <li className="flex items-center gap-2.5 px-4 py-2.5">
            <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
            <span className="font-heading text-base font-semibold">{s.now.empty}</span>
          </li>
        ) : (
          <SummaryLook.Provider value>
            {shown.map((item, index) => (
              <NowItemView key={item.id} item={item} big={index === 0} />
            ))}
          </SummaryLook.Provider>
        )}
      </ul>
      {rest > 0 ? (
        <button type="button" onClick={() => open({ kind: 'now' })} className="cursor-pointer border-t border-border px-4 py-1.5 text-left text-caption text-muted-foreground hover:bg-muted/60 hover:text-foreground">
          {s.now.more(rest)}
        </button>
      ) : null}
    </Panel>
  );
}

/** O modal "Agora": a coisa mais importante com os botões, os erros em produção e todas as próximas. */
export function NowDialog(): ReactNode {
  const { close, open } = useApp();
  const needs = useNeedsMe();
  return (
    <Modal
      title={s.now.title}
      width="lg"
      onClose={close}
      footer={
        <Button variant="ghost" icon={<Bell aria-hidden className="size-4" />} onClick={() => open({ kind: 'alerts', tab: 'needs' })}>
          {needs.length > 0 ? s.now.seeAll : s.now.openBox}
        </Button>
      }
    >
      {/* Um link para outra tela do app fecha o modal: a pessoa vai para lá. */}
      <div
        data-now-dialog
        className="-mx-4 flex flex-col overflow-hidden rounded-lg border border-border"
        onClickCapture={(event) => {
          const link = (event.target as HTMLElement).closest('a[href^="#"]');
          if (link) close();
        }}
      >
        <NowBody />
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ Tudo certo */

/**
 * O pé da Sala calma: os blocos sem nada a dizer ("Tudo certo"), cada um um
 * botão que abre o bloco agora. A linha "Para depois" saiu com o momento do dia (0.64.0).
 */
export function CalmLines({ calm }: { calm: readonly RoomBlockId[] }): ReactNode {
  const [, openBlock] = useOpenedBlocks();
  if (calm.length === 0) return null;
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
      <div>
        <Button size="sm" variant="ghost" onClick={() => openBlock('all', calm)}>
          {s.calm.showAll}
        </Button>
      </div>
    </section>
  );
}
