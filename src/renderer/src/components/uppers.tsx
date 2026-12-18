import { ChevronDown, Layers3 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { GroupBy, Upper, UpperChoice } from '@shared/domain/tasks/uppers';
import { GROUP_BYS } from '@shared/domain/tasks/uppers';
import { Button, Select, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ListSearch } from '@/components/pager';
import { CardTypeBadge, LevelDot, levelRow } from '@/components/card-tree';
import { t } from '@/textos';

/**
 * Filtrar e agrupar por Iniciativa e Épico (18/12, pedido do João): um botão
 * com as Iniciativas (e os Épicos de cada uma logo abaixo) para marcar, e o
 * "Agrupar" que junta a lista por Iniciativa ou por Épico. Servem para as
 * tarefas da pessoa e para "Todo o board".
 */

const u = t.tasksScreen.uppers;

function Line({ choice, checked, onToggle, inner }: { choice: UpperChoice; checked: boolean; onToggle: () => void; inner?: boolean }): ReactNode {
  return (
    <label className={cx('flex cursor-pointer items-center gap-2 rounded-md py-1 pr-1.5 text-sm hover:bg-muted', inner ? 'pl-6' : 'pl-1.5', choice.closed && 'text-muted-foreground')} data-upper={choice.id}>
      <Checkbox checked={checked} onCheckedChange={onToggle} />
      <LevelDot type={choice.type} />
      <span className="min-w-0 flex-1 truncate">{choice.title}</span>
      {choice.closed ? <span className="shrink-0 text-[0.6875rem]">{u.closed}</span> : null}
    </label>
  );
}

/** O botão "Iniciativa / Épico" com as escolhas num balão. */
export function UppersPick({ initiatives, epics, value, onChange }: { initiatives: readonly UpperChoice[]; epics: readonly UpperChoice[]; value: readonly number[]; onChange: (ids: number[]) => void }): ReactNode {
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const hits = (choice: UpperChoice): boolean => !wanted || choice.title.toLowerCase().includes(wanted) || String(choice.id).startsWith(wanted.replace(/^#/, ''));
  const toggle = (id: number): void => onChange(value.includes(id) ? value.filter((each) => each !== id) : [...value, id]);
  const known = new Set(initiatives.map((each) => each.id));
  const lonely = epics.filter((epic) => epic.parentId === undefined || !known.has(epic.parentId));
  const one = value.length === 1 ? [...initiatives, ...epics].find((each) => each.id === value[0])?.title : undefined;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant={value.length > 0 ? 'secondary' : 'ghost'} icon={<Layers3 aria-hidden className="size-3.5" />} aria-label={`${u.label}: ${u.summary(value.length, one)}`} title={u.labelHint} data-uppers-pick className="max-w-[16rem]">
          <span className="truncate">{u.summary(value.length, one)}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex max-h-[min(28rem,70dvh)] w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-1 overflow-y-auto p-2" aria-label={u.label}>
        {initiatives.length + epics.length > 8 ? <ListSearch label={u.search} value={search} onChange={setSearch} className="mb-1" /> : null}
        {initiatives.length + epics.length === 0 ? <p className="px-1.5 py-2 text-caption text-muted-foreground">{u.none}</p> : null}
        {initiatives.length > 0 ? <span className="px-1.5 pt-1 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">{u.initiatives}</span> : null}
        {initiatives.map((initiative) => {
          const inner = epics.filter((epic) => epic.parentId === initiative.id && hits(epic));
          if (!hits(initiative) && inner.length === 0) return null;
          return (
            <div key={initiative.id} className="flex flex-col">
              <Line choice={initiative} checked={value.includes(initiative.id)} onToggle={() => toggle(initiative.id)} />
              {inner.map((epic) => (
                <Line key={epic.id} choice={epic} inner checked={value.includes(epic.id)} onToggle={() => toggle(epic.id)} />
              ))}
            </div>
          );
        })}
        {lonely.some(hits) ? <span className="px-1.5 pt-2 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">{u.epicsAlone}</span> : null}
        {lonely.filter(hits).map((epic) => (
          <Line key={epic.id} choice={epic} checked={value.includes(epic.id)} onToggle={() => toggle(epic.id)} />
        ))}
        {value.length > 0 ? (
          <Button size="sm" variant="ghost" className="mt-1 self-start" onClick={() => onChange([])}>
            {u.clear}
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/** "Agrupar": sem grupo, por Iniciativa ou por Épico. */
export function GroupPick({ value, onChange }: { value: GroupBy; onChange: (by: GroupBy) => void }): ReactNode {
  return (
    <Select aria-label={u.group} value={value} onChange={(event) => onChange(event.target.value as GroupBy)} className="h-8 text-caption" wrapperClassName="w-auto" data-group-by>
      {GROUP_BYS.map((by) => (
        <option key={by} value={by}>
          {u.groupBy[by]}
        </option>
      ))}
    </Select>
  );
}

/** O cabeçalho de um grupo na lista: a Iniciativa ou o Épico, no tom do tipo, com quantos itens. */
export function GroupHeader({ upper, by, count }: { upper?: Upper; by: Exclude<GroupBy, 'none'>; count: number }): ReactNode {
  return (
    <li className={cx('flex items-center gap-2 px-4 py-1.5 text-sm font-semibold', upper ? levelRow(upper.type) : 'bg-muted/50 text-muted-foreground')} data-group={upper?.id ?? 'none'}>
      {upper ? <CardTypeBadge type={upper.type} /> : null}
      <span className="min-w-0 flex-1 truncate">{upper ? upper.title : by === 'initiative' ? u.noInitiative : u.noEpic}</span>
      <span className="shrink-0 text-caption font-normal text-muted-foreground tabular-nums">{u.count(count)}</span>
    </li>
  );
}
