import { Bell, CheckCheck, ChevronRight, Inbox } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { NEED_KINDS, ROOM_NEEDS, needCounts, needsMe } from '@shared/domain/control/needs-me';
import type { NeedItem, NeedKind } from '@shared/domain/control/needs-me';
import { waitingReviews } from '@shared/domain/review/review-requests';
import { pageOf } from '@shared/kernel/page';
import { taskRoute } from '@shared/contracts/routes';
import { timeAgo } from '@shared/presentation/format/dates';
import { newsLine } from '@shared/presentation/format/news';
import { Button, EmptyNote, Panel, Segmented, ToneIcon, closeDialogThen, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { ReviewItem } from '@/components/review-request';
import { FollowUpsPanel, reasonText } from '@/components/follow-ups';
import { News, linkOf } from '@/components/news';
import { useGo } from '@/components/alerts';
import { useApprovalLine } from '@/screens/control/approvals';
import { ApprovalInbox } from '@/components/approval-inbox';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Precisa de mim": a caixa única (0.29.0). O sino abre a lista inteira, com um
 * filtro para cada tipo; cada filtro mostra o bloco completo daquele tipo (com
 * tudo o que ele já fazia: votar, cobrar, aprovar, "por onde começar"). A Sala
 * mostra só os primeiros, e "Ver tudo" abre o sino.
 */

const n = t.needsMe;
const PAGE = 8;

export type NeedFilter = NeedKind | 'all';

/** O que espera a pessoa agora, no sistema escolhido. */
export function useNeedsMe(): NeedItem[] {
  const { snapshot, now, systemId } = useApp();
  return useMemo(() => needsMe(snapshot, now, systemId), [snapshot, now, systemId]);
}

const TONE: Record<NeedItem['tone'], Tone> = { danger: 'danger', warn: 'warn', info: 'info' };

/** O que uma coisa da caixa é, numa linha, e o botão que resolve: o mesmo na caixa, na Sala e no "Agora". */
export interface NeedLine {
  title: string;
  detail: string;
  action: string;
  run: (from: Element) => Promise<unknown> | void;
  /** Se o botão abre uma janela (então não há "feito" para avisar). */
  opensDialog: boolean;
}

export function useNeedLine(item: NeedItem): NeedLine {
  const { api, snapshot, open } = useApp();
  const approvalLine = useApprovalLine();
  const go = useGo();

  let title = '';
  let detail = '';
  let action = n.open;
  let run: NeedLine['run'] = () => undefined;
  let opensDialog = true;
  switch (item.kind) {
    case 'approve': {
      const line = approvalLine(item.approval);
      title = line.title;
      detail = line.detail;
      action = line.action;
      run = () => line.run();
      opensDialog = line.opensDialog;
      break;
    }
    case 'review':
      title = item.review.title;
      detail = n.reviewDetail(item.review.author, item.review.repository);
      action = n.review;
      run = () => open({ kind: 'peek', target: { kind: 'review', reviewId: item.review.id, url: item.review.url } });
      break;
    case 'due': {
      const task = item.followUp.task;
      title = task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`;
      detail = item.followUp.reasons.map(reasonText).join(' · ');
      run = (from) => closeDialogThen(from, () => navigate(taskRoute(task)));
      break;
    }
    case 'news': {
      const line = newsLine(item.news, snapshot);
      title = line?.title ?? '';
      detail = line?.reason ?? '';
      const link = linkOf(item.news, snapshot);
      run = (from) => (link.external ? void window.open(link.href, '_blank', 'noreferrer') : closeDialogThen(from, () => (window.location.hash = link.href)));
      break;
    }
    case 'alert':
      title = item.alert.title;
      detail = item.alert.body;
      run = (from) => {
        void api.markAlertsRead([item.alert.id]);
        if (item.alert.target) go(item.alert.target, from);
      };
      break;
  }

  return { title, detail, action, run, opensDialog };
}

/** Uma linha da caixa: o tipo, o que é, há quanto tempo, e o botão da próxima coisa. */
export function NeedRow({ item, compact = false }: { item: NeedItem; compact?: boolean }): ReactNode {
  const { api, now, notify } = useApp();
  const { title, detail, action, run, opensDialog } = useNeedLine(item);
  const [busy, setBusy] = useState(false);

  return (
    <li className={cx('flex items-start gap-3', compact ? 'px-4 py-2' : 'px-3 py-2.5')} data-need={item.kind}>
      <ToneIcon tone={TONE[item.tone]} className="mt-0.5 size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-caption font-medium text-muted-foreground">{n.kind[item.kind]}</span>
          <time dateTime={item.at} className="text-caption text-muted-foreground">
            {timeAgo(item.at, now)}
          </time>
        </span>
        <span className="text-sm font-medium break-words">{title}</span>
        {detail ? <span className={cx('text-caption text-muted-foreground', compact ? 'truncate' : 'break-words')}>{detail}</span> : null}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {item.kind === 'alert' ? (
          <Button size="sm" variant="ghost" className="w-8 px-0" aria-label={`${n.read}: ${title}`} title={n.read} onClick={() => void api.markAlertsRead([item.alert.id])} icon={<CheckCheck aria-hidden className="size-4" />} />
        ) : null}
        <Button
          size="sm"
          busy={busy}
          aria-label={`${action}: ${title}`}
          onClick={(event) => {
            const from = event.currentTarget;
            setBusy(true);
            Promise.resolve(run(from))
              .then(() => item.kind === 'approve' && !opensDialog && notify(t.control.approvals.done))
              .catch(() => notify(t.control.approvals.failed))
              .finally(() => setBusy(false));
          }}
        >
          {action}
        </Button>
      </span>
    </li>
  );
}

/** A lista de todos os tipos juntos, o mais urgente primeiro, com páginas. */
function AllNeeds({ items }: { items: readonly NeedItem[] }): ReactNode {
  const [page, setPage] = useState(0);
  const shown = pageOf(items, page, PAGE);
  if (items.length === 0) return <EmptyNote>{n.empty}</EmptyNote>;
  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {shown.items.map((item) => (
          <NeedRow key={item.id} item={item} />
        ))}
      </ul>
      <Pager label={n.title} page={shown} onPage={setPage} />
    </div>
  );
}

function Reviews(): ReactNode {
  const { snapshot, systemId } = useApp();
  const reviews = waitingReviews(snapshot, systemId);
  if (reviews.length === 0) return <EmptyNote>{t.control.peek.reviewsEmpty}</EmptyNote>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border px-3">
      {reviews.map((review) => (
        <li key={review.id}>
          <ReviewItem request={review} />
        </li>
      ))}
    </ul>
  );
}

/**
 * A aba "Precisa de mim" do sino: os filtros em cima (com quantos de cada) e,
 * embaixo, a lista de tudo ou o bloco inteiro do tipo escolhido.
 */
export function NeedsMeTab({ first = 'all', alerts }: { first?: NeedFilter; alerts: ReactNode }): ReactNode {
  const items = useNeedsMe();
  const counts = needCounts(items);
  const [filter, setFilter] = useState<NeedFilter>(first);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{n.hint}</p>
      <div className="overflow-x-auto [scrollbar-width:thin]">
        <Segmented
          size="sm"
          label={n.filterLabel}
          value={filter}
          onChange={setFilter}
          options={(['all', ...NEED_KINDS] as const).map((value) => ({ value, label: `${n.filter[value]} ${counts[value]}` }))}
        />
      </div>
      {filter === 'all' ? <AllNeeds items={items} /> : null}
      {filter === 'approve' ? <ApprovalInbox /> : null}
      {filter === 'review' ? <Reviews /> : null}
      {filter === 'due' ? <FollowUpsPanel /> : null}
      {filter === 'news' ? <News /> : null}
      {filter === 'alert' ? alerts : null}
    </div>
  );
}

/** O bloco da Sala: os primeiros da caixa, e "Ver tudo" abre o sino. */
export function NeedsMeBlock(): ReactNode {
  const { open } = useApp();
  const items = useNeedsMe();
  const id = useId();
  const first = items.slice(0, ROOM_NEEDS);
  return (
    <Panel aria-labelledby={id} data-tour="needsMe" className="gap-0 py-0">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 pt-3 pb-2">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Inbox aria-hidden className="size-3.5" />
            {n.title}
          </h2>
          <HelpTip topic="needsMe" />
        </span>
        {items.length > 0 ? (
          <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground tabular-nums">{items.length}</span>
        ) : null}
        <Button size="sm" variant="ghost" className="ml-auto" icon={<Bell aria-hidden className="size-4" />} onClick={() => open({ kind: 'alerts', tab: 'needs' })}>
          {items.length > ROOM_NEEDS ? n.seeAll(items.length) : n.openBox}
          <ChevronRight aria-hidden className="size-3.5" />
        </Button>
      </header>
      {first.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-muted-foreground">{n.empty}</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {first.map((item) => (
            <NeedRow key={item.id} item={item} compact />
          ))}
        </ul>
      )}
    </Panel>
  );
}
