import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Link2, SquareKanban } from 'lucide-react';
import { boardChoices, mySystemIds, openTasksByBoard, toggleBoard, unlinkedBoards } from '@shared/domain/connections/my-boards';
import type { BoardRef } from '@shared/domain/connections/my-boards';
import { Button, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Meus boards", no cabeçalho (18/12): o projeto que guarda os cards tem
 * vários boards, e cada pessoa trabalha em alguns. Marcar os seus separa o app
 * inteiro (`domain/connections/my-boards`). Com um board só, não há o que escolher.
 */
export function MyBoardsButton({ compact }: { compact: boolean }): ReactNode {
  const { api, fullSnapshot, notify } = useApp();
  const [shown, setShown] = useState(false);
  const w = t.myBoards;
  const choices = boardChoices(fullSnapshot);
  if (choices.length < 2) return null;

  const mine = mySystemIds(fullSnapshot);
  const isChosen = (systemIds: readonly string[]): boolean => !mine || systemIds.some((id) => mine.has(id));
  const chosen = choices.filter((choice) => isChosen(choice.systems.map((system) => system.id))).length;
  const counts = openTasksByBoard(fullSnapshot);
  const hiddenTasks = choices.filter((choice) => !isChosen(choice.systems.map((system) => system.id))).reduce((sum, choice) => sum + (counts.get(choice.key) ?? 0), 0);
  const unlinked = unlinkedBoards(fullSnapshot);
  // Com um board só, o botão diz qual.
  const only = chosen === 1 ? choices.find((choice) => isChosen(choice.systems.map((system) => system.id))) : undefined;
  const shownText = only ? only.board || w.defaultTeam : w.button(chosen, choices.length);
  const label = `${w.label}: ${shownText}`;

  const save = async (next: BoardRef[] | undefined): Promise<void> => {
    await api.saveSettings({ myBoards: next });
    const total = next?.length ?? choices.length;
    notify(w.saved(total, choices.length));
  };

  return (
    <Popover open={shown} onOpenChange={setShown}>
      <Tooltip label={label}>
        <PopoverTrigger asChild>
          <Button
            aria-label={label}
            data-testid="my-boards"
            data-chosen={chosen}
            icon={<SquareKanban aria-hidden className={cx('size-4', chosen < choices.length && 'text-primary')} />}
            className={cx('shrink-0', compact && 'relative w-9 px-0')}
          >
            {compact ? (
              // Num espaço curto, o número no canto diz que há uma escolha.
              chosen < choices.length ? (
                <span aria-hidden className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-primary text-[10px] leading-none font-semibold text-primary-foreground">
                  {chosen}
                </span>
              ) : null
            ) : (
              <>
                <span className="max-w-[9rem] truncate">{shownText}</span>
                <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
              </>
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-1.5rem))] p-0" aria-label={w.title} data-testid="my-boards-panel">
        <div className="flex items-start justify-between gap-2 border-b border-border px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{w.title}</p>
            <p className="mt-0.5 text-caption text-muted-foreground">{w.hint}</p>
          </div>
          {chosen < choices.length ? (
            <Button size="sm" variant="ghost" onClick={() => void save(undefined)} className="shrink-0" data-testid="my-boards-all">
              {w.all}
            </Button>
          ) : null}
        </div>
        <ul className="flex max-h-80 flex-col gap-0.5 overflow-y-auto p-1.5">
          {choices.map((choice) => {
            const on = isChosen(choice.systems.map((system) => system.id));
            const name = choice.board || w.defaultTeam;
            // O sistema só aparece quando o nome dele não é o do board.
            const systems = choice.systems.map((system) => system.name).filter((each) => each.trim().toLowerCase() !== name.trim().toLowerCase());
            const open = counts.get(choice.key) ?? 0;
            return (
              <li key={choice.key}>
                <label
                  data-board={choice.board}
                  className={cx(
                    'flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 hover:bg-muted',
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-primary',
                  )}
                >
                  <Checkbox
                    checked={on}
                    onCheckedChange={(checked) => void save(toggleBoard(fullSnapshot, choice, checked === true))}
                    className="focus-visible:outline-none"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={cx('truncate text-sm', on ? 'font-medium' : 'text-muted-foreground')}>{name}</span>
                    {systems.length > 0 ? <span className="truncate text-caption text-muted-foreground">{systems.join(' · ')}</span> : null}
                  </span>
                  {open > 0 ? <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{w.open(open)}</span> : null}
                </label>
              </li>
            );
          })}
        </ul>
        {hiddenTasks > 0 || unlinked.length > 0 ? (
          <div className="flex flex-col gap-1.5 border-t border-border px-3.5 py-2.5 text-caption text-muted-foreground">
            {hiddenTasks > 0 ? <p data-testid="my-boards-hidden">{w.hidden(hiddenTasks)}</p> : null}
            {unlinked.length > 0 ? (
              <p className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate" title={unlinked.join(', ')}>
                  {w.unlinked(unlinked.length)}
                </span>
                <a href={hrefFor({ screen: 'connections' })} onClick={() => setShown(false)} className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline">
                  <Link2 aria-hidden className="size-3.5" />
                  {w.link}
                </a>
              </p>
            ) : null}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

