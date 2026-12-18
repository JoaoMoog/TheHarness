import { BeforeStartLine } from '@/components/agent-solve';
import { EsteiraBoard } from '@/components/esteira';
import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { canCollapse, hiddenCount, ownBlocks, visibleBlocks } from '@shared/domain/control/layout';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { ROOM_ROLES, layoutForRole, matchesRole, shouldAskRole } from '@shared/domain/control/roles';
import { WhatISee, roleLayout } from '@/components/what-i-see';
import { SizedBlock, resetBlockSizes } from '@/components/sized-block';
import { Button, Modal, cx, useDismiss } from '@/components/kit';
import { useNow } from '@/components/now';
import { useApp } from '@/lib/app';
import { useRoomLayout } from '@/lib/room-layout';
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
import { ActionBar, LiveClock } from './actions';
import { CurrentTask, MyTasks } from './my-tasks';
import { RoomKpis } from './kpis';
import { DatadogServices } from '@/components/datadog-services';
import { CleanupSuggestion } from './cleanup';
import { markBlockUsed } from '@/lib/usage';
import { CalmLines, NowCard } from './now';
import { arrangeMain, roomVoices } from '@shared/domain/control/calm';
import type { BlockVoice } from '@shared/domain/control/calm';
import { ROOM_BLOCKS, isQuiet } from '@shared/domain/control/layout';
import { useOpenedBlocks } from '@/lib/room-day';
import { useMemo, useState } from 'react';
import { emptyCause } from '@shared/domain/help/empty';
import { DoneTodayLine, LaterLine, OrderChangeLine, ParkedLine, TodayList, WholeRoomToggle, useOneThing, useWholeRoom } from '@/components/thread';

/* --------------------------------------------------------------------- a tela */

/** Os nomes, para o canto de tamanho, do que não é bloco da lista da Sala (a esteira, as subidas, a tarefa atual). */
const sizeNames = t.organize.room.resize.names;

/** O que cada bloco da Sala mostra. */
const ROOM_BLOCK_VIEW: Record<RoomBlockId, (props: { shown: readonly RoomBlockId[] }) => ReactNode> = {
  needsMe: NowCard,
  tasks: MyTasks,
  team: TeamPanel,
  // Mora dentro do "Agora" (NowCard): veja INSIDE_NOW.
  incidents: () => null,
  // A Saúde por repositório saiu na 0.109.0: os serviços do Datadog ficam sozinhos.
  services: () => <DatadogServices />,
  awsCost: AwsCostPanel,
};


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
              change((current) => ({ ...layoutForRole(role), ...(current.quiet === false ? { quiet: false as const } : {}) }));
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
          <Button variant="ghost" icon={<RotateCcw aria-hidden className="size-4" />}
            onClick={() => {
              change((current) => roleLayout(current));
              resetBlockSizes();
            }}
          >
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
function RoomBlock({ block, shown = [], sized = true }: { block: RoomBlockId; shown?: readonly RoomBlockId[]; sized?: boolean }): ReactNode {
  const View = ROOM_BLOCK_VIEW[block];
  const [collapsed, setCollapsed] = useRememberedFlag(`sala-recolhido:${block}`);
  // Acabou de voltar (Mostrar): entra devagar, para a pessoa ver onde ele apareceu.
  const [justShown, setJustShown] = useState(false);
  const r = t.organize.room;
  const name = t.roomLayout.block[block];
  if (!canCollapse(block)) {
    return sized ? (
      <SizedBlock id={block} name={name}>
        <View shown={shown} />
      </SizedBlock>
    ) : (
      <View shown={shown} />
    );
  }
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
  const collapse = (
    <button
      type="button"
      data-collapse
      aria-label={r.collapse(name)}
      aria-expanded
      title={r.collapse(name)}
      onClick={() => setCollapsed(true)}
      className="absolute top-2.5 right-2.5 z-20 grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <ChevronUp aria-hidden className="size-4" />
    </button>
  );
  return (
    // Um clique dentro do bloco conta como uso (a limpeza sugerida só oferece esconder o que ninguém toca).
    <div data-room-block={block} data-just-shown={justShown || undefined} onPointerDownCapture={() => markBlockUsed(block)} className="relative min-w-0">
      {sized ? (
        <SizedBlock id={block} name={name} overlay={collapse}>
          <View shown={shown} />
        </SizedBlock>
      ) : (
        <>
          <View shown={shown} />
          {collapse}
        </>
      )}
    </div>
  );
}

