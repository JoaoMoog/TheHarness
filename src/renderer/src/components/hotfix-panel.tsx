import { CircleCheck, CircleDashed, CircleDot, CircleX, GitBranch } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { hotfixBranchOf, hotfixRelease, hotfixStep } from '@shared/domain/delivery/hotfix';
import type { HotfixStep } from '@shared/domain/delivery/hotfix';
import { Button, Code, Field, Panel, TextArea, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const h = t.hotfix;

/** Um bug que ainda não terminou pode virar hotfix; uma tarefa que já é hotfix mostra o caminho. */
export function showsHotfix(task: Task): boolean {
  if (task.hotfix) return true;
  if (task.stage === 'done') return false;
  const type = (task.card?.type ?? task.cardType ?? '').toLowerCase();
  return type.includes('bug') || task.priority === 1;
}

type Mark = 'done' | 'now' | 'later' | 'failed';
const STEP_INDEX: Record<HotfixStep, number> = { branch: 0, fix: 1, ship: 2, shipping: 2, 'bring-back': 3, done: 4, failed: 2 };

function Step({ mark, title, children }: { mark: Mark; title: string; children?: ReactNode }): ReactNode {
  const Icon = { done: CircleCheck, now: CircleDot, later: CircleDashed, failed: CircleX }[mark];
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5" aria-current={mark === 'now' ? 'step' : undefined}>
      <Icon aria-hidden className={cx('mt-0.5 size-5', mark === 'done' ? 'text-success' : mark === 'now' ? 'text-primary' : mark === 'failed' ? 'text-destructive' : 'text-muted-foreground')} />
      <div className="flex min-w-0 flex-col gap-1.5 pb-3">
        <p className={cx('text-sm font-medium', mark === 'later' ? 'text-muted-foreground' : undefined)}>{title}</p>
        {children}
      </div>
    </li>
  );
}

/**
 * O hotfix guiado na tela da tarefa: os quatro passos (branch de produção,
 * correção, subir fora da data, levar para a dev), com o que fazer em cada um.
 */
