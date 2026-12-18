import {
  ArrowUpRight,
  BellRing,
  Check,
  CircleCheckBig,
  Code2,
  FlaskConical,
  GitPullRequest,
  Hourglass,
  Link2,
  LoaderCircle,
  MessageSquareReply,
  Navigation,
  Play,
  Rocket,
  SquareKanban,
  UserRoundCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import type { PilotMove, PilotView } from '@shared/domain/tasks/pilot';
import { pilotOf } from '@shared/domain/tasks/pilot';
import { Button, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { useCardFirst } from '@/lib/card-first';
import { t } from '@/textos';

/**
 * O piloto do card (18/12): a faixa que diz a próxima etapa do card e o que já
 * está pronto para ela, com um botão. Ícones no lugar de texto, uma linha só;
 * o detalhe (a resposta que chegou, o conserto da homologação) abre embaixo
 * só quando há algo para ler. Nada sai do Maestro sem o "Aprovar".
 */

const p = t.pilot;

const MOVE_ICON: Record<PilotMove, LucideIcon> = {
  'create-card': SquareKanban,
  wait: Hourglass,
  answered: MessageSquareReply,
  start: Play,
  'open-pr': GitPullRequest,
  'to-staging': ArrowUpRight,
  'fix-test': Wrench,
  'post-test': FlaskConical,
  schedule: Rocket,
  tell: BellRing,
  confirmed: CircleCheckBig,
  redo: Wrench,
};

/** Os tons: esperando é calmo; voltou é aviso; pronto é a cor do app. */
const tone = (move: PilotMove): string =>
  move === 'fix-test' || move === 'redo' ? 'border-warning/50 bg-warning-soft/40' : move === 'wait' ? 'border-border bg-muted/40' : 'border-primary/30 bg-accent/40';

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A faixa do piloto na tarefa e no detalhe da tela Tarefas. */
export function PilotStrip({ task, className }: { task: Task; className?: string }): ReactNode {
  const { snapshot, now } = useApp();
  if (snapshot.settings.pilot === false) return null;
  const view = pilotOf(task, snapshot, now);
  if (!view) return null;
  return <PilotBody task={task} view={view} className={className} />;
}

function PilotBody({ task, view, className }: { task: Task; view: PilotView; className?: string }): ReactNode {
  const { api, notify, open } = useApp();
  const cardFirst = useCardFirst();
  const [busy, setBusy] = useState<string | null>(null);
  const Icon = MOVE_ICON[view.move];

  const run = (key: string, work: () => Promise<unknown>, done?: string): void => {
    setBusy(key);
    void work()
      .then(() => (done ? notify(done) : undefined))
      .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(null));
  };

  const go = (): void => {
    switch (view.move) {
      case 'create-card':
        cardFirst.forTask(task);
        return;
      case 'wait':
        open({ kind: 'trail', taskId: task.id });
        return;
      case 'answered':
        run('go', () => api.pilotUseAnswer(task.id, true), p.answerUsed);
        return;
      case 'start':
        open({ kind: 'agent-flow', taskId: task.id, fromButton: true });
        return;
      case 'open-pr':
        run('go', () => api.promote({ taskId: task.id, environment: 'dev' }));
        return;
      case 'to-staging':
        run('go', () => api.promote({ taskId: task.id, environment: 'hml' }));
        return;
      case 'fix-test':
        run('go', async () => {
          const result = await api.proposeHomologFix(task.id);
          notify(result.waiting ? p.fixAlready : result.count > 0 ? p.fixProposed : p.fixWriting);
        });
        return;
      case 'post-test':
        run('go', () => api.postToHomologGroup(task.id));
        return;
      case 'schedule':
        open({ kind: 'schedule-release', taskIds: [task.id] });
        return;
      case 'tell':
        run('go', async () => {
          const result = await api.proposeCloseCard(task.id, ['tell']);
          notify(result.noChatWith ? t.trail.closeDialog.noChat(result.noChatWith) : t.trail.closeDialog.sent(result.count));
        });
        return;
      case 'confirmed':
        open({ kind: 'close-card', taskId: task.id });
        if (task.pilot?.reply) void api.pilotHandled(task.id);
        return;
      case 'redo':
        run('go', () => api.pilotRedo(task.id), p.redoDone);
        return;
    }
  };

  const briefing = (): void =>
    run('vscode', async () => {
      const result = await api.pilotBriefing(task.id);
      const copied = await copyText(result.text);
      notify(copied ? p.vscodeDone(result.editor) : p.vscodeNoCopy);
    });

  const answer = task.pilot?.answer;
  const reply = task.pilot?.reply;
  const fix = task.pilot?.homologFix;
  const showCode = task.repositories.some((entry) => entry.branch) && task.stage !== 'done';

  return (
    <section data-testid="pilot-strip" data-move={view.move} aria-label={p.name} className={cx('rounded-lg border px-3 py-2', tone(view.move), className)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-card text-primary" title={p.hint}>
          <Navigation aria-hidden className="size-3.5" />
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium">
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          {view.move === 'wait' && view.who ? p.waitingFor(view.who) : view.move === 'answered' && view.who ? p.answerFrom(view.who) : p.move[view.move]}
        </span>
        {view.ready.length > 0 ? (
          <ul aria-label={p.readyHint} className="flex min-w-0 flex-1 flex-wrap gap-1">
            {view.ready.slice(0, 4).map((line) => (
              <li key={line} className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-card px-2 py-0.5 text-caption text-muted-foreground">
                <Check aria-hidden className="size-3 shrink-0 text-success" />
                <span className="truncate">{line}</span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="flex-1" />
        )}
        <span className="flex flex-wrap items-center gap-1.5">
          {showCode ? (
            <Button size="sm" variant="ghost" data-testid="pilot-vscode" title={p.vscode} aria-label={p.vscode} icon={busy === 'vscode' ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Code2 aria-hidden className="size-4" />} disabled={busy !== null} onClick={briefing}>
              {p.vscodeShort}
            </Button>
          ) : null}
          {view.reviewer ? (
            <Button
              size="sm"
              variant="ghost"
              data-testid="pilot-reviewer"
              title={p.reviewerHint(view.reviewer.file)}
              icon={<UserRoundCheck aria-hidden className="size-4" />}
              disabled={busy !== null}
              onClick={() => run('reviewer', () => api.wantReviewer(task.id, view.reviewer!.name, true), p.reviewerAdded(view.reviewer!.name))}
            >
              {view.reviewer.name}
            </Button>
          ) : null}
          {view.move !== 'wait' ? (
            <Button size="sm" variant="primary" data-testid="pilot-go" disabled={busy !== null} icon={busy === 'go' ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : undefined} onClick={go}>
              {p.go[view.move]}
            </Button>
          ) : null}
        </span>
      </div>

      {view.move === 'answered' && answer ? (
        <div className="mt-2 flex flex-wrap items-start gap-2 border-t border-border/60 pt-2 text-sm">
          <MessageSquareReply aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <p data-testid="pilot-answer" className="min-w-0 flex-1 basis-60 whitespace-pre-line">
            {answer.text}
          </p>
          <Button size="sm" variant="ghost" icon={<X aria-hidden className="size-4" />} disabled={busy !== null} onClick={() => run('drop', () => api.pilotUseAnswer(task.id, false))}>
            {p.answerDrop}
          </Button>
        </div>
      ) : null}

      {(view.move === 'confirmed' || view.move === 'redo') && reply && !reply.handledAt ? (
        <div className="mt-2 flex flex-wrap items-start gap-2 border-t border-border/60 pt-2 text-sm">
          <MessageSquareReply aria-hidden className={cx('mt-0.5 size-4 shrink-0', reply.verdict === 'ok' ? 'text-success' : 'text-warning')} />
          <p data-testid="pilot-reply" className="min-w-0 flex-1 basis-60 whitespace-pre-line">
            <span className="font-medium">{p.replyFrom(reply.from)}:</span> {reply.text}
          </p>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run('handled', () => api.pilotHandled(task.id))}>
            {p.handled}
          </Button>
        </div>
      ) : null}

      {view.move === 'fix-test' ? (
        <div data-testid="pilot-fix" className="mt-2 border-t border-border/60 pt-2 text-sm">
          {!fix || fix.status === 'writing' ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
              {p.fixWriting}
            </p>
          ) : (
            <>
              <p className="whitespace-pre-line">{fix.why}</p>
              <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-muted-foreground">
                {fix.plan.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" icon={<Play aria-hidden className="size-4" />} onClick={() => open({ kind: 'agent-flow', taskId: task.id, fromButton: true })}>
                  {p.fixStart}
                </Button>
                {fix.proposedAt ? <span className="self-center text-caption text-muted-foreground">{p.fixAlready}</span> : null}
              </div>
            </>
          )}
        </div>
      ) : null}

      {view.dependsOn ? (
        <div data-testid="pilot-depends" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-border/60 pt-2 text-sm">
          <Link2 aria-hidden className="size-4 shrink-0 text-warning" />
          <span className="min-w-0 flex-1 basis-52">
            <span className="font-medium">{p.dependsTitle(view.dependsOn.name)}</span> <span className="text-muted-foreground">{p.dependsWhy(view.dependsOn.why)}</span>
          </span>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run('dep', () => api.pilotDependency(task.id, view.dependsOn!.systemId, 'wait'))}>
            {p.dependsWait}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run('dep', () => api.pilotDependency(task.id, view.dependsOn!.systemId, 'card'), p.dependsCardDone(view.dependsOn!.name))}>
            {p.dependsCard}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} aria-label={p.dependsNot} title={p.dependsNot} icon={<X aria-hidden className="size-4" />} onClick={() => run('dep', () => api.pilotDependency(task.id, view.dependsOn!.systemId, 'not'))} />
        </div>
      ) : null}
    </section>
  );
}

/** Um ícone pequeno da próxima etapa, para as linhas de Minhas tarefas. */
export function PilotDot({ task }: { task: Task }): ReactNode {
  const { snapshot, now } = useApp();
  if (snapshot.settings.pilot === false) return null;
  const view = pilotOf(task, snapshot, now);
  if (!view || view.move === 'wait') return null;
  const Icon = MOVE_ICON[view.move];
  const warn = view.move === 'fix-test' || view.move === 'redo' || view.move === 'answered';
  return (
    <span data-testid="pilot-dot" title={`${p.name}: ${p.move[view.move]}`} aria-label={`${p.name}: ${p.move[view.move]}`} className={cx('inline-flex size-5 shrink-0 items-center justify-center rounded-full', warn ? 'bg-warning-soft text-warning' : 'bg-accent text-primary')}>
      <Icon aria-hidden className="size-3" />
    </span>
  );
}
