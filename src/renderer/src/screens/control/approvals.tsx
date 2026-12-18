import type { ArtifactLink } from '@shared/domain/tasks/trail';
import { CheckCheck } from 'lucide-react';
import { homologCode } from '@shared/domain/delivery/homolog-group';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { approvalKeyOf, forApproval } from '@shared/domain/control/room';
import type { Task } from '@shared/domain/model';
import type { Approval } from '@shared/domain/control/room';
import type { ChatRequest } from '@shared/domain/chat/model';
import type { Snapshot } from '@shared/domain/snapshot';
import { dayAndTime } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { useApp } from '@/lib/app';
import { useCardFirst } from '@/lib/card-first';
import { navigate } from '@/lib/router';
import { EmptyState } from '@/components/help';
import { t } from '@/textos';
import { KIND_DOT, RoomHeader, c, cardRef } from './shared';
import type { Kind } from './shared';
import { isSameDay } from '@shared/kernel/time';
import { clock as clockOf, dayLabel } from '@shared/presentation/format/dates';

/* ----------------------------------------------------- para aprovar (IA) */

export function approvalKind(item: Approval): Kind {
  if (item.kind === 'tell-requester') return 'ok';
  if (item.kind === 'wiki' || item.kind === 'bug-fix' || item.kind === 'build-fix' || item.kind === 'branch-resolution' || item.kind === 'security-fix' || item.kind === 'screen-heal') return 'agent';
  if (item.kind === 'vscode') return 'agent';
  if (item.kind === 'flaky' || item.kind === 'pr-env-off') return 'release';
  if (item.kind === 'hotfix-back') return 'pr';
  if (item.kind === 'homolog-post' || item.kind === 'card-sync' || item.kind === 'incident') return 'card';
  if (item.kind === 'chat-request') return item.request.kind === 'teams-message' || item.request.kind === 'teams-post' ? 'request' : 'card';
  return item.kind === 'request' ? 'request' : item.kind === 'teams-card' ? 'card' : item.kind === 'release-plan' || item.kind === 'runbook-step' ? 'release' : item.kind === 'fix' ? 'agent' : item.kind === 'pr-replies' ? 'pr' : 'card';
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
  /** O que aprovar vai fazer lá fora, numa frase ou mais (a caixa "Para aprovar" mostra). */
  effect: string[];
}

