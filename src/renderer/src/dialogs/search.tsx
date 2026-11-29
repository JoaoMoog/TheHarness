import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isScreenAvailable } from '@shared/rules/features';
import { taskRoute } from '@shared/routes';
import type { Route } from '@shared/routes';
import { Code, Modal, closeDialogThen } from '@/components/kit';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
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

/** Em minúsculas e sem acentos, para "homologacao" achar "Homologação". */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

const MAX_RESULTS = 8;

function SearchBox(): ReactNode {
  const { snapshot, features } = useApp();
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);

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

  // O primeiro resultado é o que o Enter abre, seja qual for o escolhido antes de a lista mudar.
  const [chosen, setChosen] = useState('');
  const selected = results.some((result) => result.id === chosen) ? chosen : (results[0]?.id ?? '');

  /** Fecha a busca antes, para a tela nova poder pôr o foco no título dela. */
  function go(result: Result): void {
    closeDialogThen(box.current, () => navigate(result.to));
  }

  return (
    <Command ref={box} label={t.search.title} shouldFilter={false} loop vimBindings={false} value={selected} onValueChange={setChosen}>
      <CommandInput
        data-autofocus
        placeholder={t.search.placeholder}
        value={query}
        onValueChange={(value) => {
          setQuery(value);
          setChosen('');
        }}
      />
      <CommandList aria-label={t.search.title}>
        <CommandEmpty>{t.search.empty}</CommandEmpty>
        {results.map((result) => (
          <CommandItem key={result.id} value={result.id} onSelect={() => go(result)}>
            <span className="min-w-0 flex-1 truncate font-medium">{result.label}</span>
            {result.detail ? <Code className="text-muted-foreground">{result.detail}</Code> : null}
            <span className="shrink-0 text-caption text-muted-foreground">{result.group}</span>
          </CommandItem>
        ))}
      </CommandList>
      <p className="border-t border-border bg-muted/50 px-4 py-2.5 text-caption text-muted-foreground">{t.search.hint}</p>
    </Command>
  );
}

export function SearchDialog(): ReactNode {
  const { close } = useApp();
  return (
    <Modal title={t.search.title} onClose={close} variant="command">
      <SearchBox />
    </Modal>
  );
}
