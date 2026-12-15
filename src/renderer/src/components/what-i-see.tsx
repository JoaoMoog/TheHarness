import { ChevronDown, ChevronUp, Eye } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { BLOCK_COLUMN, ROOM_COLUMNS, blocksIn, followsDay, isQuiet, moveBlock, withoutNowParts, setFollowDay, setQuiet, toggleBlock, visibleBlocks } from '@shared/domain/control/layout';
import type { RoomBlockId, RoomLayout } from '@shared/domain/control/layout';
import { DEFAULT_LAYOUT } from '@shared/domain/control/layout';
import { layoutForRole } from '@shared/domain/control/roles';
import { LISTED_FUNCTIONS, blockOnlyFunction, isBlockHidden, screenFunctionOfBlock, toggleFunction } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { Button, Disclosure, Pill, Switch, cx } from '@/components/kit';
import { RolePicker } from '@/components/room-role';
import { useApp } from '@/lib/app';
import { useHiddenFunctionsState } from '@/lib/functions';
import { useRoomLayout } from '@/lib/room-layout';
import { t } from '@/textos';

/**
 * "O que eu vejo" (0.36.0): um lugar só para o que aparece no app. Em cima, o
 * papel, que monta a Sala; embaixo, cada bloco da Sala com uma chave e a
 * ordem, as telas e funções que dá para esconder, e por último como a Sala se
 * comporta (calma, acompanhando o dia). Antes eram cinco chaves em três
 * lugares: o modo (Simples, Completa, Do meu jeito), o papel, a Sala calma,
 * "acompanha o dia" e Ajustes › Funções.
 *
 * A mesma lista aparece na janela da Sala e em Ajustes › O que eu vejo.
 */

const w = t.whatISee;
const l = t.roomLayout;

/** A Sala do papel (ou a de fábrica), guardando como a pessoa deixou a Sala calma e a que acompanha o dia. */
export function roleLayout(current: RoomLayout): RoomLayout {
  const base = current.role ? layoutForRole(current.role) : DEFAULT_LAYOUT;
  return { ...base, ...(current.quiet === false ? { quiet: false as const } : {}), ...(current.followDay === false ? { followDay: false as const } : {}) };
}