/**
 * A coluna da esquerda em abas: Minhas tarefas e O time, um de cada vez. A aba aberta fica lembrada. Com um bloco só, não há abas.
 */
function SideColumn({ blocks }: { blocks: readonly RoomBlockId[] }): ReactNode {
  const [tab, setTab] = useRemembered('sala-coluna', blocks);
  const r = t.organize.room;
  // A coluna inteira muda de tamanho junto: a largura vai para a grade da Sala (0.103.0).
  const sideName = r.resize.names.side!;
  if (blocks.length === 1) {
    return (
      <SizedBlock id="side" name={sideName} column>
        <RoomBlock block={blocks[0]!} sized={false} />
      </SizedBlock>
    );
  }
  return (
    <SizedBlock id="side" name={sideName} column>
      <Tabs value={tab} onValueChange={(value) => setTab(value as RoomBlockId)} className="flex min-w-0 flex-col gap-3">
        <TabsList aria-label={r.sideLabel} data-tour="sideTabs" className="h-9 shrink-0 overflow-x-auto [scrollbar-width:none]">
          {blocks.map((block) => (
            <TabsTrigger key={block} value={block} data-side-tab={block} onClick={() => markBlockUsed(block)} className="shrink-0 whitespace-nowrap">
              {r.side[block] ?? t.roomLayout.block[block]}
            </TabsTrigger>
          ))}
        </TabsList>
        {blocks.map((block) => (
          <TabsContent key={block} value={block} className="min-w-0">
            <RoomBlock block={block} sized={false} />
          </TabsContent>
        ))}
      </Tabs>
    </SizedBlock>
  );
}

/**
 * A Sala com "uma coisa por vez": os erros em produção numa linha (eles nunca
 * esperam), a ordem que mudou, a tarefa deixada para voltar, a tarefa atual
 * com o próximo passo, as de hoje e o que ficou para depois. Nada de números
 * grandes: o resto está em "Ver a Sala inteira" e em Minhas tarefas.
 */
function OneThingRoom({ task }: { task?: Task }): ReactNode {
  return (
    <div data-one-thing className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <NoticeBanner />
      <FocusSummary />
      <OrderChangeLine />
      <ParkedLine />
      <BeforeStartLine />
      <SizedBlock id="esteira" name={sizeNames.esteira!}>
        <EsteiraBoard />
      </SizedBlock>
      {task ? (
        <SizedBlock id="current" name={sizeNames.current!}>
          <CurrentTask task={task} single />
        </SizedBlock>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">{t.foco.room.nothing}</p>
      )}
      <SizedBlock id="today" name={sizeNames.today!}>
        <TodayList />
      </SizedBlock>
      <LaterLine />
      <DoneTodayLine />
    </div>
  );
}

