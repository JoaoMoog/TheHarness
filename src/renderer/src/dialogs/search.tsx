import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isScreenAvailable } from '@shared/domain/connections/features';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import { parseCommand } from '@shared/domain/control/command';
import type { RoomCommand } from '@shared/domain/control/command';
import { dayAndTime } from '@shared/presentation/format/dates';
import { Code, Modal, closeDialogThen } from '@/components/kit';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { useApp, useTalk } from '@/lib/app';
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
/** O valor do item da ordem na lista: nenhum resultado tem esse id. */
const COMMAND = '__ordem__';

/** O que a ordem vai fazer, numa linha: "Agendar Subida: #4521, hoje 22:00". */
function commandLabel(command: RoomCommand, snapshot: ReturnType<typeof useApp>['snapshot'], now: Date): string {
  const s = t.search.command;
  const ref = (taskId: string): string => {
    const task = snapshot.tasks.find((each) => each.id === taskId);
    return task ? (task.cardId === undefined ? task.title : `#${task.cardId}`) : taskId;
  };
  switch (command.kind) {
    case 'release':
      return s.release(command.taskIds.map(ref).join(', '), command.scheduledFor ? dayAndTime(command.scheduledFor, now).toLowerCase() : null);
    case 'promote':
      return s.promote(ref(command.taskId), t.environment[command.environment]);
    case 'run':
      return s.run(snapshot.pipelines.find((each) => each.id === command.pipelineId)?.name ?? '');
    case 'checkin':
      return s.checkin;
    case 'capture':
      return s.capture(command.text);
    case 'open':
      return s.open(ref(command.taskId));
  }
}

function SearchBox(): ReactNode {
  const { snapshot, features, now, open } = useApp();
  const talk = useTalk();
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);

  const everything = useMemo<Result[]>(
    () => [
      ...(
        [
          ['control', t.control.nav],
          ['environments', t.nav.environments],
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

  const command = useMemo(() => parseCommand(query, snapshot, now), [query, snapshot, now]);
  const wanted = plain(query.trim());
  const results = (
    wanted ? everything.filter((result) => plain(`${result.label} ${result.detail ?? ''}`).includes(wanted)) : everything
  ).slice(0, MAX_RESULTS);

  // O primeiro resultado é o que o Enter abre, seja qual for o escolhido antes de a lista mudar.
  const [chosen, setChosen] = useState('');
  const selected = (command && chosen === COMMAND) || results.some((result) => result.id === chosen) ? chosen : command ? COMMAND : (results[0]?.id ?? '');

  /** A ordem abre a janela certa, já preenchida: a pessoa confirma lá. */
  function obey(order: RoomCommand): void {
    switch (order.kind) {
      case 'release':
        open({ kind: 'schedule-release', taskIds: order.taskIds, ...(order.scheduledFor ? { scheduledFor: order.scheduledFor } : {}) });
        return;
      case 'promote':
        open({ kind: 'promote', taskId: order.taskId, environment: order.environment });
        return;
      case 'run':
        open({ kind: 'run', pipelineId: order.pipelineId });
        return;
      case 'capture':
        open({ kind: 'capture', pasted: order.text });
        return;
      case 'checkin':
        closeDialogThen(box.current, talk);
        return;
      case 'open': {
        const task = snapshot.tasks.find((each) => each.id === order.taskId);
        if (task) closeDialogThen(box.current, () => navigate(taskRoute(task)));
        return;
      }
    }
  }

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
        {command ? null : <CommandEmpty>{t.search.empty}</CommandEmpty>}
        {command ? (
          <CommandItem value={COMMAND} onSelect={() => obey(command)} className="border-b border-border">
            <span className="shrink-0 rounded-sm bg-kind-release/15 px-1.5 py-0.5 text-caption font-semibold text-kind-release">{t.search.command.label}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{commandLabel(command, snapshot, now)}</span>
          </CommandItem>
        ) : null}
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