export function HotfixPanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, features, notify } = useApp();
  const id = useId();
  const reasonId = useId();
  const [busy, setBusy] = useState<'start' | 'agent' | 'editor' | 'ship' | 'back' | null>(null);
  const [reason, setReason] = useState('');
  if (!showsHotfix(task)) return null;

  const step = hotfixStep(snapshot, task);
  const release = hotfixRelease(snapshot, task);
  const at = STEP_INDEX[step];
  const mark = (index: number): Mark => (step === 'failed' && index === 2 ? 'failed' : index < at ? 'done' : index === at ? 'now' : 'later');
  const branches = task.hotfix ? task.hotfix.bases.map((base) => {
    const repository = snapshot.repositories.find((each) => each.id === base.repositoryId);
    const branch = repository ? hotfixBranchOf(task, repository) : '';
    return `${repository?.name ?? base.repositoryId}: ${branch} ← ${base.base}`;
  }) : [];

  async function run(kind: NonNullable<typeof busy>, action: () => Promise<unknown>, done?: string): Promise<void> {
    setBusy(kind);
    try {
      await action();
      if (done) notify(done);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  function ship(event: FormEvent): void {
    event.preventDefault();
    if (!reason.trim()) {
      notify(h.needReason);
      return;
    }
    void run('ship', () => api.shipHotfix({ taskId: task.id, reason }), h.shipped);
  }

  if (!task.hotfix) {
    // Ainda não é hotfix: só o convite, curto, para não ocupar a tela de um bug comum.
    return (
      <Panel aria-labelledby={id} className="gap-0 py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={id} className="flex items-center gap-1.5 font-heading text-base font-semibold">
              <GitBranch aria-hidden className="size-4 text-muted-foreground" />
              {h.title}
            </h2>
            <p className="text-caption text-muted-foreground">{h.startHint}</p>
          </div>
          <Button size="sm" variant="secondary" busy={busy === 'start'} disabled={!features.branches} onClick={() => void run('start', () => api.startHotfix({ taskId: task.id }), h.startedShort)}>
            {h.start}
          </Button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <header className="flex flex-col gap-0.5 px-4 pt-3.5 pb-2">
        <h2 id={id} className="flex items-center gap-1.5 font-heading text-base font-semibold">
          <GitBranch aria-hidden className="size-4 text-warning" />
          {h.title}
        </h2>
        <p className="text-caption text-muted-foreground">{h.hint}</p>
      </header>
      <ol className="flex flex-col px-4 pt-1 pb-2">
        <Step mark={mark(0)} title={h.steps.branch}>
          <ul className="flex flex-col gap-0.5">
            {branches.map((line) => (
              <li key={line}>
                <Code className="text-muted-foreground">{line}</Code>
              </li>
            ))}
          </ul>
        </Step>
        <Step mark={mark(1)} title={h.steps.fix}>
          {at <= 2 && step !== 'shipping' ? (
            <>
              <p className="text-caption text-muted-foreground">{h.stepHint.fix}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" busy={busy === 'editor'} disabled={busy !== null} onClick={() => void run('editor', () => api.openTaskInEditor(task.id))}>
                  {h.openEditor}
                </Button>
                {features.prevalidate ? (
                  <Button size="sm" variant="ghost" busy={busy === 'agent'} disabled={busy !== null || task.fix?.status === 'running'} onClick={() => void run('agent', () => api.runAgentFlow(task.id, 'bug'), h.agentStarted)}>
                    {h.callAgent}
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </Step>
        <Step mark={mark(2)} title={h.steps.ship}>
          {step === 'fix' || step === 'ship' || (step === 'failed' && !release?.hotfix) ? (
            <form onSubmit={ship} className="flex flex-col gap-2">
              <p className="text-caption text-muted-foreground">{h.stepHint.ship}</p>
              <Field label={h.reasonLabel} htmlFor={reasonId}>
                <TextArea id={reasonId} grow value={reason} onChange={(event) => setReason(event.target.value)} placeholder={h.reasonPlaceholder} className="min-h-14" />
              </Field>
              <div>
                <Button type="submit" size="sm" variant="primary" busy={busy === 'ship'} disabled={busy !== null || !reason.trim() || !features.promote}>
                  {h.ship}
                </Button>
              </div>
            </form>
          ) : null}
          {step === 'shipping' && release ? <p className="text-caption text-muted-foreground">{h.stepHint.shipping(t.release.status[release.status])}</p> : null}
          {step === 'failed' ? <p className="text-caption text-destructive">{h.failed(release?.problem)}</p> : null}
          {release && at > 2 ? <p className="text-caption text-muted-foreground">{h.stepHint.live}</p> : null}
          {release?.hotfix ? <p className="text-caption text-muted-foreground">{t.release.frozenOverride(release.hotfix.reason)}</p> : null}
        </Step>
        <Step mark={mark(3)} title={h.steps.back}>
          {at >= 3 ? <p className="text-caption text-muted-foreground">{step === 'done' ? h.stepHint.backDone : h.stepHint.back}</p> : null}
          {(release?.hotfix?.bringBack ?? []).map((each) => (
            <p key={each.repository} className="text-caption">
              {each.pullRequest ? (
                <a href={each.pullRequest.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  {each.repository}: !{each.pullRequest.id} → {each.target}
                </a>
              ) : (
                <span className="text-destructive">{each.problem}</span>
              )}
            </p>
          ))}
          {/* A volta para a dev só vai com o ok da pessoa (0.44.0): o botão fica aqui e em "Para aprovar", no sino. */}
          {release && release.status === 'live' && (!release.hotfix?.bringBack || release.hotfix.bringBack.some((each) => each.problem)) ? (
            <div>
              <Button size="sm" variant="secondary" busy={busy === 'back'} onClick={() => void run('back', () => api.bringBackHotfix(release.id), h.broughtBack)}>
                {h.bringBack}
              </Button>
            </div>
          ) : null}
        </Step>
      </ol>
      {step === 'done' ? <p className="border-t border-border px-4 py-2.5 text-sm text-success">{h.done}</p> : null}
    </Panel>
  );
}
