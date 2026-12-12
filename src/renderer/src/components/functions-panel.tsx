import { Eye } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { APP_FUNCTIONS, toggleFunction } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { Button, Panel, Pill, Switch } from '@/components/kit';
import { useApp } from '@/lib/app';
import { useHiddenFunctionsState } from '@/lib/functions';
import { t } from '@/textos';

/**
 * Ajustes › Funções: uma chave para cada função que a pessoa pode esconder,
 * em três grupos (telas, blocos da Sala, outras). Muda na hora.
 */

const f = t.functions;
type Group = 'screens' | 'room' | 'other';
const GROUPS: readonly Group[] = ['screens', 'room', 'other'];

function FunctionRow({ id, shown, onChange }: { id: AppFunctionId; shown: boolean; onChange: (show: boolean) => void }): ReactNode {
  const nameId = useId();
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span id={nameId} className="font-medium">
            {f.names[id]}
          </span>
          {shown ? null : <Pill tone="neutral">{f.hiddenNow}</Pill>}
        </span>
        <span className="text-sm text-muted-foreground">{f.does[id]}</span>
      </span>
      <Switch checked={shown} onChange={onChange} labelledBy={nameId} />
    </li>
  );
}

export function FunctionsPanel(): ReactNode {
  const { notify } = useApp();
  const [hidden, change] = useHiddenFunctionsState();
  const total = APP_FUNCTIONS.length;
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" role="status">
          {f.shown(total - hidden.length, total)}
        </p>
        <Button size="sm" icon={<Eye aria-hidden className="size-4" />} disabled={hidden.length === 0} onClick={() => change(() => [])}>
          {f.showAll}
        </Button>
      </div>
      {GROUPS.map((group) => {
        const items = APP_FUNCTIONS.filter((fn) => f.group[fn.id] === group);
        if (items.length === 0) return null;
        const headingId = `functions-${group}`;
        return (
          <Panel key={group} aria-labelledby={headingId} className="gap-0 py-0">
            <header className="flex flex-col gap-0.5 px-5 pt-4">
              <h2 id={headingId} className="text-[0.9375rem] font-semibold">
                {f.groups[group]}
              </h2>
              {group !== 'other' ? <p className="text-caption text-muted-foreground">{f.where[group]}</p> : null}
            </header>
            <ul className="divide-y divide-border px-5 pb-1">
              {items.map((fn) => (
                <FunctionRow
                  key={fn.id}
                  id={fn.id}
                  shown={!hidden.includes(fn.id)}
                  onChange={(show) => {
                    change((current) => toggleFunction(current, fn.id, show));
                    notify(f.done(f.names[fn.id], show));
                  }}
                />
              ))}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}
