import { ArrowUpRight, CalendarClock, ExternalLink, Flag, GitMerge, LoaderCircle, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { FlowAgentId, Task } from '@shared/domain/model';
import { crewOf } from '@shared/domain/ai/mascots';
import { dueInfo, timeAgo } from '@shared/presentation/format/dates';
import type { DueInfo } from '@shared/presentation/format/dates';
import { buildOverview } from '@shared/domain/tasks/overview';
import type { Route } from '@shared/contracts/routes';
import { attentionLine, attentionTone, showsOnCard } from '@/components/attention';
import { Button, Pill, ToneIcon, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Mascot } from '@/components/mascot';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * O que uma tarefa tem a dizer na lista da Sala, sem abrir a tarefa: o prazo,
 * a marca de urgente, o agente trabalhando nela agora e os avisos que precisam
 * da pessoa (a pipeline que quebrou, a correção da IA pronta, a branch atrás
 * da dev, pronta para homologação), cada um com o botão que resolve.
 */

export function dueText(due: DueInfo): string {
  if (due.days < 0) return t.tasks.due.overdue(due.day);
  if (due.days === 0) return t.tasks.due.today;
  if (due.days === 1) return t.tasks.due.tomorrow;
  return t.tasks.due.on(due.day);
}

const DUE_TONE: Record<DueInfo['tone'], Tone> = { danger: 'danger', warning: 'warn', neutral: 'neutral' };

export function DuePill({ dueOn, now }: { dueOn: string; now: Date }): ReactNode {
  const due = dueInfo(dueOn, now);
  return (
    <Pill
      tone={DUE_TONE[due.tone]}
      icon={due.tone === 'neutral' ? <CalendarClock aria-hidden className="size-3.5 text-muted-foreground" /> : undefined}
    >
      {dueText(due)}
    </Pill>
  );
}

/** Marca uma tarefa que deve furar a fila. */
export function UrgentMark(): ReactNode {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-foreground">
      {/* Vermelho é só para produção (uma coisa por vez): urgente é âmbar. */}
      <Flag aria-hidden className="size-3.5 text-warning" fill="currentColor" />
      {t.tasks.urgent}
    </span>
  );
}

export interface Alert {
  reason: string;
  tone: Tone;
  /** Um link para fora, como o pull request da correção da IA. */
  url?: string;
  /** A branch da tarefa está atrás desta e dá para juntar sem conflito: o cartão oferece "Atualizar com a dev". */
  updateFrom?: string;
  /** Pronta para homologação: o cartão oferece subir, com a janela de sempre. */
  promoteHml?: boolean;
  /** Uma Subida marcada para hoje: o caminho da tarefa já diz isso, então a Sala não repete. */
  promotionToday?: boolean;
  /** Um lugar do app que explica o alerta, como a execução que quebrou. */
  to?: Route;
}

/** O que um agente está fazendo agora nesta tarefa, se algum está. */
export function agentNow(task: Task): string | null {
  const n = t.overview.agentNow;
  if (task.fix?.status === 'running') return n.fixing;
  if (task.reproduction?.status === 'running') return n.reproducing;
  if (task.prevalidation?.status === 'running' || task.prevalidation?.status === 'queued') return n.prevalidating;
  if (Object.values(task.promotions).some((promotion) => promotion.aiReview?.status === 'running')) return n.reviewing;
  return null;
}

