import { Check, ChevronDown, CircleDot, ExternalLink, FilterX, RefreshCw, UserPlus, UserRoundX } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { CardCategory } from '@shared/domain/model';
import type { CardState } from '@shared/domain/tasks/cards';
import { NOBODY, cardPeople, openStates, searchAllCards, unassignedOf, yearsOf } from '@shared/domain/tasks/all-cards';
import type { AssignResult, AllCard, AllCardsAnswer, AllCardsQuery, AllCardsFacets, CardPerson } from '@shared/domain/tasks/all-cards';
import { pageOf } from '@shared/kernel/page';
import { shortDate } from '@shared/presentation/format/dates';
import { Button, Modal, Panel, Select, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ListSearch, Pager } from '@/components/pager';
import { CardTypeBadge, levelRow } from '@/components/card-tree';
import { useApp } from '@/lib/app';
import { useRemembered } from '@/lib/remembered';
import { GROUP_BYS, groupBy, underUppers, upperChoices } from '@shared/domain/tasks/uppers';
import type { GroupBy, UpperChoice } from '@shared/domain/tasks/uppers';
import { GroupHeader, GroupPick, UppersPick } from '@/components/uppers';
import { t } from '@/textos';

/**
 * "Todo o board" na tela Tarefas (18/12, pedido do João por voz: "tem que ter
 * um controle máximo"). Os cards de todo mundo nos boards à vista, lidos do
 * Azure com os filtros que ele aplica: vários estados de uma vez (os mesmos
 * do Azure), pessoa ou "Sem responsável", ano e tipo; a busca filtra o que
 * veio. "Pôr responsável" vale para um card ou vários escolhidos, e só vai ao
 * Azure depois do "Confirmar".
 */

const a = t.tasksScreen.all;
const PAGE = 25;

const CATEGORY_TONE: Record<CardCategory, string> = {
  proposed: 'border-border text-muted-foreground',
  'in-progress': 'border-kind-card/50 text-kind-card',
  resolved: 'border-success/40 text-success',
  completed: 'border-success/40 text-success',
  removed: 'border-border text-muted-foreground line-through',
};

export interface AllCardsState {
  enabled: boolean;
  query: AllCardsQuery | null;
  setQuery: (query: AllCardsQuery) => void;
  answer: AllCardsAnswer | null;
  facets: AllCardsFacets | null;
  loading: boolean;
  failed: boolean;
  reload: () => void;
  /** Pessoas para o filtro e para "Pôr responsável": as do time mais quem aparece nos cards. */
  people: CardPerson[];
}

/**
 * Lê os filtros (estados, tipos, pessoas) uma vez e os cards a cada mudança de
 * filtro. Começa com os estados abertos, todas as pessoas, qualquer ano: é o
 * número do indicador "Todo o board".
 */