function BlockRows({ layout, off, onToggle, onMove }: { layout: RoomLayout; off: readonly AppFunctionId[]; onToggle: (block: RoomBlockId, show: boolean) => void; onMove: (block: RoomBlockId, direction: -1 | 1) => void }): ReactNode {
  return (
    <>
      {ROOM_COLUMNS.map((column) => {
        const blocks = withoutNowParts(blocksIn(layout, column));
        if (blocks.length === 0) return null;
        const visible = new Set(visibleBlocks(layout, column));
        return (
          <section key={column} aria-labelledby={`what-i-see-${column}`} className="flex flex-col gap-2">
            <h4 id={`what-i-see-${column}`} className="text-caption font-medium text-muted-foreground">
              {l.column[column]}
            </h4>
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {blocks.map((block, index) => {
                const name = l.block[block];
                const id = `what-i-see-block-${block}`;
                // Um bloco que vem com uma tela (o custo da AWS com Custos) só liga quando a tela está ligada.
                const owner = screenFunctionOfBlock(block);
                const lockedBy = owner && off.includes(owner) ? owner : undefined;
                const shown = visible.has(block) && !isBlockHidden(block, off);
                return (
                  <li key={block} className="flex items-center gap-3 px-3 py-2" data-what-i-see-block={block}>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span id={id} className={cx('text-sm', !shown && 'text-muted-foreground')}>
                        {name}
                      </span>
                      {lockedBy ? <span className="text-caption text-muted-foreground">{w.lockedBy(t.functions.names[lockedBy])}</span> : null}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" className="w-8 px-0" aria-label={l.up(name)} title={l.up(name)} disabled={index === 0} onClick={() => onMove(block, -1)} icon={<ChevronUp aria-hidden className="size-4" />} />
                      <Button
                        size="sm"
                        variant="ghost"
                        className="w-8 px-0"
                        aria-label={l.down(name)}
                        title={l.down(name)}
                        disabled={index === blocks.length - 1}
                        onClick={() => onMove(block, 1)}
                        icon={<ChevronDown aria-hidden className="size-4" />}
                      />
                    </div>
                    <Switch checked={shown} disabled={Boolean(lockedBy)} onChange={(show) => onToggle(block, show)} labelledBy={id} />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function FunctionRows({ off, onToggle }: { off: readonly AppFunctionId[]; onToggle: (id: AppFunctionId, show: boolean) => void }): ReactNode {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {LISTED_FUNCTIONS.map((fn) => {
        const id = `what-i-see-fn-${fn.id}`;
        const shown = !off.includes(fn.id);
        return (
          <li key={fn.id} className="flex items-start gap-3 px-3 py-2.5" data-what-i-see-function={fn.id}>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span id={id} className={cx('text-sm font-medium', !shown && 'text-muted-foreground')}>
                  {t.functions.names[fn.id]}
                </span>
                {shown ? null : <Pill tone="neutral">{t.functions.hiddenNow}</Pill>}
              </span>
              <span className="text-caption text-muted-foreground">{t.functions.does[fn.id]}</span>
            </span>
            <Switch checked={shown} onChange={(show) => onToggle(fn.id, show)} labelledBy={id} />
          </li>
        );
      })}
    </ul>
  );
}

/** A lista inteira de "O que eu vejo". */
export function WhatISee(): ReactNode {
  const { notify } = useApp();
  const [layout, changeLayout] = useRoomLayout();
  const [off, changeOff] = useHiddenFunctionsState();
  const headingId = useId();
  const hiddenBlocks = withoutNowParts(ROOM_COLUMNS.flatMap((column) => blocksIn(layout, column))).filter(
    (block) => !visibleBlocks(layout, BLOCK_COLUMN[block]).includes(block) || isBlockHidden(block, off),
  ).length;
  const hiddenScreens = LISTED_FUNCTIONS.filter((fn) => off.includes(fn.id)).length;

  function toggleBlockAndFunction(block: RoomBlockId, show: boolean): void {
    changeLayout((current) => toggleBlock(current, block, show));
    // Um bloco que é a função inteira (o time, o Meu dia...) liga e desliga a função junto: some também do passeio e da busca.
    const fn = blockOnlyFunction(block);
    if (fn) changeOff((current) => toggleFunction(current, fn, show));
  }

  function showEverything(): void {
    changeOff(() => []);
    changeLayout((current) => ({ ...current, mode: 'custom', hidden: [] }));
    notify(w.allShown);
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <RolePicker />

      <section aria-labelledby={`${headingId}-blocks`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h3 id={`${headingId}-blocks`} className="text-sm font-semibold">
              {w.blocksTitle}
            </h3>
            <p className="text-caption text-muted-foreground" role="status">
              {w.summary(hiddenBlocks, hiddenScreens)}
            </p>
          </div>
          <Button size="sm" icon={<Eye aria-hidden className="size-4" />} disabled={hiddenBlocks === 0 && hiddenScreens === 0} onClick={showEverything}>
            {w.showAll}
          </Button>
        </div>
        <BlockRows layout={layout} off={off} onToggle={toggleBlockAndFunction} onMove={(block, direction) => changeLayout((current) => moveBlock(current, block, direction))} />
      </section>

      <section aria-labelledby={`${headingId}-screens`} className="flex flex-col gap-2">
        <div>
          <h3 id={`${headingId}-screens`} className="text-sm font-semibold">
            {w.screensTitle}
          </h3>
          <p className="text-caption text-muted-foreground">{w.screensIntro}</p>
        </div>
        <FunctionRows
          off={off}
          onToggle={(id, show) => {
            changeOff((current) => toggleFunction(current, id, show));
            notify(t.functions.done(t.functions.names[id], show));
          }}
        />
      </section>

      <Disclosure summary={w.behaviour}>
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          <li className="flex items-start gap-3 px-3 py-2.5">
            <span className="flex min-w-0 flex-1 flex-col">
              <span id={`${headingId}-quiet`} className="text-sm">
                {t.sala.settings.quiet}
              </span>
              <span className="text-caption text-muted-foreground">{t.sala.settings.quietHint}</span>
            </span>
            <Switch checked={isQuiet(layout)} onChange={(on) => changeLayout((current) => setQuiet(current, on))} labelledBy={`${headingId}-quiet`} />
          </li>
          <li className="flex items-start gap-3 px-3 py-2.5">
            <span className="flex min-w-0 flex-1 flex-col">
              <span id={`${headingId}-follow`} className="text-sm">
                {t.sala.settings.followDay}
              </span>
              <span className="text-caption text-muted-foreground">{t.sala.settings.followDayHint}</span>
            </span>
            <Switch checked={followsDay(layout)} onChange={(on) => changeLayout((current) => setFollowDay(current, on))} labelledBy={`${headingId}-follow`} />
          </li>
        </ul>
      </Disclosure>
    </div>
  );
}
