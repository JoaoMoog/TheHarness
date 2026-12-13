import { Bot, ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { DEFAULT_LAYOUT, ROOM_COLUMNS, blocksIn, canCollapse, hiddenCount, moveBlock, setMode, toggleBlock, visibleBlocks } from '@shared/domain/control/layout';
import type { RoomBlockId, RoomMode } from '@shared/domain/control/layout';
import { Button, Modal, Segmented, Switch, cx, useDismiss } from '@/components/kit';
import { useNow } from '@/components/now';
import { useApp } from '@/lib/app';
import { useRoomLayout } from '@/lib/room-layout';
import { MyDayPanel } from '@/components/my-day';
import { NoticeBanner, TeamPanel } from '@/components/team';
import { FocusRoom, FocusSummary, useFocusMode } from '@/components/focus-mode';
import { SetupBanner } from '@/components/help';
import { ProductionIncidents } from '@/components/production-incidents';
import { DatadogServices } from '@/components/datadog-services';
import { AwsCostPanel } from '@/components/aws-cost';
import { shownBlocks } from '@shared/domain/settings/functions';
import { useHiddenFunctions } from '@/lib/functions';
import { t } from '@/textos';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useRemembered, useRememberedFlag } from '@/lib/remembered';
import { RolePicker } from '@/components/room-role';
import { c } from './shared';
import { ActionBar, LiveClock, Stats } from './actions';
import { CurrentTask, MyTasks } from './my-tasks';
import { CheckIn } from './check-in';
import { TimelineView } from './timeline';
import { LiveFeed } from './live-feed';
import { HealthGrid } from './health';
import { Forecasts } from './forecasts';
import { CalmLines, MomentBar, NowCard, useRoomMoment } from './now';
import { arrangeMain, roomVoices } from '@shared/domain/control/calm';
import type { BlockVoice } from '@shared/domain/control/calm';
import { MOMENT_BLOCKS } from '@shared/domain/control/moment';
import { ROOM_BLOCKS, followsDay, isQuiet, setFollowDay, setQuiet } from '@shared/domain/control/layout';
import { useOpenedBlocks } from '@/lib/room-day';
import { useMemo } from 'react';
export { MyTasksDialog } from './my-tasks';

/* --------------------------------------------------------------------- a tela */

const ROOM_BLOCK_VIEW: Record<RoomBlockId, () => ReactNode> = {
  stats: Stats,
  needsMe: NowCard,
  tasks: MyTasks,
  team: TeamPanel,
  checkin: CheckIn,
  myDay: MyDayPanel,
  incidents: ProductionIncidents,
  timeline: TimelineView,
  feed: LiveFeed,
  health: HealthGrid,
  services: DatadogServices,
  awsCost: AwsCostPanel,
  forecasts: Forecasts,
};

/** Os blocos da área principal que precisam da largura toda. */
const WIDE_BLOCKS: readonly RoomBlockId[] = ['timeline', 'health', 'services'];

const ROOM_MODES: readonly RoomMode[] = ['simple', 'complete', 'custom'];

/** O jeito da Sala, ao lado das ações: Simples, Completa ou Do meu jeito, e o botão para escolher os blocos. */
function RoomModeBar(): ReactNode {
  const { open } = useApp();
  const [layout, change] = useRoomLayout();
  const l = t.roomLayout;
  const hidden = hiddenCount(layout);
  return (
    <div data-tour="roomMode" className="flex flex-wrap items-center gap-2">
      <Segmented
        size="sm"
        label={l.mode}
        value={layout.mode}
        options={ROOM_MODES.map((mode) => ({ value: mode, label: l.modes[mode] }))}
        onChange={(mode) => change((current) => setMode(current, mode))}
      />
      <Button size="sm" variant="ghost" icon={<SlidersHorizontal aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'room-layout' })}>
        {l.open}
      </Button>
      {hidden > 0 ? <span className="text-caption text-muted-foreground">{l.hiddenCount(hidden)}</span> : null}
    </div>
  );
}

/**
 * "Sala do meu jeito": o jeito da Sala e, embaixo, cada bloco com uma chave
 * para mostrar e setas para mudar a ordem, separados pelo lugar da Sala onde
 * ficam. Tudo muda na hora, atrás da janela.
 */