/** O que dizer e o que fazer com cada coisa para aprovar: o bloco da Sala e a caixa "Precisa de mim" usam o mesmo. */
export function useApprovalLine(): (item: Approval) => ApprovalLine {
  const { api, snapshot, now, open, setPicked } = useApp();
  const cardFirst = useCardFirst();
  const a = c.approvals;
  const k = t.consent;
  const taskRef = (task: Task): string => `${cardRef(task)} ${task.title}`.trim();
  /** Quem aprovou no grupo de homologação (ou em outro lugar, pelo de acordo do cliente). */
  const homologBridge = (taskIds: readonly string[]): string | null => {
    const approved = taskIds.flatMap((id) => snapshot.tasks.filter((task) => task.id === id && task.consent?.kind === 'client'));
    if (approved.length === 0) return null;
    // O de acordo que veio do grupo leva o código da tarefa (#H-1234) na evidência.
    const inGroup = approved.filter((task) => task.consent!.evidence.includes(homologCode(task)));
    if (approved.length > 1) return inGroup.length === approved.length ? t.homologBridge.approvedMany(approved.length) : t.homologBridge.consentMany(approved.length);
    return inGroup.length === 1 ? t.homologBridge.approvedBy(approved[0]!.consent!.by) : t.homologBridge.consentBy(approved[0]!.consent!.by);
  };
  function lines(item: Approval): Omit<ApprovalLine, 'opensDialog' | 'effect'> {
    switch (item.kind) {
      case 'bug-fix':
        return { title: k.item.bugFix, detail: taskRef(item.task), action: k.approve, run: () => api.startFix(item.task.id, { draft: true, why: 'bug' }) };
      case 'build-fix':
        return { title: k.item.buildFix(item.pipeline), detail: taskRef(item.task), action: k.approve, run: () => api.startFix(item.task.id, { why: 'build' }) };
      case 'flaky':
        return { title: k.item.flaky(item.pipeline), detail: taskRef(item.task), action: k.approve, run: () => api.retryFlakyRun(item.runId) };
      case 'branch-resolution':
        return { title: k.item.branchResolution(item.repository), detail: taskRef(item.task), action: k.approve, run: () => api.useBranchResolution(item.task.id, item.repositoryId) };
      case 'hotfix-back':
        return { title: k.item.hotfixBack(item.name), detail: '', action: k.approve, run: () => api.bringBackHotfix(item.releaseId) };
      case 'homolog-post':
        return { title: k.item.homologPost(item.chat), detail: taskRef(item.task), action: k.approve, run: () => api.postToHomologGroup(item.task.id) };
      case 'card-sync':
        return { title: k.item.cardSync, detail: taskRef(item.task), action: k.approve, run: () => api.sendCardChanges(item.task.id) };
      case 'pr-env-off':
        return { title: k.item.prEnvOff(item.name), detail: '', action: k.approve, run: () => api.stopPrEnvironment(item.envId) };
      case 'incident':
        return { title: k.item.incident(item.alarm), detail: '', action: k.approve, run: () => api.makeIncidentCard(item.incidentId) };
      case 'chat-request':
        return { title: chatRequestTitle(item.request, snapshot), detail: chatRequestDetail(item.request), action: k.approve, run: () => api.approveChatRequest(item.request.id) };
      case 'vscode': {
        const task = item.session.taskId ? snapshot.tasks.find((each) => each.id === item.session.taskId) : undefined;
        return {
          title: t.dezembro.vscode.approvalTitle(item.pending.title),
          detail: `${item.session.agent} · ${task ? taskRef(task) : item.session.title}`,
          action: k.approve,
          run: async () => {
            if ((await api.answerVsCodeAgent(item.pending.id, true)) === 'gone') throw new Error(t.dezembro.vscode.gone);
          },
        };
      }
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
      case 'security-fix':
        return { title: t.security.approval(item.title), detail: `${cardRef(item.task)} ${item.task.title}`, action: k.approve, run: () => api.startFix(item.task.id, { why: 'security' }) };
      case 'screen-heal':
        return { title: t.screenTest.approval(item.file), detail: `${cardRef(item.task)} ${item.task.title}`, action: k.approve, run: () => api.startFix(item.task.id, { why: 'screen-test' }) };
      case 'dossier':
        return { title: t.dossier.approval(item.version), detail: `${cardRef(item.task)} ${item.task.title}`, action: t.dossier.approvalAction, run: () => api.attachDossier(item.task.id) };
      case 'request':
        return {
          title: a.request(item.from),
          detail: item.title,
          action: cardFirst.required ? t.cardRequired.makeCard : a.approve,
          run: () => {
            // Com o Azure ligado, o pedido vira card: o rascunho abre para conferir antes de criar.
            const request = snapshot.inbox.find((each) => each.id === item.inboxId);
            if (cardFirst.required && request) return cardFirst.fromRequest(request);
            setPicked(item.inboxId);
            return api.makeTask(item.inboxId);
          },
        };
      case 'task-card':
        return { title: t.cardRequired.approvalTitle, detail: taskRef(item.task), action: t.cardRequired.makeCard, run: () => cardFirst.forTask(item.task) };
      case 'teams-card':
        return {
          title: a.teamsCard(item.task.cardType),
          detail: a.teamsCardDetail(item.task.title, item.task.requestedBy, item.task.origin?.request.source === 'email'),
          action: a.createCard,
          run: () => api.createCard(item.task.id),
        };
      case 'release-plan':
        return {
          title: a.releasePlan(item.taskIds.length),
          detail: [homologBridge(item.taskIds), a.releasePlanDetail(item.scheduledFor ? dayAndTime(item.scheduledFor, now).toLowerCase() : null)].filter(Boolean).join(' · '),
          action: a.schedule,
          run: () => open({ kind: 'schedule-release', taskIds: item.taskIds, ...(item.scheduledFor ? { scheduledFor: item.scheduledFor } : {}) }),
        };
      case 'runbook-step':
        return {
          title: t.runbook.waitingYou(item.title),
          detail: `${item.release} · ${t.runbook.waitingYouDetail}`,
          action: t.runbook.see,
          // Abre o passo a passo: marcar feito um script de banco é decisão de quem rodou, nunca em lote.
          run: () => open({ kind: 'peek', target: { kind: 'release', releaseId: item.releaseId } }),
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
  const opensDialog = (item: Approval): boolean => item.kind === 'task-card' || (item.kind === 'request' && cardFirst.required) || item.kind === 'release-plan' || item.kind === 'runbook-step' || item.kind === 'fix' || item.kind === 'tell-requester' || (item.kind === 'wiki' && item.ready);
  function effect(item: Approval): string[] {
    const e = k.effect;
    switch (item.kind) {
      case 'fix':
        return [e.fix];
      case 'pr-replies':
        return [e.prReplies];
      case 'card-message':
        return [item.action === 'reply' ? e.cardReply : e.cardApply];
      case 'test-plan':
        return [e.testPlan];
      case 'dossier':
        return [t.dossier.approvalEffect];
      case 'security-fix':
        return [t.security.approvalEffect];
      case 'screen-heal':
        return [t.screenTest.approvalEffect];
      case 'request':
        return [cardFirst.required ? t.cardRequired.approvalEffect : e.request];
      case 'task-card':
        return [t.cardRequired.approvalEffect];
      case 'teams-card':
        return [e.teamsCard];
      case 'bug-fix':
        return [e.bugFix];
      case 'build-fix':
        return [e.buildFix];
      case 'flaky':
        return [e.flaky];
      case 'branch-resolution':
        return [e.branchResolution(item.base)];
      case 'hotfix-back':
        return [e.hotfixBack];
      case 'homolog-post':
        return [e.homologPost];
      case 'card-sync':
        return [...(item.move ? [e.cardMove(item.move.from, item.move.to)] : []), ...(item.notes > 0 ? [e.cardNotes(item.notes)] : []), ...(item.homolog > 0 ? [e.cardHomolog(item.homolog)] : [])];
      case 'pr-env-off':
        return [e.prEnvOff(k.offReason[item.reason])];
      case 'incident':
        return [e.incident];
      case 'wiki':
        return [item.ready ? e.wikiReady : e.wikiSuggest];
      case 'tell-requester':
        return [e.tell];
      case 'release-plan':
        return [e.releasePlan];
      case 'runbook-step':
        return [e.runbookStep];
      case 'chat-request':
        return [chatRequestEffect(item.request)];
      case 'vscode':
        return [t.dezembro.vscode.effect(item.session.agent, item.pending.tool)];
    }
  }
  return (item) => ({ ...lines(item), opensDialog: opensDialog(item), effect: effect(item) });
}

/** O título de um pedido da conversa: o que vai sair e para onde. */
export function chatRequestTitle(request: ChatRequest, snapshot: Pick<Snapshot, 'tasks' | 'incidents'>): string {
  const r = t.chat.request;
  const cardOf = (taskId: string): string => {
    const task = snapshot.tasks.find((each) => each.id === taskId);
    return task ? `${cardRef(task)} ${task.title}`.trim() : taskId;
  };
  switch (request.kind) {
    case 'teams-message':
      return r.teams(request.to);
    case 'card-comment':
      return r.comment(cardOf(request.taskId));
    case 'card-done':
      return r.cardDone(cardOf(request.taskId));
    case 'teams-post':
      return r.teamsPost(request.to, r.teamsPostWhat[request.origin ?? 'chat']);
    case 'incident-card':
      return r.incident((snapshot.incidents ?? []).find((each) => each.id === request.incidentId)?.alarm ?? request.incidentId);
    case 'agents-md':
      return r.agentsMd(request.repository);
    case 'card-state':
      return t.reorganize.request.state(`#${request.cardId} ${request.title}`.trim(), request.to);
    case 'card-parent':
      return t.reorganize.request.parent(`#${request.cardId} ${request.title}`.trim(), `#${request.parentId} ${request.parentTitle}`.trim());
    case 'card-detail':
      return t.reorganize.request.detail(`#${request.cardId} ${request.title}`.trim());
    case 'card-new':
      return t.reorganize.request.new(request.title);
    case 'card-hours':
      return t.realTime.request(`#${request.cardId} ${request.title}`.trim(), request.hours, request.day);
    case 'card-links':
      return t.trail.request(`#${request.cardId} ${request.title}`.trim(), request.links.length);
    case 'card-draft':
      return t.cardsAhead.draftTitle(request.title, request.draft.cards.length);
    case 'card-story':
      return t.cardsAhead.storyTitle(request.cardId, request.progress);
    case 'lane-send':
      return t.esteira.request.title(request.title);
    case 'branch-delete':
      return t.branches.request.title(request.repository, request.branches.map((each) => each.name));
  }
}

/** O que aprovar faz lá fora. */
export function chatRequestEffect(request: ChatRequest): string {
  const e = t.chat.request.effect;
  switch (request.kind) {
    case 'teams-message':
      return e.teams;
    case 'card-comment':
      return e.comment;
    case 'card-done':
      return e.cardDone;
    case 'teams-post':
      return request.image ? e.teamsPostImage : e.teamsPost;
    case 'incident-card':
      return e.incident;
    case 'agents-md':
      return e.agentsMd;
    case 'card-state':
    case 'card-parent':
    case 'card-detail':
    case 'card-new':
      return t.reorganize.request.effect[request.kind === 'card-state' ? 'state' : request.kind === 'card-parent' ? 'parent' : request.kind === 'card-detail' ? 'detail' : 'new'];
    case 'card-hours':
      return t.realTime.effect;
    case 'card-links':
      return t.trail.effect;
    case 'card-draft':
      return t.cardsAhead.draftEffect;
    case 'card-story':
      return t.cardsAhead.storyEffect;
    case 'lane-send':
      return t.esteira.actions.approveHint;
    case 'branch-delete':
      return t.branches.request.effect;
  }
}

const artifactLabel = (link: ArtifactLink): string =>
  link.kind === 'branch' ? link.branch : link.kind === 'commit' ? link.sha.slice(0, 7) : link.kind === 'build' ? link.label : `PR ${link.id}`;

/** O texto que vai, quando há um. */
export const chatRequestDetail = (request: ChatRequest): string =>
  request.kind === 'card-state' || request.kind === 'card-parent' || request.kind === 'card-hours'
    ? request.asked
    : request.kind === 'card-detail' || request.kind === 'card-new'
      ? `"${request.summary.length > 280 ? `${request.summary.slice(0, 279)}…` : request.summary}"`
      : request.kind === 'agents-md' ? t.dezembro.agentsMd.approvalDetail
      : request.kind === 'card-links' ? request.links.map(artifactLabel).join(' · ')
      : request.kind === 'card-draft' ? `${t.cardsAhead.draftFrom[request.source]} · ${request.draft.cards.map((card) => card.title).join(' · ')}`
      : request.kind === 'card-story' ? `${request.done}${request.next ? ` → ${request.next}` : ''}`
      : request.kind === 'lane-send' ? t.esteira.request.detail(request.branch, request.pipelines)
      : 'text' in request ? `"${request.text.length > 280 ? `${request.text.slice(0, 279)}…` : request.text}"` : '';

/** A chave de uma linha para aprovar, estável entre leituras. */
export const approvalRowKey = (item: Approval): string => approvalKeyOf(item);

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
      <RoomHeader id={id} icon={<CheckCheck aria-hidden className="size-3.5 text-kind-request" />} title={a.title} hint={a.hint} help="approvals" />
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

/** A hora de algo que aconteceu: só a hora, e o dia quando não foi hoje. */
function When({ iso, now }: { iso: string; now: Date }): ReactNode {
  const at = new Date(iso);
  return (
    <time dateTime={iso} className="flex w-12 shrink-0 flex-col pt-0.5 font-mono text-caption leading-tight text-muted-foreground tabular-nums">
      {clockOf(at)}
      {isSameDay(at, now) ? null : <span className="text-[0.6875rem]">{dayLabel(at, now)}</span>}
    </time>
  );
}
