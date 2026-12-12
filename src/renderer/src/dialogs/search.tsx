import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isScreenAvailable } from '@shared/domain/connections/features';
import { isScreenHidden } from '@shared/domain/settings/functions';
import { useHiddenFunctions } from '@/lib/functions';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import { parseCommand } from '@shared/domain/control/command';
import { looksLikeQuestion } from '@shared/domain/control/history';
import type { RoomCommand } from '@shared/domain/control/command';
import { dayAndTime } from '@shared/presentation/format/dates';
import { History as HistoryIcon } from 'lucide-react';
import { Code, Modal, closeDialogThen } from '@/components/kit';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { HistoryAnswerView } from '@/components/people';
import { useApp, useTalk } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { Kbd } from '@/components/ui/kbd';
import { ACTION_KEY, openShortcuts, useOpenCheckIn } from '@/components/shortcuts';
import { useToggleFocus } from '@/components/focus-mode';
import { useDensity } from '@/lib/density';
import { useNow } from '@/components/now';

interface Result {
  id: string;
  group: string;
  label: string;
  detail?: string;
  /** Uma tela para abrir, ou uma ação para fazer (com a tecla dela ao lado). */
  to?: Route;
  run?: () => void;
  keys?: string;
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
/** O valor do item "Perguntar ao histórico". */
const QUESTION = '__pergunta__';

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
  const hidden = useHiddenFunctions();
  const talk = useTalk();
  const checkIn = useOpenCheckIn();
  const toggleFocus = useToggleFocus();
  const { density, setDensity } = useDensity();
  const { task: current } = useNow();
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);

  /** Todas as ações da Sala, com a tecla de cada uma: o "Mais ações" e as do topo também estão aqui. */
  const actions = useMemo<Result[]>(() => {
    const a = t.organize.commands;
    const after = (action: () => void) => () => closeDialogThen(box.current, action);
    const list: Array<Result | false> = [
      { id: 'action-capture', group: a.group, label: a.capture, keys: ACTION_KEY.capture, run: () => open({ kind: 'capture' }) },
      { id: 'action-checkin', group: a.group, label: a.checkin, keys: ACTION_KEY.checkin, run: after(checkIn) },
      features.pipelines && { id: 'action-schedule', group: a.group, label: a.schedule, run: () => open({ kind: 'schedule-release' }) },
      { id: 'action-focus', group: a.group, label: a.focus, keys: ACTION_KEY.focus, run: after(toggleFocus) },
      features.pipelines && { id: 'action-run', group: a.group, label: a.run, run: () => open({ kind: 'pick-pipeline' }) },
      features.pipelines &&
        current !== undefined && { id: 'action-homolog', group: a.group, label: a.toHomolog, detail: current.title, run: () => open({ kind: 'promote', taskId: current.id, environment: 'hml' }) },
      features.pipelines && { id: 'action-notice', group: a.group, label: a.notice, run: () => open({ kind: 'homolog-notice' }) },
      features.pipelines && { id: 'action-demo', group: a.group, label: t.people.demo.searchLabel, run: () => open({ kind: 'demo-script' }) },
      { id: 'action-density', group: a.group, label: a.density, run: after(() => setDensity(density === 'compact' ? 'comfortable' : 'compact')) },
      { id: 'action-keys', group: a.group, label: a.keys, keys: ACTION_KEY.keys, run: after(openShortcuts) },
    ];
    return list.filter((each): each is Result => each !== false);
  }, [features.pipelines, current, open, checkIn, toggleFocus, density, setDensity]);

  const everything = useMemo<Result[]>(
    () => [
      ...actions,
      ...(
        [
          ['control', t.control.nav],
          ['plan', t.nav.plan],
          ['environments', t.nav.environments],
          ['promotions', t.nav.promotions],
          ['pipelines', t.nav.pipelines],
          ['agents', t.nav.agents],
          ['brain', t.nav.brain],
          ['firstDay', t.nav.firstDay],
          ['costs', t.nav.costs],
          ['learning', t.nav.learning],
          ['connections', t.nav.connections],
          ['settings', t.nav.settings],
        ] as const
      )
        .filter(([screen]) => isScreenAvailable(screen, features) && !isScreenHidden(screen, hidden))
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
    [actions, snapshot.tasks, snapshot.pipelines, features, hidden],
  );

  const command = useMemo(() => parseCommand(query, snapshot, now), [query, snapshot, now]);
  // Uma pergunta sobre o passado ("o que subiu na quinta?"): o histórico responde, aqui mesmo.
  const question = !command && looksLikeQuestion(query);
  const [asking, setAsking] = useState<string | null>(null);
  const wanted = plain(query.trim());
  // Sem nada digitado, a lista mostra todas as ações e as telas; digitando, os melhores resultados.
  const results = wanted
    ? everything.filter((result) => plain(result.run ? result.label : `${result.label} ${result.detail ?? ''}`).includes(wanted)).slice(0, MAX_RESULTS)
    : everything.filter((result) => result.run || result.id.startsWith('screen-'));

  // O primeiro resultado é o que o Enter abre, seja qual for o escolhido antes de a lista mudar.
  const [chosen, setChosen] = useState('');
  const selected =
    (command && chosen === COMMAND) || (question && chosen === QUESTION) || results.some((result) => result.id === chosen)
      ? chosen
      : command
        ? COMMAND
        : question
          ? QUESTION
          : (results[0]?.id ?? '');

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
    if (result.run) {
      result.run();
      return;
    }
    const to = result.to;
    if (to) closeDialogThen(box.current, () => navigate(to));
  }

  if (asking !== null) {
    return (
      <div ref={box}>
        <HistoryAnswerView question={asking} onBack={() => setAsking(null)} go={(then) => closeDialogThen(box.current, then)} />
      </div>
    );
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
        {command || question ? null : <CommandEmpty>{t.search.empty}</CommandEmpty>}
        {question ? (
          <CommandItem value={QUESTION} onSelect={() => setAsking(query.trim())} className="border-b border-border">
            <span className="flex shrink-0 items-center gap-1 rounded-sm bg-kind-agent/15 px-1.5 py-0.5 text-caption font-semibold text-kind-agent">
              <HistoryIcon aria-hidden className="size-3" />
              {t.people.history.askBadge}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{t.people.history.ask(query.trim())}</span>
          </CommandItem>
        ) : null}
        {command ? (
          <CommandItem value={COMMAND} onSelect={() => obey(command)} className="border-b border-border">
            <span className="shrink-0 rounded-sm bg-kind-release/15 px-1.5 py-0.5 text-caption font-semibold text-kind-release">{t.search.command.label}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{commandLabel(command, snapshot, now)}</span>
          </CommandItem>
        ) : null}
        {results.map((result) => (
          <CommandItem key={result.id} value={result.id} onSelect={() => go(result)}>
            <span className="min-w-0 flex-1 truncate font-medium">{result.label}</span>
            {result.detail ? <Code className="max-w-[40%] truncate text-muted-foreground">{result.detail}</Code> : null}
            {result.keys ? <Kbd className="shrink-0">{result.keys}</Kbd> : null}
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
