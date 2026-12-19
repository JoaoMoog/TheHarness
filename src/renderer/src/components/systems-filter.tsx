import { useState } from 'react';
import type { ReactNode } from 'react';
import { Activity, Boxes, ChevronDown, Crosshair, FolderGit2, Link2, SquareKanban } from 'lucide-react';
import { datadogServicesOf, mySystemIds, openTasksBySystem, toggleSystem, unlinkedBoards } from '@shared/domain/connections/my-boards';
import { Button, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * O filtro do alto (19/12): os sistemas em que a pessoa trabalha. Marcar um
 * (Pagamentos) mostra tudo dele no app inteiro: os cards do board dele no
 * projeto compartilhado, o código, as pipelines, as Subidas e os serviços no
 * Datadog (`domain/connections/my-boards`). Com um sistema só, não há o que escolher.
 */
export function SystemsButton({ compact }: { compact: boolean }): ReactNode {
  const { api, fullSnapshot, notify } = useApp();
  const [shown, setShown] = useState(false);
  const w = t.systemsFilter;
  const systems = fullSnapshot.systems;
  if (systems.length < 2) return null;

  const mine = mySystemIds(fullSnapshot);
  const isOn = (id: string): boolean => !mine || mine.has(id);
  const chosen = systems.filter((system) => isOn(system.id));
  const counts = openTasksBySystem(fullSnapshot);
  const hiddenTasks = systems.filter((system) => !isOn(system.id)).reduce((sum, system) => sum + (counts.get(system.id) ?? 0), 0);
  const unlinked = unlinkedBoards(fullSnapshot);
  const text = chosen.length === 1 ? chosen[0]!.name : w.button(chosen.length, systems.length);
  const label = `${w.label}: ${text}`;
  const filtered = chosen.length < systems.length;

  const save = async (next: string[] | undefined): Promise<void> => {
    // A escolha por sistema substitui a antiga, por board.
    await api.saveSettings({ mySystems: next, myBoards: undefined });
    notify(w.saved(systems.filter((system) => next?.includes(system.id)).map((system) => system.name), systems.length));
  };

  return (
    <Popover open={shown} onOpenChange={setShown}>
      <Tooltip label={label}>
        <PopoverTrigger asChild>
          <Button
            aria-label={label}
            data-testid="systems-filter"
            data-chosen={chosen.length}
            icon={<Boxes aria-hidden className={cx('size-4', filtered && 'text-primary')} />}
            className={cx('shrink-0', compact && 'relative w-9 px-0')}
          >
            {compact ? (
              // Num espaço curto, o número no canto diz que há uma escolha.
              filtered ? (
                <span aria-hidden className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-primary text-[10px] leading-none font-semibold text-primary-foreground">
                  {chosen.length}
                </span>
              ) : null
            ) : (
              <>
                <span className="max-w-[11rem] truncate">{text}</span>
                <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
              </>
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" className="w-[min(23rem,calc(100vw-1.5rem))] p-0" aria-label={w.title} data-testid="systems-filter-panel">
        <div className="flex items-start justify-between gap-2 border-b border-border px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{w.title}</p>
            <p className="mt-0.5 text-caption text-muted-foreground">{w.hint}</p>
          </div>
          {filtered ? (
            <Button size="sm" variant="ghost" onClick={() => void save(undefined)} className="shrink-0" data-testid="systems-filter-all">
              {w.all}
            </Button>
          ) : null}
        </div>
        <ul className="flex max-h-[min(24rem,60vh)] flex-col gap-0.5 overflow-y-auto p-1.5">
          {systems.map((system) => {
            const on = isOn(system.id);
            const open = counts.get(system.id) ?? 0;
            const repositories = system.repositoryIds.length;
            const datadog = fullSnapshot.connections.some((connection) => connection.id === 'datadog' && connection.status === 'connected')
              ? datadogServicesOf(system, fullSnapshot.repositories).length
              : 0;
            return (
              <li key={system.id} data-system={system.name} className="group flex items-center gap-1 rounded-md hover:bg-muted">
                <label
                  className={cx(
                    'flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2',
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-primary',
                  )}
                >
                  <Checkbox
                    checked={on}
                    onCheckedChange={(checked) => void save(toggleSystem(fullSnapshot, system.id, checked === true))}
                    className="focus-visible:outline-none"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={cx('truncate text-sm', on ? 'font-medium' : 'text-muted-foreground')}>{system.name}</span>
                    {/* Onde mora cada coisa dele, em ícones: o board, o código e o Datadog. */}
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption text-muted-foreground">
                      {system.cards.azureProject ? (
                        <span className="inline-flex min-w-0 items-center gap-1" title={`${system.cards.azureProject} › ${system.cards.board || w.defaultTeam}`}>
                          <SquareKanban aria-hidden className="size-3.5 shrink-0" />
                          <span className="truncate">{system.cards.board || w.defaultTeam}</span>
                        </span>
                      ) : null}
                      {repositories > 0 ? (
                        <span className="inline-flex items-center gap-1" title={w.repositories(repositories)}>
                          <FolderGit2 aria-hidden className="size-3.5 shrink-0" />
                          <span className="tabular-nums">{repositories}</span>
                          <span className="sr-only">{w.repositories(repositories)}</span>
                        </span>
                      ) : null}
                      {datadog > 0 ? (
                        <span className="inline-flex items-center gap-1" title={w.datadog(datadog)}>
                          <Activity aria-hidden className="size-3.5 shrink-0" />
                          <span className="tabular-nums">{datadog}</span>
                          <span className="sr-only">{w.datadog(datadog)}</span>
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {open > 0 ? <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{w.open(open)}</span> : null}
                </label>
                {/* "Só este": um clique para ver só aquele sistema. */}
                <Tooltip label={w.onlyOf(system.name)}>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={w.onlyOf(system.name)}
                    data-testid="systems-filter-only"
                    icon={<Crosshair aria-hidden className="size-3.5" />}
                    onClick={() => {
                      void save([system.id]);
                      setShown(false);
                    }}
                    className="mr-1 w-8 shrink-0 px-0 opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
                  />
                </Tooltip>
              </li>
            );
          })}
        </ul>
        {hiddenTasks > 0 || unlinked.length > 0 ? (
          <div className="flex flex-col gap-1.5 border-t border-border px-3.5 py-2.5 text-caption text-muted-foreground">
            {hiddenTasks > 0 ? <p data-testid="systems-filter-hidden">{w.hidden(hiddenTasks)}</p> : null}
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
