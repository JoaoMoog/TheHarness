import { FolderOpen, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import type { MaestroApi } from '@shared/contracts/api';
import { dayAndTime } from '@shared/presentation/format/dates';
import { stageForEnvironment } from '@shared/domain/delivery/pipeline';
import { RELEASE_ACTIVE } from '@shared/domain/delivery/release';
import { homologGroupOf } from '@shared/domain/delivery/homolog-group';
import type { NextAction } from '@shared/domain/tasks/route';
import { Button } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * O próximo passo de uma tarefa, com o botão que o faz: no alto da tela da
 * tarefa (com a frase que explica) e, desde a 0.30.0, na Sala (só os botões,
 * ao lado do caminho até a produção, e no cartão "Agora").
 */

function AiNote(): ReactNode {
  return (
    <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
      <Sparkles aria-hidden className="size-3.5" />
      {t.common.aiCost}
    </span>
  );
}

/** "Abrir no VS Code": os repositórios da tarefa, no editor deste computador. */
export async function openEditor(api: MaestroApi, taskId: string, notify: (text: string) => void): Promise<void> {
  const editor = await api.openTaskInEditor(taskId).catch(() => 'none' as const);
  if (editor === 'folder') notify(t.common.openedFolder);
  else if (editor === 'none') notify(t.common.noFolder);
}

/** O único próximo passo da tarefa, com o botão que o faz. */
export function NextStep({ task, action, compact = false }: { task: Task; action: NextAction; compact?: boolean }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const [busy, setBusy] = useState(false);
  // Com o grupo de homologação escolhido e o Teams conectado, o roteiro vai para o grupo, e a resposta volta sozinha.
  const toGroup = homologGroupOf(snapshot.variables) !== null && snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected');

  async function work(job: () => Promise<void>, done: string): Promise<void> {
    setBusy(true);
    try {
      await job();
      notify(done);
    } finally {
      setBusy(false);
    }
  }

  const a = t.tasks.action;
  // Na Sala, só os botões: o caminho ao lado já diz onde a tarefa está.
  const Hint = ({ children }: { children: ReactNode }): ReactNode => (compact ? null : <p className="text-muted-foreground">{children}</p>);
  const B = (props: ComponentProps<typeof Button>): ReactNode => <Button size={compact ? 'sm' : undefined} {...props} />;
  switch (action.kind) {
    case 'start':
      return (
        <>
          <Hint>{a.startHint}</Hint>
          <B variant="primary" onClick={() => open({ kind: 'start', taskId: task.id })}>
            {a.start}
          </B>
        </>
      );
    case 'code':
      return (
        <>
          <Hint>{a.code}</Hint>
          <B
            variant="primary"
            icon={<FolderOpen aria-hidden className="size-4" />}
            onClick={() => void openEditor(api, task.id, notify)}
          >
            {t.common.openInEditor}
          </B>
        </>
      );
    case 'send-changes':
      return (
        <>
          <Hint>{t.route.unsentChanges(action.count)}.</Hint>
          <B
            variant="primary"
            busy={busy}
            onClick={() =>
              void work(async () => {
                const sent = await api.sendTaskChanges(task.id);
                const left = sent.filter((each) => each.uncommitted > 0);
                if (left.length > 0) notify(t.tasks.toast.uncommitted(left.map((each) => each.repository), left.reduce((total, each) => total + each.uncommitted, 0)));
              }, t.tasks.toast.sent).catch((error: unknown) =>
                // A procura de segredos parou o envio: a tarefa mostra onde, em "Segredo no código".
                notify(String((error as Error)?.message ?? error).includes('secrets-found') ? t.app.secrets.sendBlocked(task.secretScan?.findings.length ?? 1) : t.tasks.toast.sendFailed),
              )
            }
          >
            {a.sendChanges}
          </B>
        </>
      );
    case 'request-review':
      return (
        <>
          <Hint>{t.review[task.review.status]}.</Hint>
          <span className="flex flex-wrap items-center gap-3">
            {compact ? null : <AiNote />}
            <B
              variant="primary"
              busy={busy}
              onClick={() => void work(() => api.requestReview(task.id), t.tasks.toast.reviewed).catch(() => notify(t.tasks.toast.reviewFailed))}
            >
              {busy ? a.reviewing : a.requestReview}
            </B>
          </span>
        </>
      );
    case 'promote': {
      const booked = task.promotions[action.environment].scheduledFor;
      return (
        <>
          <Hint>
            {booked ? `${t.route.scheduled(dayAndTime(booked, now).toLowerCase())}.` : a.readyFor(t.environment[action.environment])}
          </Hint>
          <B variant="primary" onClick={() => open({ kind: 'promote', taskId: task.id, environment: action.environment })}>
            {a.promote(t.environment[action.environment])}
          </B>
        </>
      );
    }
    case 'run-pipeline': {
      const repositoryIds = new Set(task.repositories.map((repository) => repository.repositoryId));
      const pipeline = snapshot.pipelines.find(
        (candidate) => repositoryIds.has(candidate.repositoryId) && stageForEnvironment(candidate, action.environment),
      );
      return (
        <>
          <Hint>{t.route.waitingPipeline}.</Hint>
          <B
            variant="primary"
            disabled={!pipeline}
            onClick={() =>
              pipeline && open({ kind: 'run', pipelineId: pipeline.id, taskId: task.id, environment: action.environment })
            }
          >
            {a.runPipeline(t.environment[action.environment])}
          </B>
        </>
      );
    }
    case 'write-test-script':
      return (
        <>
          <Hint>{t.route.testScriptNotSent}.</Hint>
          <span className="flex flex-wrap items-center gap-3">
            {compact ? null : <AiNote />}
            <B variant="primary" busy={busy} onClick={() => work(() => api.sendTestScript(task.id), toGroup ? t.homologGroup.task.posted : t.tasks.toast.testScript)}>
              {toGroup ? t.homologGroup.task.post : a.writeTestScript}
            </B>
          </span>
        </>
      );
    case 'wait-client':
      return (
        <>
          <Hint>{task.homologPost?.status === 'waiting' ? t.homologGroup.task.waitingGroup(task.homologPost.chatName) : a.waitClient}</Hint>
          <span className="flex flex-wrap gap-2">
            <B onClick={() => work(() => api.recordClientValidation(task.id, 'rejected'), t.tasks.toast.clientRejected)}>
              {a.clientRejected}
            </B>
            <B
              variant="primary"
              onClick={() => work(() => api.recordClientValidation(task.id, 'approved'), t.tasks.toast.clientApproved)}
            >
              {a.clientApproved}
            </B>
          </span>
        </>
      );
    case 'wait': {
      const running = task.promotions[action.environment].status === 'pipeline-running';
      const environment = t.environment[action.environment];
      return <Hint>{running ? a.waitPipeline(environment) : a.waitPullRequest(environment)}</Hint>;
    }
    case 'release': {
      const r = t.release.task;
      const release = (snapshot.releases ?? []).find((each) => each.taskIds.includes(task.id) && RELEASE_ACTIVE.includes(each.status));
      if (release) {
        return (
          <>
            <Hint>{r.inRelease(t.release.status[release.status])}</Hint>
            <B onClick={() => navigate({ screen: 'promotions' })}>{r.openReleases}</B>
          </>
        );
      }
      return task.consent ? (
        <>
          <Hint>{r.ready(task.consent.by)}</Hint>
          <span className="flex flex-wrap items-center gap-3">
            <B variant="ghost" onClick={() => open({ kind: 'consent', taskId: task.id })}>
              {t.release.changeConsent}
            </B>
            <B variant="primary" onClick={() => navigate({ screen: 'promotions' })}>
              {r.openReleases}
            </B>
          </span>
        </>
      ) : (
        <>
          <Hint>{r.needsConsent}</Hint>
          <B variant="primary" onClick={() => open({ kind: 'consent', taskId: task.id })}>
            {t.release.recordConsent}
          </B>
        </>
      );
    }
    case 'none':
      return <Hint>{a.done}</Hint>;
  }
}