export function ControlRoomScreen(): ReactNode {
  const [layout] = useRoomLayout();
  // O que a pessoa escondeu em Ajustes › Funções some da Sala, em qualquer jeito.
  const off = useHiddenFunctions();
  const top = ownBlocks(shownBlocks(visibleBlocks(layout, 'top'), off));
  const side = ownBlocks(shownBlocks(visibleBlocks(layout, 'side'), off));
  const { snapshot, now, systemId } = useApp();
  const quiet = isQuiet(layout);
  const [opened] = useOpenedBlocks();
  const chosen = visibleBlocks(layout, 'main');
  const candidates = ownBlocks(shownBlocks(chosen, off));
  const voices = useMemo(
    () => (quiet ? roomVoices(snapshot, { now, systemId }) : (Object.fromEntries(ROOM_BLOCKS.map((block) => [block, { kind: 'speaks' }])) as Record<RoomBlockId, BlockVoice>)),
    [quiet, snapshot, now, systemId],
  );
  const arranged = arrangeMain(candidates, voices, { opened });
  const mainAll = arranged.shown;
  const { on: focusing } = useFocusMode();
  const { task } = useNow();
  // Sem o Azure DevOps, os blocos só diriam "conecte": ficam os Primeiros passos e as tarefas.
  const starting = emptyCause(['azure'], snapshot.connections).kind === 'connect';
  const main = starting ? [] : mainAll;
  // Os blocos escolhidos antes de juntar os que viraram um só: o Fluxo ao vivo sabe se a Linha do tempo também foi escolhida.
  const allShown = shownBlocks(chosen, off);
  const oneThing = useOneThing();
  const [whole] = useWholeRoom();
  // Uma coisa por vez (o padrão): a tarefa atual, o próximo passo e as de hoje. "Ver a Sala inteira" mostra o resto.
  const single = oneThing && !whole && !starting;
  // A Sala inteira cabe numa tela só (0.110.0, pedido do João: "ver todas as funcionalidades sem precisar scrollar"):
  // na tela larga, as colunas ocupam o resto da altura e cada uma rola por dentro.
  const fit = !single && !focusing;
  return (
    <div className={cx('flex flex-col gap-4', fit && 'xl:min-h-0 xl:flex-1')} data-room-fit={fit || undefined}>
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 data-screen-title tabIndex={-1} className="flex items-center gap-2 font-heading text-title outline-none">
              <Sparkles aria-hidden className="size-5 text-kind-release" />
              {c.title}
            </h1>
            <span className="text-sm text-muted-foreground">
              <LiveClock />
            </span>
          </div>
          {/* As ações na mesma linha do título: uma linha a menos antes do que importa. */}
          <span className="flex flex-wrap items-center gap-2">
            {oneThing && !starting ? <WholeRoomToggle /> : null}
            {single ? null : <WhatISeeBar />}
            <ActionBar />
          </span>
        </div>
        {/* Os indicadores (0.109.0): no lugar da frase do dia, dos erros em produção numa linha e da faixa das Subidas. */}
        {focusing || starting ? null : <RoomKpis />}
      </header>
      {single && !focusing ? (
        <OneThingRoom task={task} />
      ) : focusing ? (
        // No modo foco, só o bloco e a tarefa atual: o resto espera o fim.
        <FocusRoom>{task ? <CurrentTask task={task} single /> : undefined}</FocusRoom>
      ) : (
        <>
          <RoleQuestion />
          <NoticeBanner />
          <SizedBlock id="esteira" name={sizeNames.esteira!}>
            <EsteiraBoard />
          </SizedBlock>
          <SetupBanner />
          <FocusSummary />
          {(() => {
            // Três colunas na tela larga (0.110.0): as tarefas, o "Agora" no meio e o resto (Datadog, custo, o que foi fixado, "Tudo certo") à direita.
            // Cada coluna rola por dentro, para a Sala inteira caber na tela sem rolar a página.
            const now = starting ? [] : top;
            const extras = !starting;
            const third = main.length > 0 || extras;
            if (side.length === 0 && now.length === 0 && main.length === 0) return null;
            const tabsOffset = side.length > 1;
            // No notebook (xl), o "Agora" e o resto dividem a coluna da direita; no monitor grande (2xl), cada um tem a sua.
            const both = now.length > 0 && third;
            return (
              <div
                data-room-grid
                className={cx(
                  'grid grid-cols-1 items-start gap-4 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] xl:items-stretch',
                  side.length > 0
                    ? cx('xl:grid-cols-[var(--sala-esquerda,minmax(22rem,30rem))_minmax(0,1fr)]', both && '2xl:grid-cols-[var(--sala-esquerda,minmax(22rem,30rem))_minmax(0,1.5fr)_minmax(0,1fr)]')
                    : both && '2xl:grid-cols-2',
                )}
              >
                {side.length > 0 ? (
                  <div data-room-left className="flex min-w-0 flex-col gap-4 xl:min-h-0 xl:overflow-y-auto xl:pr-3">
                    <SideColumn blocks={side} />
                  </div>
                ) : null}
                <div className={cx('flex min-w-0 flex-col gap-4 xl:min-h-0 xl:overflow-y-auto xl:pr-1 2xl:contents', tabsOffset && 'xl:mt-12')}>
                  {now.length > 0 ? (
                    <div data-room-now className={cx('flex min-w-0 flex-col gap-4 2xl:min-h-0 2xl:overflow-y-auto 2xl:pr-1', tabsOffset && '2xl:mt-12')}>
                      {now.map((block) => (
                        <div key={block} className="min-w-0">
                          <RoomBlock block={block} shown={allShown} />
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {third ? (
                    <div data-room-right className={cx('flex min-w-0 flex-col gap-4 2xl:min-h-0 2xl:overflow-y-auto 2xl:pr-1', tabsOffset && '2xl:mt-12')}>
                      {main.map((block) => (
                        <div key={block} className="min-w-0">
                          <RoomBlock block={block} shown={allShown} />
                        </div>
                      ))}
                      {extras ? <PinnedBlocks /> : null}
                      {extras ? <CalmLines calm={arranged.calm} /> : null}
                      {extras ? <CleanupSuggestion roomBlocks={[...top, ...side, ...candidates]} /> : null}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}
