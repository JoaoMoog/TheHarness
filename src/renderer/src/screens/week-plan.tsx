import { ArrowUpRight, CalendarRange, Copy, Sparkles, TriangleAlert, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { planWaves, weekPlanText } from '@shared/domain/delivery/week-plan';
import type { PlanCard, PlanItem, WeekPlan } from '@shared/domain/delivery/week-plan';
import { timeAgo } from '@shared/presentation/format/dates';
import { matches, pageOf } from '@shared/kernel/page';
import { Avatar, Button, Modal, Panel, PanelHeader, Pill, Segmented, Tag, cx } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { ListSearch, Pager } from '@/components/pager';
import { useApp, useCloseOnNavigation } from '@/lib/app';
import { t } from '@/textos';

const p = t.parallel.plan;
const c = t.parallel.common;

/** Quantos cards cabem numa página do plano. */
const PAGE = 12;

type Filter = 'all' | 'nobody' | 'clash';

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Quem fica com quanto: uma barra por pessoa, do mais cheio ao mais vazio. */
function People({ plan }: { plan: WeekPlan }): ReactNode {
  const most = Math.max(1, ...plan.people.map((person) => person.cards));
  if (plan.people.length === 0) return null;
  return (
    <Panel aria-labelledby="plan-people">
      <PanelHeader id="plan-people" title={p.people} />
      <ul className="grid gap-x-6 gap-y-2 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-3">
        {plan.people.map((person) => (
          <li key={person.name} className="flex min-w-0 items-center gap-3" data-person={person.name}>
            <Avatar name={person.name} size="sm" />
            <span className="w-36 shrink-0 truncate text-sm font-medium">{person.name}</span>
            <span className="h-2 min-w-0 flex-1 rounded-full bg-muted" aria-hidden>
              <span className="block h-2 rounded-full bg-primary" style={{ width: `${(person.cards / most) * 100}%` }} />
            </span>
            <span className="w-16 shrink-0 text-right text-caption text-muted-foreground tabular-nums">{p.cardsCount(person.cards)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Um card do plano: o que é, onde mexe, com quem fica e o botão que leva isso ao Azure. */
function PlanRow({ item, card, assigned }: { item: PlanItem; card: PlanCard; assigned: boolean }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const already = Boolean(item.person && card.assignedTo === item.person);
  const assign = async (): Promise<void> => {
    if (!item.person) return;
    setBusy(true);
    setProblem(null);
    const result = await api.assignPlanCard(card.id);
    setBusy(false);
    if (result.ok) notify(p.assignedToast(card.id, item.person));
    else setProblem(result.said);
  };
  return (
    <li className="flex flex-col gap-2 px-5 py-3.5" data-card={card.id}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-80 flex-col gap-1">
          <a href={card.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 font-medium hover:underline">
            <span className="text-muted-foreground">#{card.id}</span>
            <span className="truncate">{card.title}</span>
            <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </a>
          <span className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
            {card.type ? <Pill tone="neutral">{card.type}</Pill> : null}
            {item.areas.length > 0 ? item.areas.map((area) => <Tag key={area}>{area}</Tag>) : <span>{p.noAreas}</span>}
          </span>
          {item.clashes.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-caption text-warning">
              <TriangleAlert aria-hidden className="size-3.5 text-warning" />
              {p.clashes(item.clashes)}
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 basis-64 flex-col items-start gap-1.5 sm:items-end">
          {item.person ? (
            <span className="inline-flex items-center gap-2 text-sm font-medium">
              <Avatar name={item.person} size="sm" />
              {item.person}
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">{p.nobody}</span>
          )}
          {item.why ? <span className="max-w-80 text-caption text-muted-foreground sm:text-right">{p.why[item.why] ?? item.why}</span> : null}
          {item.person ? (
            assigned || already ? (
              <Pill tone="ok" icon={<UserCheck aria-hidden className="size-3.5" />}>
                {assigned ? p.assigned(item.person) : p.already(item.person)}
              </Pill>
            ) : (
              <Button size="sm" busy={busy} onClick={() => void assign()}>
                {p.assign(item.person)}
              </Button>
            )
          ) : null}
          {problem ? (
            <span role="alert" className="text-caption text-destructive">
              {problem}
            </span>
          ) : null}
        </span>
      </div>
    </li>
  );
}

function PlanView({ plan }: { plan: WeekPlan }): ReactNode {
  const { now } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const cardOf = useMemo(() => new Map(plan.cards.map((card) => [card.id, card])), [plan.cards]);
  const assigned = new Set(plan.assigned ?? []);
  const shown = plan.items.filter((item) => {
    const card = cardOf.get(item.cardId);
    if (!card) return false;
    if (filter === 'nobody' && item.person) return false;
    if (filter === 'clash' && item.clashes.length === 0) return false;
    return matches(query, card.title, `#${card.id}`, item.person, ...item.areas);
  });
  const current = pageOf(shown, page, PAGE);
  // As levas da página, cada uma com o seu título: a 1 começa já.
  const waves = planWaves({ items: current.items });
  return (
    <>
      <Panel aria-labelledby="plan-summary" className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="plan-summary" className="font-heading text-base font-semibold">
            {p.week(plan.week)}
          </h2>
          <Pill tone={plan.by === 'ai' ? 'info' : 'neutral'} icon={plan.by === 'ai' ? <Sparkles aria-hidden className="size-3.5" /> : undefined}>
            {plan.by === 'ai' ? c.byAi : c.byRules}
          </Pill>
          <span className="text-caption text-muted-foreground">{timeAgo(plan.at, now)}</span>
        </div>
        {plan.summary ? <p className="mt-2 max-w-prose">{plan.summary}</p> : null}
        {plan.notes.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1 text-caption text-muted-foreground">
            {plan.notes.map((note) => (
              <li key={note}>{p.notes[note] ?? note}</li>
            ))}
          </ul>
        ) : null}
      </Panel>
      <People plan={plan} />
      <Panel aria-labelledby="plan-cards">
        <PanelHeader id="plan-cards" title={t.parallel.plan.title} action={<span className="text-caption text-muted-foreground">{p.countOf(shown.length, plan.items.length)}</span>} />
        <div className="flex flex-wrap items-center gap-3 px-5 pb-3">
          <Segmented<Filter>
            size="sm"
            label={p.filter}
            value={filter}
            onChange={(next) => {
              setFilter(next);
              setPage(0);
            }}
            options={[
              { value: 'all', label: p.filterAll },
              { value: 'nobody', label: p.filterNobody },
              { value: 'clash', label: p.filterClash },
            ]}
          />
          <ListSearch
            label={t.topbar.search}
            value={query}
            onChange={(next) => {
              setQuery(next);
              setPage(0);
            }}
            className="max-w-72"
          />
        </div>
        {waves.map((wave) => (
          <section key={wave[0]!.wave} aria-label={p.waveShort(wave[0]!.wave)} className="border-t border-border">
            <h3 className={cx('px-5 pt-3 text-caption font-medium', wave[0]!.wave === 1 ? 'text-success' : 'text-muted-foreground')}>{p.wave(wave[0]!.wave)}</h3>
            <ul className="divide-y divide-border">
              {wave.map((item) => (
                <PlanRow key={item.cardId} item={item} card={cardOf.get(item.cardId)!} assigned={assigned.has(item.cardId)} />
              ))}
            </ul>
          </section>
        ))}
        <Pager label={p.title} page={current} onPage={setPage} className="border-t border-border px-5 py-2" />
      </Panel>
    </>
  );
}

/**
 * O Plano da semana, num modal por cima da Sala: quem faz o quê na semana. Os cards abertos
 * do time, em levas (o que anda junto), com a pessoa sugerida e o porquê.
 */
export function WeekPlanDialog(): ReactNode {
  const { api, snapshot, notify, close } = useApp();
  useCloseOnNavigation();
  const plan = snapshot.weekPlan;
  const [busy, setBusy] = useState(false);
  const make = async (): Promise<void> => {
    setBusy(true);
    try {
      await api.makeWeekPlan();
    } finally {
      setBusy(false);
    }
  };
  const copy = async (): Promise<void> => {
    if (!plan) return;
    const ok = await copyText(weekPlanText(plan, { title: p.copyTitle, wave: p.wave, nobody: p.nobody }));
    notify(ok ? c.copied : c.offline);
  };
  return (
    <Modal
      title={p.title}
      onClose={close}
      width="xl"
      footer={
        <>
          {plan ? (
            <Button icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
              {c.copy}
            </Button>
          ) : null}
          <Button variant="primary" busy={busy} icon={<CalendarRange aria-hidden className="size-4" />} onClick={() => void make()}>
            {plan ? p.again : p.make}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="flex items-start gap-1 text-sm text-muted-foreground">
          <span>{p.intro}</span>
          <HelpTip topic="weekPlan" />
        </p>
        {busy && !plan ? (
          <p className="text-muted-foreground" role="status">
            {p.making}
          </p>
        ) : null}
        {plan ? <PlanView plan={plan} /> : busy ? null : <p className="rounded-lg border border-dashed border-border px-5 py-8 text-center text-muted-foreground">{p.empty}</p>}
      </div>
    </Modal>
  );
}
