import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { DoneCheck, DoneItem, DoneLists, WorkKind } from '@shared/domain/model';
import { WORK_KINDS } from '@shared/domain/ai/flows';
import { DEFAULT_DONE_LISTS, DONE_CHECKS, doneListsOf, newDoneItemId } from '@shared/domain/quality/done';
import { Button, Panel, Segmented, Select, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const ICON_BUTTON = 'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent';

/**
 * "O que é pronto": a lista de cada tipo de card, editável. Cada item diz o que
 * precisa estar feito e quem confere: o Maestro (testes, revisão, roteiro…) ou
 * a pessoa, que marca na aba Qualidade da tarefa. Tudo é salvo na hora.
 */
export function DoneListsPanel(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const s = t.quality.settings;
  const [kind, setKind] = useState<WorkKind>('feature');
  const lists = doneListsOf(snapshot.settings);
  const items = lists[kind];
  const custom = snapshot.settings.doneLists?.[kind] !== undefined;
  const titleId = useId();

  function save(next: DoneItem[]): void {
    const mine: Partial<DoneLists> = { ...snapshot.settings.doneLists, [kind]: next };
    void api.saveSettings({ doneLists: mine });
  }

  function reset(): void {
    const mine: Partial<DoneLists> = { ...snapshot.settings.doneLists };
    delete mine[kind];
    void api.saveSettings({ doneLists: Object.keys(mine).length > 0 ? mine : undefined });
    notify(s.restored);
  }

  function move(index: number, by: -1 | 1): void {
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + by, 0, moved);
    save(next);
  }

  return (
    <Panel aria-labelledby="done-lists-title" className="max-w-3xl">
      <div className="flex flex-col gap-1 px-5 pt-4">
        <h2 id="done-lists-title" className="font-heading text-base font-semibold">
          {s.title}
        </h2>
        <p className="text-sm text-muted-foreground">{s.hint}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <Segmented
          label={s.title}
          value={kind}
          onChange={setKind}
          options={WORK_KINDS.map((each) => ({ value: each, label: s.kinds[each] }))}
        />
        {custom ? <span className="text-caption text-muted-foreground">{s.custom}</span> : null}
      </div>
      <p id={titleId} className="sr-only">
        {s.kinds[kind]}
      </p>
      {items.length === 0 ? (
        <p className="mx-5 mt-4 rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">{s.empty}</p>
      ) : (
        <ol aria-labelledby={titleId} className="mt-3 flex flex-col divide-y divide-border border-y border-border">
          {items.map((item, index) => (
            <DoneItemRow
              key={`${kind}:${item.id}`}
              item={item}
              first={index === 0}
              last={index === items.length - 1}
              onChange={(changed) => save(items.map((each) => (each.id === item.id ? changed : each)))}
              onRemove={() => save(items.filter((each) => each.id !== item.id))}
              onMove={(by) => move(index, by)}
            />
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-2 px-5 py-4">
        <Button
          size="sm"
          disabled={items.length >= 15}
          onClick={() => save([...items, { id: newDoneItemId(kind, items), label: s.newItem, check: 'manual' }])}
        >
          <Plus aria-hidden className="size-4" />
          {s.add}
        </Button>
        {custom ? (
          <Button size="sm" variant="ghost" onClick={reset}>
            <RotateCcw aria-hidden className="size-4" />
            {s.reset}
          </Button>
        ) : null}
        <span className="ml-auto text-caption text-muted-foreground">{t.quality.settings.factoryCount(DEFAULT_DONE_LISTS[kind].length)}</span>
      </div>
    </Panel>
  );
}

function DoneItemRow({
  item,
  first,
  last,
  onChange,
  onRemove,
  onMove,
}: {
  item: DoneItem;
  first: boolean;
  last: boolean;
  onChange: (item: DoneItem) => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
}): ReactNode {
  const s = t.quality.settings;
  const [label, setLabel] = useState(item.label);
  const ids = { label: useId(), check: useId() };
  const commit = (): void => {
    const text = label.trim();
    if (!text) return setLabel(item.label);
    if (text !== item.label) onChange({ ...item, label: text });
  };
  return (
    <li className="flex flex-wrap items-end gap-x-3 gap-y-2 px-5 py-3">
      <label htmlFor={ids.label} className="flex min-w-0 flex-[3] basis-56 flex-col gap-1">
        <span className="text-caption text-muted-foreground">{s.label}</span>
        <TextInput
          id={ids.label}
          value={label}
          maxLength={120}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
        />
      </label>
      <label htmlFor={ids.check} className="flex min-w-0 flex-[2] basis-64 flex-col gap-1">
        <span className="text-caption text-muted-foreground">{s.checkLabel}</span>
        <Select id={ids.check} value={item.check} onChange={(event) => onChange({ ...item, check: event.target.value as DoneCheck })}>
          {DONE_CHECKS.map((check) => (
            <option key={check} value={check}>
              {t.quality.done.check[check]}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex items-center gap-0.5">
        <button type="button" className={ICON_BUTTON} disabled={first} aria-label={s.up(item.label)} onClick={() => onMove(-1)}>
          <ArrowUp aria-hidden className="size-4" />
        </button>
        <button type="button" className={ICON_BUTTON} disabled={last} aria-label={s.down(item.label)} onClick={() => onMove(1)}>
          <ArrowDown aria-hidden className="size-4" />
        </button>
        <button type="button" className={ICON_BUTTON} aria-label={s.remove(item.label)} onClick={onRemove}>
          <X aria-hidden className="size-4" />
        </button>
      </div>
    </li>
  );
}