/** "Atualizar com a dev": traz a branch de desenvolvimento para a da tarefa, só neste computador. */
function UpdateBranch({ taskId, base }: { taskId: string; base: string }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const u = t.overview.branchUpdate;

  async function update(): Promise<void> {
    setBusy(true);
    try {
      const results = await api.updateTaskBranch(taskId);
      for (const done of results) {
        if (done.result === 'merged') notify(u.merged(done.repository, base));
        else if (done.result === 'up-to-date') notify(u.upToDate(done.repository));
        else if (done.result === 'conflict') notify(u.conflict(done.repository, done.conflicts.join(', ')));
        else notify(u.dirty(done.repository));
      }
    } catch {
      notify(u.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="max-w-full">
      <Button size="sm" variant="ghost" busy={busy} icon={<GitMerge aria-hidden className="size-3.5" />} onClick={() => void update()} className="-ml-2 h-auto min-h-7 justify-start py-1 text-left whitespace-normal">
        {busy ? u.working : u.action(base)}
      </Button>
    </span>
  );
}

/**
 * "Atualizar cards": lê agora os cards da pessoa no Azure, em vez de esperar a
 * próxima verificação. Passando o mouse, diz quando foram lidos pela última vez.
 */
export function RefreshCards({ size }: { size?: 'sm' }): ReactNode {
  const { api, notify, snapshot, now } = useApp();
  const [busy, setBusy] = useState(false);
  const readAt = snapshot.connections.find((connection) => connection.id === 'azure')?.cardsReadAt;

  async function refresh(): Promise<void> {
    setBusy(true);
    const before = new Set(api.getSnapshot().tasks.map((task) => task.id));
    try {
      await api.refreshCards();
      const arrived = api.getSnapshot().tasks.filter((task) => !before.has(task.id) && task.card?.arrivedAt).length;
      notify(arrived > 0 ? t.cards.newOnes(arrived) : t.cards.refreshed);
    } catch {
      // O que deu errado aparece na conexão do Azure.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      size={size}
      variant={size ? 'ghost' : undefined}
      busy={busy}
      icon={<RefreshCw aria-hidden className={size ? 'size-3.5' : 'size-4'} />}
      title={readAt ? t.cards.checked(timeAgo(readAt, now)) : undefined}
      onClick={() => void refresh()}
    >
      {busy ? t.cards.refreshing : t.cards.refresh}
    </Button>
  );
}

/**
 * Os avisos de cada tarefa, de uma vez para a lista toda. A execução que
 * quebrou numa tarefa vai para a linha dela, com "Ver por que quebrou"; as que
 * não são de uma tarefa ficam na saúde por repositório e no fluxo ao vivo.
 */
export function useTaskAlerts(): ReadonlyMap<string, Alert[]> {
  const { snapshot, now, systemId } = useApp();
  return useMemo(() => {
    const byTask = new Map<string, Alert[]>();
    for (const item of buildOverview(snapshot, now, systemId).attention) {
      if (item.kind === 'pipeline-failed') {
        const taskId = snapshot.runs.find((run) => run.id === item.runId)?.taskId;
        const line = attentionLine(item, snapshot, now);
        if (!taskId || !line) continue;
        byTask.set(taskId, [...(byTask.get(taskId) ?? []), { reason: `${line.title}: ${line.reason}`, tone: attentionTone(item), to: line.to }]);
        continue;
      }
      if (!showsOnCard(item)) continue;
      const line = attentionLine(item, snapshot, now);
      if (!line) continue;
      const alert: Alert = { reason: line.reason, tone: attentionTone(item) };
      if (item.kind === 'fix-ready' && item.url) alert.url = item.url;
      if (item.kind === 'branch-behind' && item.conflicts.length === 0) alert.updateFrom = item.base;
      if (item.kind === 'homologation-ready') alert.promoteHml = true;
      if (item.kind === 'promotion-today') alert.promotionToday = true;
      byTask.set(item.taskId, [...(byTask.get(item.taskId) ?? []), alert]);
    }
    return byTask;
  }, [snapshot, now, systemId]);
}

/** Um agente trabalhando nesta tarefa agora, numa linha: a pessoa vê sem abrir a tarefa. */
/** Quem é o agente trabalhando agora, para o mascote ao lado da frase. */
function agentWho(task: Task): FlowAgentId | null {
  if (task.fix?.status === 'running') return 'fixer';
  if (task.reproduction?.status === 'running') return 'reproducer';
  if (task.prevalidation?.status === 'running' || task.prevalidation?.status === 'queued') return 'prevalidator';
  if (Object.values(task.promotions).some((promotion) => promotion.aiReview?.status === 'running')) return 'code-reviewer';
  return null;
}

/**
 * O agente trabalhando, numa linha com o mascote dele. `besideCrew`: onde a
 * equipe aparece embaixo do card (`agent-crew.tsx`), a linha não repete.
 */
export function AgentWorking({ task, className, besideCrew = false }: { task: Task; className?: string; besideCrew?: boolean }): ReactNode {
  const { now } = useApp();
  const working = agentNow(task);
  if (!working) return null;
  if (besideCrew && crewOf(task, now)) return null;
  const who = agentWho(task);
  return (
    <span className={cx('flex items-center gap-1.5 text-caption text-primary', className)} aria-live="polite">
      {who ? <Mascot id={who} mood="working" size="xs" /> : <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />}
      {who ? <span className="font-medium">{t.mascots.names[who]}:</span> : null}
      {working}
    </span>
  );
}

/** Os avisos de uma tarefa, por inteiro, cada um com o botão que resolve. */
export function TaskAlerts({ task, alerts, className }: { task: Task; alerts: readonly Alert[]; className?: string }): ReactNode {
  const { open } = useApp();
  if (alerts.length === 0) return null;
  return (
    <ul aria-label={t.overview.alertsOf(task.title)} className={cx('flex flex-col gap-1', className)}>
      {alerts.map((alert) => (
        <li key={alert.reason} className="flex items-start gap-1.5 text-caption leading-snug">
          <ToneIcon tone={alert.tone} className="mt-px size-3.5 shrink-0" />
          <span className="flex min-w-0 flex-col items-start gap-0.5 [overflow-wrap:anywhere]">
            {alert.reason}
            {alert.url ? (
              <a href={alert.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                {t.overview.agentNow.openFix}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            ) : null}
            {alert.to ? (
              <a href={hrefFor(alert.to)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                {t.overview.whyBroke}
              </a>
            ) : null}
            {alert.updateFrom ? <UpdateBranch taskId={task.id} base={alert.updateFrom} /> : null}
            {alert.promoteHml ? (
              <span>
                <Button size="sm" variant="ghost" className="-ml-2" icon={<ArrowUpRight aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'promote', taskId: task.id, environment: 'hml' })}>
                  {t.tasks.action.promote(t.environment.hml)}
                </Button>
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
