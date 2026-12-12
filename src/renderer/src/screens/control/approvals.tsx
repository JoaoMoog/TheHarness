import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { forApproval } from '@shared/domain/control/room';
import type { Approval } from '@shared/domain/control/room';
import { dayAndTime } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { EmptyState } from '@/components/help';
import { t } from '@/textos';
import { KIND_DOT, RoomHeader, c, cardRef } from './shared';
import type { Kind } from './shared';
import { When } from './live-feed';

/* ----------------------------------------------------- para aprovar (IA) */

export function approvalKind(item: Approval): Kind {
  if (item.kind === 'tell-requester') return 'ok';
  if (item.kind === 'wiki') return 'agent';
  return item.kind === 'request' ? 'request' : item.kind === 'teams-card' ? 'card' : item.kind === 'release-plan' ? 'release' : item.kind === 'fix' ? 'agent' : item.kind === 'pr-replies' ? 'pr' : 'card';
}

/** Quantos pedidos de aprovação cabem de uma vez; o resto fica nas páginas seguintes. */
const APPROVAL_PAGE = 6;

export interface ApprovalLine {
  title: string;
  detail: string;
  action: string;
  run: () => Promise<unknown> | void;
  /** Abre uma janela: não precisa do "Feito", a janela já diz. */
  opensDialog: boolean;
}

/** O que dizer e o que fazer com cada coisa para aprovar: o bloco da Sala e a caixa "Precisa de mim" usam o mesmo. */
export function useApprovalLine(): (item: Approval) => ApprovalLine {
  const { api, snapshot, now, open, setPicked } = useApp();
  const a = c.approvals;
  function lines(item: Approval): Omit<ApprovalLine, 'opensDialog'> {
    switch (item.kind) {
      case 'fix':
        return { title: a.fix, detail: a.fixDetail(`${cardRef(item.task)} ${item.task.title}`), action: item.url ? a.view : a.approve, run: () => (item.url ? void window.open(item.url, '_blank', 'noreferrer') : navigate(taskRoute(item.task))) };
      case 'pr-replies':
        return { title: a.prReplies(item.count), detail: `${cardRef(item.task)} ${item.task.title}`, action: a.send, run: () => api.sendReviewReplies(item.task.id) };
      case 'card-message':
        return {
          title: item.action === 'reply' ? a.cardReply(item.by) : a.cardApply(item.by),
          detail: `${cardRef(item.task)} · ${item.summary}`,
          action: item.action === 'reply' ? a.send : a.approve,
          run: () => api.cardMessageAction(item.task.id, item.messageId, item.action),
        };
      case 'test-plan':
        return { title: a.testPlan, detail: `${cardRef(item.task)} ${item.task.title}`, action: a.attach, run: () => api.attachTestPlan(item.task.id) };
      case 'request':
        return {
          title: a.request(item.from),
          detail: item.title,
          action: a.approve,
          run: () => {
            setPicked(item.inboxId);
            return api.makeTask(item.inboxId);
          },
        };
      case 'teams-card':
        return {
          title: a.teamsCard(item.task.cardType),
          detail: a.teamsCardDetail(item.task.title, item.task.requestedBy),
          action: a.createCard,
          run: () => api.createCard(item.task.id),
        };
      case 'release-plan':
        return {
          title: a.releasePlan(item.taskIds.length),
          detail: a.releasePlanDetail(item.scheduledFor ? dayAndTime(item.scheduledFor, now).toLowerCase() : null),
          action: a.schedule,
          run: () => open({ kind: 'schedule-release', taskIds: item.taskIds, ...(item.scheduledFor ? { scheduledFor: item.scheduledFor } : {}) }),
        };
      case 'tell-requester':
        return {
          title: t.people.tell.approvalTitle(item.who),
          detail: `${cardRef(item.task)} ${item.task.cardId === undefined ? '' : item.task.title}`.trim(),
          action: t.people.tell.approvalAction,
          run: () => open({ kind: 'tell-requester', taskId: item.task.id }),
        };
      case 'wiki': {
        const system = snapshot.systems.find((each) => each.id === item.task.systemId)?.name ?? '';
        const ref = item.task.cardId === undefined ? item.task.title : `#${item.task.cardId} ${item.task.title}`;
        return item.ready
          ? { title: t.people.wiki.readyTitle, detail: t.people.wiki.suggestDetail(ref, system), action: t.people.wiki.readyAction, run: () => open({ kind: 'wiki', taskId: item.task.id }) }
          : { title: t.people.wiki.suggestTitle, detail: t.people.wiki.suggestDetail(ref, system), action: t.people.wiki.suggestAction, run: () => api.proposeWiki(item.task.id) };
      }
    }
  }
  const opensDialog = (item: Approval): boolean => item.kind === 'release-plan' || item.kind === 'fix' || item.kind === 'tell-requester' || (item.kind === 'wiki' && item.ready);
  return (item) => ({ ...lines(item), opensDialog: opensDialog(item) });
}

/** A chave de uma linha para aprovar, estável entre leituras. */
export const approvalRowKey = (item: Approval): string => `${item.kind}-${'task' in item ? item.task.id : 'inboxId' in item ? item.inboxId : 'plan'}-${'messageId' in item ? item.messageId : ''}`;

export function Approvals(): ReactNode {
  const { snapshot, now, systemId, notify } = useApp();
  const items = useMemo(() => forApproval(snapshot, now, systemId), [snapshot, now, systemId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const shown = pageOf(items, page, APPROVAL_PAGE);
  const id = useId();
  const a = c.approvals;

  const lineOf = useApprovalLine();

  return (
    <Panel aria-labelledby={id} data-tour="approvals" className="gap-0 py-0">
      <RoomHeader id={id} title={a.title} hint={a.hint} help="approvals" />
      {items.length === 0 ? (
        <EmptyState needs={['ai']} connectText={t.help.empty.blocks.approvals} quietText={t.help.empty.quiet.approvals} />
      ) : (
        <>
        <ul className="divide-y divide-border pb-1">
          {shown.items.map((item) => {
            const key = approvalRowKey(item);
            const line = lineOf(item);
            return (
              <li key={key} className="flex items-start gap-3 px-4 py-2.5">
                <When iso={item.at} now={now} />
                <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', KIND_DOT[approvalKind(item)])} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{line.title}</span>
                  <span className="block truncate text-caption text-muted-foreground">{line.detail}</span>
                </span>
                <Button
                  size="sm"
                  busy={busy === key}
                  aria-label={`${line.action}: ${line.title}`}
                  onClick={() => {
                    setBusy(key);
                    Promise.resolve(line.run())
                      .then(() => !line.opensDialog && notify(a.done))
                      .catch(() => notify(a.failed))
                      .finally(() => setBusy(null));
                  }}
                >
                  {line.action}
                </Button>
              </li>
            );
          })}
        </ul>
        <div className="px-4 pb-3">
          <Pager label={a.title} page={shown} onPage={setPage} />
        </div>
        </>
      )}
    </Panel>
  );
}