export function RoomLayoutDialog(): ReactNode {
  const { close } = useApp();
  const [layout, change] = useRoomLayout();
  const off = useHiddenFunctions();
  const l = t.roomLayout;
  return (
    <Modal
      title={l.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <Button variant="ghost" icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => change(() => DEFAULT_LAYOUT)}>
            {l.reset}
          </Button>
          <DoneButton />
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{l.intro}</p>
        <RolePicker />
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{l.mode}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {ROOM_MODES.map((mode) => (
              <label
                key={mode}
                className={cx(
                  'flex cursor-pointer flex-col gap-1 rounded-md border p-3 text-sm',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                  layout.mode === mode ? 'border-primary bg-accent' : 'border-border hover:border-border-strong',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" name="room-mode" value={mode} checked={layout.mode === mode} onChange={() => change((current) => setMode(current, mode))} className="size-4 accent-primary" />
                  {l.modes[mode]}
                </span>
                <span className="text-caption text-muted-foreground">{l.modeHint[mode]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <section aria-labelledby="room-layout-arrange" className="flex flex-col gap-2">
          <h3 id="room-layout-arrange" className="text-sm font-semibold">
            {t.sala.settings.title}
          </h3>
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
            <li className="flex items-start gap-3 px-3 py-2.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span id="room-layout-quiet" className="text-sm">
                  {t.sala.settings.quiet}
                </span>
                <span className="text-caption text-muted-foreground">{t.sala.settings.quietHint}</span>
              </span>
              <Switch checked={isQuiet(layout)} onChange={(on) => change((current) => setQuiet(current, on))} labelledBy="room-layout-quiet" />
            </li>
            <li className="flex items-start gap-3 px-3 py-2.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span id="room-layout-follow" className="text-sm">
                  {t.sala.settings.followDay}
                </span>
                <span className="text-caption text-muted-foreground">{t.sala.settings.followDayHint}</span>
              </span>
              <Switch checked={followsDay(layout)} onChange={(on) => change((current) => setFollowDay(current, on))} labelledBy="room-layout-follow" />
            </li>
          </ul>
        </section>
        {ROOM_COLUMNS.map((column) => {
          const blocks = shownBlocks(blocksIn(layout, column), off);
          if (blocks.length === 0) return null;
          const shown = new Set(visibleBlocks(layout, column));
          return (
            <section key={column} aria-labelledby={`room-layout-${column}`} className="flex flex-col gap-2">
              <h3 id={`room-layout-${column}`} className="text-sm font-semibold">
                {l.column[column]}
              </h3>
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {blocks.map((block, index) => {
                  const name = l.block[block];
                  const id = `room-block-${block}`;
                  return (
                    <li key={block} className="flex items-center gap-3 px-3 py-2">
                      <span id={id} className={cx('min-w-0 flex-1 text-sm', !shown.has(block) && 'text-muted-foreground')}>
                        {name}
                      </span>
                      {/* A ordem só vale no "Do meu jeito"; mexer nela passa para ele. */}
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="w-8 px-0"
                          aria-label={l.up(name)}
                          title={l.up(name)}
                          disabled={index === 0}
                          onClick={() => change((current) => moveBlock(current, block, -1))}
                          icon={<ChevronUp aria-hidden className="size-4" />}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          className="w-8 px-0"
                          aria-label={l.down(name)}
                          title={l.down(name)}
                          disabled={index === blocks.length - 1}
                          onClick={() => change((current) => moveBlock(current, block, 1))}
                          icon={<ChevronDown aria-hidden className="size-4" />}
                        />
                      </div>
                      <Switch checked={shown.has(block)} onChange={(show) => change((current) => toggleBlock(current, block, show))} labelledBy={id} />
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}

/** "Pronto": fecha a janela. Fica dentro dela para achar o jeito de fechar. */
function DoneButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="primary" onClick={dismiss}>
      {t.roomLayout.done}
    </Button>
  );
}

/**
 * Um bloco da Sala. Os da área principal recolhem com um clique (a setinha no
 * canto) e o app lembra; recolhido, vira uma linha com o nome e "Mostrar".
 */
function RoomBlock({ block }: { block: RoomBlockId }): ReactNode {
  const View = ROOM_BLOCK_VIEW[block];
  const [collapsed, setCollapsed] = useRememberedFlag(`sala-recolhido:${block}`);
  const r = t.organize.room;
  const name = t.roomLayout.block[block];
  if (!canCollapse(block)) return <View />;
  if (collapsed) {
    return (
      <section aria-label={name} data-collapsed-block={block} className="flex items-center gap-3 rounded-lg border border-dashed border-border-strong bg-card/40 px-4 py-2">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{name}</h2>
        <span className="text-caption text-muted-foreground max-sm:sr-only">{r.collapsed}</span>
        <Button size="sm" variant="ghost" icon={<ChevronDown aria-hidden className="size-4" />} aria-label={r.expand(name)} aria-expanded={false} onClick={() => setCollapsed(false)}>
          {r.show}
        </Button>
      </section>
    );
  }
  return (
    <div data-room-block={block} className="relative min-w-0">
      <View />
      <button
        type="button"
        data-collapse
        aria-label={r.collapse(name)}
        aria-expanded
        title={r.collapse(name)}
        onClick={() => setCollapsed(true)}
        className="absolute top-2.5 right-2.5 grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <ChevronUp aria-hidden className="size-4" />
      </button>
    </div>
  );
}

/**
 * A coluna da esquerda em abas: Minhas tarefas e O time, um de cada vez. A aba aberta fica lembrada. Com um bloco só, não há abas.
 */
function SideColumn({ blocks }: { blocks: readonly RoomBlockId[] }): ReactNode {
  const [tab, setTab] = useRemembered('sala-coluna', blocks);
  const r = t.organize.room;
  if (blocks.length === 1) return <RoomBlock block={blocks[0]!} />;
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as RoomBlockId)} className="flex min-w-0 flex-col gap-3">
      <TabsList aria-label={r.sideLabel} data-tour="sideTabs" className="overflow-x-auto [scrollbar-width:none]">
        {blocks.map((block) => (
          <TabsTrigger key={block} value={block} data-side-tab={block} className="shrink-0 whitespace-nowrap">
            {r.side[block] ?? t.roomLayout.block[block]}
          </TabsTrigger>
        ))}
      </TabsList>
      {blocks.map((block) => (
        <TabsContent key={block} value={block} className="min-w-0">
          <RoomBlock block={block} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

export function ControlRoomScreen(): ReactNode {
  const [layout] = useRoomLayout();
  // O que a pessoa escondeu em Ajustes › Funções some da Sala, em qualquer jeito.
  const off = useHiddenFunctions();
  const top = shownBlocks(visibleBlocks(layout, 'top'), off);
  const side = shownBlocks(visibleBlocks(layout, 'side'), off);
  const { snapshot, now, systemId } = useApp();
  const moment = useRoomMoment();
  const quiet = isQuiet(layout);
  const [opened] = useOpenedBlocks();
  // No Simples, o que é do momento do dia (a daily de manhã, registrar o dia no fim) entra também; no "Do meu jeito", só se a pessoa não escondeu.
  const chosen = visibleBlocks(layout, 'main');
  const extra = moment && layout.mode === 'simple' ? MOMENT_BLOCKS[moment].filter((block) => !chosen.includes(block)) : [];
  const candidates = shownBlocks([...chosen, ...extra], off);
  const voices = useMemo(
    () => (quiet ? roomVoices(snapshot, { now, systemId, ...(moment ? { moment } : {}) }) : (Object.fromEntries(ROOM_BLOCKS.map((block) => [block, { kind: 'speaks' }])) as Record<RoomBlockId, BlockVoice>)),
    [quiet, snapshot, now, systemId, moment],
  );
  const arranged = arrangeMain(candidates, voices, { ...(moment ? { moment } : {}), opened });
  const main = arranged.shown;
  const { on: focusing } = useFocusMode();
  const { task } = useNow();
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <h1 data-screen-title tabIndex={-1} className="flex items-center gap-2 font-heading text-title outline-none">
              <Sparkles aria-hidden className="size-5 text-kind-release" />
              {c.title}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              <LiveClock />
            </p>
          </div>
          <RoomModeBar />
        </div>
        <ActionBar />
        {focusing ? null : <MomentBar />}
      </header>
      {focusing ? (
        // No modo foco, só o bloco e a tarefa atual: o resto espera o fim.
        <FocusRoom>{task ? <CurrentTask task={task} /> : undefined}</FocusRoom>
      ) : (
        <>
          <NoticeBanner />
          <SetupBanner />
          <FocusSummary />
          {top.map((block) => (
            <RoomBlock key={block} block={block} />
          ))}
          {side.length > 0 || main.length > 0 ? (
            <div className={cx('grid grid-cols-1 items-start gap-4', side.length > 0 && main.length > 0 && 'xl:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]')}>
              {side.length > 0 ? (
                <div className="flex min-w-0 flex-col gap-4">
                  <SideColumn blocks={side} />
                </div>
              ) : null}
              {main.length > 0 ? (
                <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-flow-row-dense xl:grid-cols-2">
                  {main.map((block) => (
                    // Os blocos largos (a linha do tempo, a saúde, os serviços) ocupam as duas colunas da área principal;
                    // os outros ficam lado a lado, para a direita não ficar muito mais comprida que a esquerda.
                    <div key={block} className={cx('min-w-0', (WIDE_BLOCKS.includes(block) || main.length === 1) && 'xl:col-span-2')}>
                      <RoomBlock block={block} />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <CalmLines calm={arranged.calm} later={arranged.later} />
        </>
      )}
      <p className="flex items-center gap-2 text-caption text-muted-foreground">
        <Bot aria-hidden className="size-3.5" />
        {c.liveHint}
      </p>
    </div>
  );
}