export function useAllCards(enabled: boolean): AllCardsState {
  const { api, systemId } = useApp();
  const [facets, setFacets] = useState<AllCardsFacets | null>(null);
  const [query, setQuery] = useState<AllCardsQuery | null>(null);
  const [answer, setAnswer] = useState<AllCardsAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setFacets(null);
    setQuery(null);
    api.allCardsFacets(systemId).then(
      (found) => {
        if (!alive) return;
        setFacets(found);
        setQuery({ states: found ? openStates(found.states) : [], people: [], year: null, types: [] });
      },
      () => alive && setQuery({ states: [], people: [], year: null, types: [] }),
    );
    return () => {
      alive = false;
    };
  }, [api, enabled, systemId]);

  useEffect(() => {
    if (!enabled || !query) return;
    let alive = true;
    setLoading(true);
    setFailed(false);
    api.allCards(query, systemId).then(
      (found) => {
        if (!alive) return;
        setAnswer(found);
        setLoading(false);
      },
      () => {
        if (!alive) return;
        setFailed(true);
        setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [api, enabled, query, systemId, round]);

  const people = useMemo(() => cardPeople(facets?.people ?? [], answer?.cards ?? []), [facets, answer]);
  return { enabled, query, setQuery, answer, facets, loading, failed, reload: () => setRound((n) => n + 1), people };
}

/** Um botão que abre uma lista de caixinhas: estados, pessoas ou tipos. */
function MultiPick({
  label,
  summary,
  active,
  children,
  testId,
}: {
  label: string;
  summary: string;
  active: boolean;
  children: ReactNode;
  testId: string;
}): ReactNode {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant={active ? 'secondary' : 'ghost'} aria-label={`${label}: ${summary}`} data-board-filter={testId} className="max-w-[14rem]">
          <span className="truncate">{summary}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex max-h-[min(26rem,70dvh)] w-[min(18rem,calc(100vw-1.5rem))] flex-col gap-1 overflow-y-auto p-2" aria-label={label}>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function CheckLine({ checked, onChange, children, value }: { checked: boolean; onChange: () => void; children: ReactNode; value: string }): ReactNode {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted" data-pick-value={value}>
      <Checkbox checked={checked} onCheckedChange={onChange} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </label>
  );
}

const toggle = (list: readonly string[], value: string): string[] => (list.includes(value) ? list.filter((each) => each !== value) : [...list, value]);

/** Os estados do Azure, agrupados pelo lugar no caminho, com atalhos "Abertos", "Todos", "Concluídos". */
function StatesPick({ states, value, onChange }: { states: readonly CardState[]; value: readonly string[]; onChange: (states: string[]) => void }): ReactNode {
  const groups = (['proposed', 'in-progress', 'resolved', 'completed', 'removed'] as const).map((category) => ({ category, states: states.filter((state) => state.category === category) })).filter((group) => group.states.length > 0);
  const done = states.filter((state) => state.category === 'completed' || state.category === 'resolved').map((state) => state.name);
  const quick = (label: string, next: string[]): ReactNode => (
    <Button size="sm" variant="ghost" className="h-7 px-2 text-caption" onClick={() => onChange(next)}>
      {label}
    </Button>
  );
  return (
    <MultiPick label={a.statesLabel} summary={value.length === 1 ? value[0]! : a.statesCount(value.length)} active={value.length > 0} testId="states">
      <div className="flex flex-wrap gap-1 border-b border-border pb-1">
        {quick(a.quickOpen, openStates(states))}
        {quick(a.quickDone, done)}
        {quick(a.quickAll, [])}
      </div>
      {groups.map((group) => (
        <div key={group.category} className="flex flex-col">
          <span className="px-1.5 pt-1.5 text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">{a.categories[group.category]}</span>
          {group.states.map((state) => (
            <CheckLine key={state.name} value={state.name} checked={value.includes(state.name)} onChange={() => onChange(toggle(value, state.name))}>
              {state.name}
            </CheckLine>
          ))}
        </div>
      ))}
    </MultiPick>
  );
}

function PeoplePick({ people, value, onChange }: { people: readonly CardPerson[]; value: readonly string[]; onChange: (people: string[]) => void }): ReactNode {
  const [search, setSearch] = useState('');
  const shown = people.filter((person) => !search.trim() || person.name.toLowerCase().includes(search.trim().toLowerCase()));
  const summary = value.length === 1 ? (value[0] === NOBODY ? a.nobody : (people.find((person) => person.key === value[0])?.name ?? a.peopleCount(1))) : a.peopleCount(value.length);
  return (
    <MultiPick label={a.peopleLabel} summary={summary} active={value.length > 0} testId="people">
      {people.length > 8 ? <ListSearch label={a.peopleSearch} value={search} onChange={setSearch} className="mb-1" /> : null}
      <CheckLine value="nobody" checked={value.includes(NOBODY)} onChange={() => onChange(toggle(value, NOBODY))}>
        <span className="inline-flex items-center gap-1.5 text-warning">
          <UserRoundX aria-hidden className="size-3.5" />
          {a.nobody}
        </span>
      </CheckLine>
      {shown.map((person) => (
        <CheckLine key={person.key} value={person.key} checked={value.includes(person.key)} onChange={() => onChange(toggle(value, person.key))}>
          {person.name}
        </CheckLine>
      ))}
    </MultiPick>
  );
}

function TypesPick({ types, value, onChange }: { types: readonly string[]; value: readonly string[]; onChange: (types: string[]) => void }): ReactNode {
  if (types.length < 2) return null;
  return (
    <MultiPick label={a.typesLabel} summary={value.length === 1 ? value[0]! : a.typesCount(value.length)} active={value.length > 0} testId="types">
      {types.map((type) => (
        <CheckLine key={type} value={type} checked={value.includes(type)} onChange={() => onChange(toggle(value, type))}>
          <CardTypeBadge type={type} />
        </CheckLine>
      ))}
    </MultiPick>
  );
}

/** A lista de pessoas para escolher o responsável. */
function PersonMenu({ people, onPick }: { people: readonly CardPerson[]; onPick: (person: CardPerson) => void }): ReactNode {
  const [search, setSearch] = useState('');
  const shown = people.filter((person) => !search.trim() || person.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="flex flex-col gap-1">
      <span className="px-1.5 text-caption font-medium text-muted-foreground">{a.choosePerson}</span>
      {people.length > 8 ? <ListSearch label={a.peopleSearch} value={search} onChange={setSearch} /> : null}
      {people.length === 0 ? <p className="px-1.5 py-2 text-caption text-muted-foreground">{a.noPeople}</p> : null}
      {shown.map((person) => (
        <button key={person.key} type="button" data-assign-to={person.key} onClick={() => onPick(person)} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-muted">
          <Initials name={person.name} />
          <span className="min-w-0 flex-1 truncate">{person.name}</span>
        </button>
      ))}
    </div>
  );
}

function Initials({ name }: { name: string }): ReactNode {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
  return (
    <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[0.625rem] font-semibold text-foreground">
      {letters || '?'}
    </span>
  );
}

/** O botão "Pôr responsável" com a lista de pessoas num balão; escolher alguém pede o "Confirmar". */
function AssignButton({ people, label, onPick, compact, testId }: { people: readonly CardPerson[]; label: string; onPick: (person: CardPerson) => void; compact?: boolean; testId?: string }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant={compact ? 'ghost' : 'primary'} icon={<UserPlus aria-hidden className="size-3.5" />} aria-label={label} title={label} data-assign={testId}>
          <span className={compact ? 'max-md:sr-only' : undefined}>{compact ? (label === a.reassign ? a.reassign : a.assign) : label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[min(24rem,70dvh)] w-[min(16rem,calc(100vw-1.5rem))] overflow-y-auto p-2" aria-label={label}>
        <PersonMenu
          people={people}
          onPick={(person) => {
            setOpen(false);
            onPick(person);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Antes de ir ao Azure: quem fica com quais cards, com quem está hoje. */
function ConfirmAssign({ person, cards, onClose, onDone }: { person: CardPerson; cards: readonly AllCard[]; onClose: () => void; onDone: (results: AssignResult[]) => void }): ReactNode {
  const { api } = useApp();
  const [sending, setSending] = useState(false);
  const send = (): void => {
    setSending(true);
    api.assignCards(
      cards.map((card) => card.id),
      person,
    ).then(onDone, () => onDone(cards.map((card) => ({ id: card.id, ok: false, why: 'failed' }))));
  };
  return (
    <Modal
      title={a.confirmTitle}
      kind="card"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={sending}>
            {a.cancel}
          </Button>
          <Button variant="primary" onClick={send} disabled={sending} icon={<Check aria-hidden className="size-3.5" />} data-assign-confirm>
            {sending ? a.sending : a.confirm}
          </Button>
        </>
      }
    >
      <p className="text-sm">{a.confirmText(person.name, cards.length)}</p>
      <ul className="mt-3 flex max-h-72 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {cards.map((card) => (
          <li key={card.id} className="flex flex-col gap-0.5 px-3 py-2 text-sm">
            <span className="line-clamp-2">
              <span className="text-muted-foreground tabular-nums">#{card.id} </span>
              {card.title}
            </span>
            <span className="text-caption text-muted-foreground">{a.confirmFrom(card.assignedTo)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function AllCardRow({ card, picked, onPick, people, onAssign }: { card: AllCard; picked: boolean; onPick: () => void; people: readonly CardPerson[]; onAssign: (person: CardPerson) => void }): ReactNode {
  const { open } = useApp();
  return (
    <li className={cx('relative flex items-start gap-2.5 py-2.5 pr-3 pl-4', picked ? 'bg-accent/60' : cx(levelRow(card.type), 'hover:bg-muted/50'))} data-board-card={card.id} data-level-row={card.type}>
      <span className="mt-0.5 flex shrink-0 items-center">
        <Checkbox checked={picked} onCheckedChange={onPick} aria-label={a.pick(card.id)} />
      </span>
      <span className="min-w-0 flex-1">
        <button type="button" onClick={() => open({ kind: 'card-status', cardId: card.id, title: card.title })} title={a.openCard(card.id)} className="line-clamp-2 cursor-pointer text-left text-sm font-medium hover:underline">
          <span className="text-muted-foreground tabular-nums">#{card.id} </span>
          {card.title}
        </button>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-muted-foreground">
          <CardTypeBadge type={card.type} />
          <span className={cx('inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-px text-[0.6875rem] leading-4 font-medium', CATEGORY_TONE[card.category])}>
            <CircleDot aria-hidden className="size-2.5" />
            {card.state}
          </span>
          {card.assignedTo ? (
            <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
              <Initials name={card.assignedTo} />
              {card.assignedTo}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 font-medium text-warning" data-nobody>
              <UserRoundX aria-hidden className="size-3" />
              {a.nobody}
            </span>
          )}
          {card.parent ? <span className="max-w-[18rem] truncate">{a.inside(card.parent.title)}</span> : null}
          {card.createdAt ? <span>{a.created(shortDate(new Date(card.createdAt)))}</span> : null}
        </span>
      </span>
      <span className="mt-0.5 flex shrink-0 items-center gap-1">
        <AssignButton people={people} label={card.assignedTo ? a.reassign : a.assignFor(card.id)} onPick={onAssign} compact testId={String(card.id)} />
        <a href={card.url} target="_blank" rel="noreferrer" title={a.inAzure} aria-label={`${a.inAzure}: #${card.id}`} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      </span>
    </li>
  );
}

/** O lugar "Todo o board": filtros numa linha, a lista em páginas e a barra dos escolhidos. */
export function AllCardsPanel({ board, uppersOfBoard }: { board: AllCardsState; uppersOfBoard: readonly UpperChoice[] }): ReactNode {
  const { notify, now } = useApp();
  const listId = useId();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set());
  const [confirming, setConfirming] = useState<{ person: CardPerson; cards: AllCard[] } | null>(null);
  const { query, answer, facets, people } = board;

  // Iniciativa e Épico (18/12): escolhidos aqui, filtrados sobre o que veio; e "Agrupar" junta por um dos dois.
  const [uppersChosen, setUppersChosen] = useState<number[]>([]);
  const [grouping, setGrouping] = useRemembered<GroupBy>('todo-o-board-agrupar', GROUP_BYS);
  const pathOfCard = (card: AllCard): NonNullable<AllCard['path']> => card.path ?? [];
  const uppers = useMemo(() => upperChoices(uppersOfBoard, (answer?.cards ?? []).map((card) => card.path ?? [])), [uppersOfBoard, answer]);
  const cards = useMemo(() => {
    const found = searchAllCards(answer?.cards ?? [], search).filter((card) => underUppers([...(card.path ?? []), card], uppersChosen));
    // Agrupado, cada grupo fica junto em todas as páginas.
    return grouping === 'none' ? found : groupBy(found, (card) => card.path ?? [], grouping).flatMap((group) => group.items);
  }, [answer, search, uppersChosen, grouping]);
  const shown = pageOf(cards, page, PAGE);
  const years = useMemo(() => yearsOf(now), [now]);
  const change = useCallback(
    (patch: Partial<AllCardsQuery>): void => {
      if (!query) return;
      board.setQuery({ ...query, ...patch });
      setPage(0);
      setPicked(new Set());
    },
    [board, query],
  );
  const pickedCards = (answer?.cards ?? []).filter((card) => picked.has(card.id));
  const onlyNobody = query?.people.length === 1 && query.people[0] === NOBODY;
  const startState = facets ? openStates(facets.states) : [];
  const filtered = !!query && (uppersChosen.length > 0 || query.people.length > 0 || query.year !== null || query.types.length > 0 || search.trim() !== '' || query.states.length !== startState.length || query.states.some((state) => !startState.includes(state)));

  const finished = (person: CardPerson, results: AssignResult[]): void => {
    setConfirming(null);
    setPicked(new Set());
    const ok = results.filter((result) => result.ok).length;
    const failed = results.filter((result): result is Extract<AssignResult, { ok: false }> => !result.ok);
    if (failed.length === 0) notify(a.done(person.name, ok));
    else notify(`${a.partly(ok, failed.length)} ${[...new Set(failed.map((each) => a.why[each.why]))].join(', ')}.`);
    board.reload();
  };

  if (!board.enabled) {
    return (
      <Panel className="py-8 xl:col-span-2" data-tasks-place="all">
        <p className="text-center text-sm text-muted-foreground">{a.offline}</p>
      </Panel>
    );
  }

  return (
    <Panel aria-labelledby={listId} className="gap-0 py-0 xl:col-span-2" data-tasks-place="all">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2" role="group" aria-label={a.listLabel}>
        <h2 id={listId} className="mr-1 text-sm font-medium">
          {t.tasksScreen.places.all} <span className="font-normal text-muted-foreground">· {answer ? a.shown(cards.length, answer.cards.length) : '…'}</span>
        </h2>
        {query && facets ? <StatesPick states={facets.states} value={query.states} onChange={(states) => change({ states })} /> : null}
        {query ? <PeoplePick people={people} value={query.people} onChange={(next) => change({ people: next })} /> : null}
        {query ? (
          <button
            type="button"
            aria-pressed={onlyNobody}
            title={a.nobodyQuickHint}
            onClick={() => change({ people: onlyNobody ? [] : [NOBODY] })}
            data-board-filter="nobody"
            className={cx(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-caption',
              onlyNobody ? 'border-warning bg-warning-soft font-medium text-warning' : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground',
            )}
          >
            <UserRoundX aria-hidden className="size-3.5" />
            {a.nobodyQuick(onlyNobody ? (answer?.cards.length ?? null) : answer ? unassignedOf(answer.cards).length : null)}
          </button>
        ) : null}
        {query ? (
          <Select aria-label={a.year} value={query.year === null ? '' : String(query.year)} onChange={(event) => change({ year: event.target.value ? Number(event.target.value) : null })} className="h-8 text-caption" wrapperClassName="w-auto" data-board-filter="year">
            <option value="">{a.allYears}</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </Select>
        ) : null}
        <UppersPick
          initiatives={uppers.initiatives}
          epics={uppers.epics}
          value={uppersChosen}
          onChange={(ids) => {
            setUppersChosen(ids);
            setPage(0);
            setPicked(new Set());
          }}
        />
        <GroupPick
          value={grouping}
          onChange={(by) => {
            setGrouping(by);
            setPage(0);
          }}
        />
        {query && facets ? <TypesPick types={facets.types} value={query.types} onChange={(types) => change({ types })} /> : null}
        <ListSearch
          label={a.search}
          value={search}
          onChange={(text) => {
            setSearch(text);
            setPage(0);
          }}
          className="max-w-xs min-w-44"
        />
        {filtered ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<FilterX aria-hidden className="size-3.5" />}
            onClick={() => {
              setSearch('');
              setUppersChosen([]);
              change({ states: startState, people: [], year: null, types: [] });
            }}
          >
            {a.clear}
          </Button>
        ) : null}
        <Pager label={a.pager} page={shown} onPage={setPage} className="ml-auto" />
      </div>

      {answer?.truncated ? <p className="border-b border-border bg-warning-soft px-4 py-1.5 text-caption text-warning">{a.truncated(answer.cards.length)}</p> : null}

      {board.failed ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
          {a.failed}
          <Button size="sm" variant="secondary" icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={board.reload}>
            {a.retry}
          </Button>
        </div>
      ) : !answer && (board.loading || !query) ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground" aria-live="polite">
          {a.loading}
        </p>
      ) : !answer ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{a.offline}</p>
      ) : shown.items.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{a.none}</p>
      ) : (
        <>
        <div className="flex items-center gap-2.5 border-b border-border py-1.5 pr-3 pl-4 text-caption text-muted-foreground">
          <Checkbox
            checked={shown.items.every((card) => picked.has(card.id)) ? true : shown.items.some((card) => picked.has(card.id)) ? 'indeterminate' : false}
            onCheckedChange={() => setPicked((current) => (shown.items.every((card) => current.has(card.id)) ? new Set() : new Set([...current, ...shown.items.map((card) => card.id)])))}
            aria-label={a.pickAll}
            data-board-pick-all
          />
          <span>{picked.size > 0 ? a.picked(picked.size) : a.pickAll}</span>
        </div>
        <ul aria-label={a.listLabel} aria-busy={board.loading || undefined} className={cx('divide-y divide-border transition-opacity', board.loading && 'opacity-60')}>
          {groupBy(shown.items, pathOfCard, grouping).flatMap((group) => [
            ...(grouping === 'none' ? [] : [<GroupHeader key={`g${group.key}`} upper={group.upper} by={grouping} count={group.items.length} />]),
            ...group.items.map((card) => (
            <AllCardRow
              key={card.id}
              card={card}
              people={people}
              picked={picked.has(card.id)}
              onPick={() =>
                setPicked((current) => {
                  const next = new Set(current);
                  if (next.has(card.id)) next.delete(card.id);
                  else next.add(card.id);
                  return next;
                })
              }
              onAssign={(person) => setConfirming({ person, cards: [card] })}
            />
            )),
          ])}
        </ul>
        </>
      )}

      {shown.pages > 1 ? (
        <div className="border-t border-border px-4 py-2">
          <Pager label={a.pager} page={shown} onPage={setPage} />
        </div>
      ) : null}

      {picked.size > 0 ? (
        <div data-board-pick-bar className="sticky bottom-0 z-[2] flex flex-wrap items-center gap-2 border-t border-border bg-card px-4 py-2 shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.25)]">
          <UserPlus aria-hidden className="size-4 text-primary" />
          <span className="text-sm font-medium">{a.picked(picked.size)}</span>
          <span className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
              {a.unpick}
            </Button>
            <AssignButton people={people} label={a.assign} onPick={(person) => setConfirming({ person, cards: pickedCards })} testId="picked" />
          </span>
        </div>
      ) : null}

      {confirming ? <ConfirmAssign person={confirming.person} cards={confirming.cards} onClose={() => setConfirming(null)} onDone={(results) => finished(confirming.person, results)} /> : null}
    </Panel>
  );
}
