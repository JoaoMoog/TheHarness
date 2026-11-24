import { Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { isScreenAvailable } from '@shared/rules/features';
import { taskRoute } from '@shared/routes';
import type { Route } from '@shared/routes';
import { Code, Sheet, cx, useDismiss } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

interface Result {
  id: string;
  group: string;
  label: string;
  detail?: string;
  to: Route;
}

/** Lower case and without accents, so "homologacao" finds "Homologação". */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

const MAX_RESULTS = 8;

function SearchBox(): ReactNode {
  const { snapshot, features } = useApp();
  const dismiss = useDismiss();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();

  const everything = useMemo<Result[]>(
    () => [
      ...(
        [
          ['overview', t.nav.overview],
          ['tasks', t.nav.tasks],
          ['inbox', t.nav.inbox],
          ['promotions', t.nav.promotions],
          ['pipelines', t.nav.pipelines],
          ['agents', t.nav.agents],
          ['brain', t.nav.brain],
          ['connections', t.nav.connections],
          ['settings', t.nav.settings],
        ] as const
      )
        .filter(([screen]) => isScreenAvailable(screen, features))
        .map(([screen, label]): Result => ({ id: `screen-${screen}`, group: t.search.screens, label, to: { screen } })),
      ...snapshot.tasks.map(
        (task): Result => ({
          id: task.id,
          group: t.search.tasks,
          label: task.title,
          detail: task.cardId === undefined ? '' : String(task.cardId),
          to: taskRoute(task),
        }),
      ),
      ...snapshot.pipelines.map(
        (pipeline): Result => ({
          id: `pipeline-${pipeline.id}`,
          group: t.search.pipelines,
          label: pipeline.name,
          to: { screen: 'pipelines', pipelineId: pipeline.id },
        }),
      ),
    ],
    [snapshot.tasks, snapshot.pipelines, features],
  );

  const wanted = plain(query.trim());
  const results = (
    wanted ? everything.filter((result) => plain(`${result.label} ${result.detail ?? ''}`).includes(wanted)) : everything
  ).slice(0, MAX_RESULTS);
  const current = Math.min(active, Math.max(results.length - 1, 0));

  function go(result: Result): void {
    navigate(result.to);
    dismiss();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(Math.min(current + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = results[current];
      if (chosen) go(chosen);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex h-11 items-center gap-2.5 rounded-xl border border-input bg-card px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="sr-only">{t.search.title}</span>
        <input
          data-autofocus
          type="search"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={results[current] ? `${listId}-${results[current].id}` : undefined}
          autoComplete="off"
          placeholder={t.search.placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </label>

      {results.length === 0 ? (
        <p className="px-1 py-6 text-center text-muted-foreground">{t.search.empty}</p>
      ) : (
        <ul id={listId} role="listbox" aria-label={t.search.title} className="flex flex-col gap-0.5">
          {results.map((result, index) => (
            <li
              key={result.id}
              id={`${listId}-${result.id}`}
              role="option"
              aria-selected={index === current}
              onClick={() => go(result)}
              onMouseEnter={() => setActive(index)}
              className={cx(
                'flex cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2',
                index === current && 'bg-muted',
              )}
            >
              <span className="min-w-0 flex-1 truncate font-medium">{result.label}</span>
              {result.detail ? <Code className="text-muted-foreground">{result.detail}</Code> : null}
              <span className="shrink-0 text-[0.8125rem] text-muted-foreground">{result.group}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[0.8125rem] text-muted-foreground">{t.search.hint}</p>
    </div>
  );
}

export function SearchDialog(): ReactNode {
  const { close } = useApp();
  return (
    <Sheet title={t.search.title} onClose={close}>
      <SearchBox />
    </Sheet>
  );
}
