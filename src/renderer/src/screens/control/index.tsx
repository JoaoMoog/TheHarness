import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { canCollapse, hiddenCount, ownBlocks, visibleBlocks } from '@shared/domain/control/layout';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { ROOM_ROLES, layoutForRole, matchesRole, shouldAskRole } from '@shared/domain/control/roles';
import { WhatISee, roleLayout } from '@/components/what-i-see';
import { Button, Modal, cx, useDismiss } from '@/components/kit';
import { useNow } from '@/components/now';
import { useApp } from '@/lib/app';
import { useRoomLayout } from '@/lib/room-layout';
import { MyDayPanel } from '@/components/my-day';
import { NoticeBanner, TeamPanel } from '@/components/team';
import { FocusRoom, FocusSummary, useFocusMode } from '@/components/focus-mode';
import { SetupBanner } from '@/components/help';
import { PinnedBlocks } from '@/components/habits';
import { AwsCostPanel } from '@/components/aws-cost';
import { shownBlocks } from '@shared/domain/settings/functions';
import { useHiddenFunctions } from '@/lib/functions';
import { t } from '@/textos';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { readRemembered, useRemembered, useRememberedFlag } from '@/lib/remembered';
import { c } from './shared';
import { ActionBar, LiveClock, Stats } from './actions';
import { CurrentTask, MyTasks } from './my-tasks';
import { CheckIn } from './check-in';
import { Forecasts } from './forecasts';
import { ActivityBlock, HealthBlock } from './merged';
import { DaySentenceLine } from './day-sentence';
import { CleanupSuggestion } from './cleanup';
import { markBlockUsed } from '@/lib/usage';
import { CalmLines, MomentChip, NowCard, useRoomMoment } from './now';
import { arrangeMain, roomVoices } from '@shared/domain/control/calm';
import type { BlockVoice } from '@shared/domain/control/calm';
import { MOMENT_BLOCKS } from '@shared/domain/control/moment';
import { ROOM_BLOCKS, isQuiet } from '@shared/domain/control/layout';
import { useOpenedBlocks } from '@/lib/room-day';
import { useMemo, useState } from 'react';
import { emptyCause } from '@shared/domain/help/empty';
export { MyTasksDialog } from './my-tasks';

/* --------------------------------------------------------------------- a tela */

/** Cada bloco recebe os outros blocos que estão na Sala: o Fluxo ao vivo só oferece a Linha do tempo se ela também foi escolhida. */
const ROOM_BLOCK_VIEW: Record<RoomBlockId, (props: { shown: readonly RoomBlockId[] }) => ReactNode> = {
  stats: Stats,
  needsMe: NowCard,
  tasks: MyTasks,
  team: TeamPanel,
  checkin: CheckIn,
  myDay: MyDayPanel,
  // Mora dentro do "Agora" (NowCard): veja INSIDE_NOW.
  incidents: () => null,
  // A linha do tempo e o fluxo são um bloco só, com Lista e Linha do tempo; a saúde e os serviços do Datadog também (0.60.0).
  timeline: ({ shown }) => <ActivityBlock start="timeline" both={shown.includes('feed')} />,
  feed: ({ shown }) => <ActivityBlock start="feed" both={shown.includes('timeline')} />,
  health: ({ shown }) => <HealthBlock start="health" both={shown.includes('services')} />,
  services: ({ shown }) => <HealthBlock start="services" both={shown.includes('health')} />,
  awsCost: AwsCostPanel,
  forecasts: Forecasts,
};

/** Os blocos da área principal que precisam da largura toda. */
const WIDE_BLOCKS: readonly RoomBlockId[] = ['timeline', 'feed', 'health', 'services'];

/** O botão "O que eu vejo", ao lado das ações, com o que está valendo: a Sala do papel e quantos blocos estão desligados. */
function WhatISeeBar(): ReactNode {
  const { open } = useApp();
  const [layout] = useRoomLayout();
  const hidden = hiddenCount(layout);
  const role = layout.role ? t.roles.current(layout.role, !matchesRole(layout)) : undefined;
  return (
    <div data-tour="roomMode" className="flex flex-wrap items-center gap-2">
      {role ? <span className="text-caption text-muted-foreground">{role}</span> : null}
      {hidden > 0 && layout.mode === 'custom' ? <span className="text-caption text-muted-foreground">· {t.whatISee.barHidden(hidden)}</span> : null}
      <Button size="sm" variant="ghost" icon={<SlidersHorizontal aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'room-layout' })}>
        {t.whatISee.open}
      </Button>
    </div>
  );
}

/**
 * "Qual é o seu papel?": na primeira vez, no alto da Sala. A resposta monta a
 * Sala do papel (calma e acompanhando o dia, o padrão); "Agora não" deixa a
 * Sala com tudo. Some depois de qualquer uma das duas.
 */
function RoleQuestion(): ReactNode {
  const { notify } = useApp();
  const [layout, change] = useRoomLayout();
  const [dismissed, dismiss] = useRememberedFlag('papel-perguntado');
  const ask = t.whatISee.ask;
  if (!shouldAskRole({ role: layout.role, dismissed, automated: navigator.webdriver === true, forced: readRemembered('perguntar-papel') === '1' })) return null;
  return (
    <section aria-labelledby="role-question-title" data-role-question className="flex flex-col gap-3 rounded-lg border border-primary/50 bg-accent/40 p-4 shadow-xs">
      <div>
        <h2 id="role-question-title" className="font-semibold">
          {ask.title}
        </h2>
        <p className="mt-0.5 max-w-prose text-sm text-muted-foreground">{ask.body}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {ROOM_ROLES.map((role) => (
          <button
            key={role}
            type="button"
            onClick={() => {
              change((current) => ({ ...layoutForRole(role), ...(current.quiet === false ? { quiet: false as const } : {}), ...(current.followDay === false ? { followDay: false as const } : {}) }));
              dismiss(true);
              notify(t.roles.applied(role));
            }}
            className="flex cursor-pointer flex-col gap-1 rounded-md border border-border bg-card p-3 text-left text-sm hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="font-medium">{t.roles.name[role]}</span>
            <span className="text-caption text-muted-foreground">{t.roles.hint[role]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" variant="ghost" onClick={() => dismiss(true)}>
          {ask.later}
        </Button>
        <span className="text-caption text-muted-foreground">{ask.laterHint}</span>
      </div>
    </section>
  );
}

/**
 * "O que eu vejo", na janela da Sala: o papel, os blocos (com a ordem), as
 * telas e como a Sala se comporta. Tudo muda na hora, atrás da janela.
 */
export function RoomLayoutDialog(): ReactNode {
  const { close } = useApp();
  const [layout, change] = useRoomLayout();
  const w = t.whatISee;
  return (
    <Modal
      title={w.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <Button variant="ghost" icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => change((current) => roleLayout(current))}>
            {layout.role ? w.resetRole : w.reset}
          </Button>
          <DoneButton />
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{w.intro}</p>
        <WhatISee />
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
function RoomBlock({ block, shown = [] }: { block: RoomBlockId; shown?: readonly RoomBlockId[] }): ReactNode {
  const View = ROOM_BLOCK_VIEW[block];
  const [collapsed, setCollapsed] = useRememberedFlag(`sala-recolhido:${block}`);
  // Acabou de voltar (Mostrar): entra devagar, para a pessoa ver onde ele apareceu.
  const [justShown, setJustShown] = useState(false);
  const r = t.organize.room;
  const name = t.roomLayout.block[block];
  if (!canCollapse(block)) return <View shown={shown} />;
  if (collapsed) {
    return (
      <section aria-label={name} data-collapsed-block={block} onPointerDownCapture={() => markBlockUsed(block)} className="flex items-center gap-3 rounded-lg border border-dashed border-border-strong bg-card/40 px-4 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{name}</h2>
        <span className="text-caption text-muted-foreground max-sm:sr-only">{r.collapsed}</span>
        <Button size="sm" variant="ghost" icon={<ChevronDown aria-hidden className="size-4" />} aria-label={r.expand(name)} aria-expanded={false} onClick={() => {
            setJustShown(true);
            setCollapsed(false);
          }}>
          {r.show}
        </Button>
      </section>
    );
  }
  return (
    // Um clique dentro do bloco conta como uso (a limpeza sugerida só oferece esconder o que ninguém toca).
    <div data-room-block={block} data-just-shown={justShown || undefined} onPointerDownCapture={() => markBlockUsed(block)} className="relative min-w-0">
      <View shown={shown} />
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
          <TabsTrigger key={block} value={block} data-side-tab={block} onClick={() => markBlockUsed(block)} className="shrink-0 whitespace-nowrap">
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
  const top = ownBlocks(shownBlocks(visibleBlocks(layout, 'top'), off));
  const side = ownBlocks(shownBlocks(visibleBlocks(layout, 'side'), off));
  const { snapshot, now, systemId } = useApp();
  const moment = useRoomMoment();
  const quiet = isQuiet(layout);
  const [opened] = useOpenedBlocks();
  // No Simples, o que é do momento do dia (a daily de manhã, registrar o dia no fim) entra também; no "Do meu jeito", só se a pessoa não escondeu.
  const chosen = visibleBlocks(layout, 'main');
  const extra = moment && layout.mode === 'simple' ? MOMENT_BLOCKS[moment].filter((block) => !chosen.includes(block)) : [];
  const candidates = ownBlocks(shownBlocks([...chosen, ...extra], off));
  const voices = useMemo(
    () => (quiet ? roomVoices(snapshot, { now, systemId, ...(moment ? { moment } : {}) }) : (Object.fromEntries(ROOM_BLOCKS.map((block) => [block, { kind: 'speaks' }])) as Record<RoomBlockId, BlockVoice>)),
    [quiet, snapshot, now, systemId, moment],
  );
  const arranged = arrangeMain(candidates, voices, { ...(moment ? { moment } : {}), opened });
  const mainAll = arranged.shown;
  const { on: focusing } = useFocusMode();
  const { task } = useNow();
  // Sem o Azure DevOps, os blocos só diriam "conecte": ficam os Primeiros passos e as tarefas.
  const starting = emptyCause(['azure'], snapshot.connections).kind === 'connect';
  const main = starting ? [] : mainAll;
  // Os blocos escolhidos antes de juntar os que viraram um só: o Fluxo ao vivo sabe se a Linha do tempo também foi escolhida.
  const allShown = shownBlocks([...chosen, ...extra], off);
  // Um bloco estreito sem par ao lado deixaria um buraco na direita: ele ocupa a largura toda.
  const narrow = main.filter((block) => !WIDE_BLOCKS.includes(block));
  const orphan = narrow.length % 2 === 1 ? narrow[narrow.length - 1] : undefined;
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 data-screen-title tabIndex={-1} className="flex items-center gap-2 font-heading text-title outline-none">
              <Sparkles aria-hidden className="size-5 text-kind-release" />
              {c.title}
            </h1>
            <span className="text-sm text-muted-foreground">
              <LiveClock />
            </span>
            {focusing ? null : <MomentChip />}
          </div>
          <WhatISeeBar />
        </div>
        {focusing || starting ? null : <DaySentenceLine />}
        <ActionBar />
      </header>
      {focusing ? (
        // No modo foco, só o bloco e a tarefa atual: o resto espera o fim.
        <FocusRoom>{task ? <CurrentTask task={task} /> : undefined}</FocusRoom>
      ) : (
        <>
          <RoleQuestion />
          <NoticeBanner />
          <SetupBanner />
          <FocusSummary />
          {(starting ? [] : top).map((block) => (
            <RoomBlock key={block} block={block} />
          ))}
          {starting ? null : <PinnedBlocks />}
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
                    <div key={block} className={cx('min-w-0', (WIDE_BLOCKS.includes(block) || main.length === 1 || block === orphan) && 'xl:col-span-2')}>
                      <RoomBlock block={block} shown={allShown} />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {starting ? null : <CalmLines calm={arranged.calm} later={arranged.later} />}
          {starting ? null : <CleanupSuggestion roomBlocks={[...top, ...side, ...candidates]} />}
        </>
      )}
    </div>
  );
}
