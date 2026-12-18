import { Bot, Hourglass, Play } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { beforeStart, solveQuestionText } from '@shared/domain/ai/agent-solve';
import type { BeforeStart } from '@shared/domain/ai/agent-solve';
import { startBaseOf } from '@shared/domain/tasks/naming';
import { flowActive } from '@shared/domain/ai/flows';
import { taskRoute } from '@shared/contracts/routes';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Resolver com o agente" fora do modal: o botão que abre as perguntas (na
 * tarefa, na tela Tarefas e na Sala), a linha da tarefa que espera uma
 * resposta e o bloco "Antes de começar" da Sala de uma coisa por vez.
 */

const r = t.resolver;

/** Dá para pedir ao agente agora: a IA está ligada, a tarefa está aberta e nenhum fluxo anda nela. */
export function canSolve(task: Task, ai: boolean): boolean {
  return ai && task.stage !== 'done' && !flowActive(task.flowRun);
}

/** O botão: abre o modal com as perguntas antes de começar. */
export function SolveButton({ task, size = 'sm', variant, className }: { task: Task; size?: 'sm' | 'md'; variant?: 'primary' | 'ghost'; className?: string }): ReactNode {
  const { open, features } = useApp();
  if (!canSolve(task, features.ai)) return null;
  return (
    <Button
      size={size}
      variant={variant}
      className={className}
      title={r.hint}
      aria-label={r.openFor(task.title)}
      icon={<Bot aria-hidden className="size-4" />}
      onClick={() => open({ kind: 'agent-flow', taskId: task.id, fromButton: true })}
    >
      {r.open}
    </Button>
  );
}

/** Na tarefa: "Antes de o agente começar: esperando Ana", com "Pode começar". */
export function SolveWaitingLine({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState('');
  if (task.solve?.status !== 'waiting') return null;
  const pending = task.solve.pending;
  return (
    <div data-solve-waiting className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-warning/40 bg-warning-soft/50 px-4 py-2 text-sm">
      <Hourglass aria-hidden className="size-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1 basis-56">
        {r.task.waiting(pending?.who)}
        {pending?.what ? <span className="block text-caption whitespace-pre-line text-muted-foreground">{pending.what}</span> : null}
      </span>
      <TextInput
        aria-label={r.room.answerFor(task.title)}
        placeholder={r.room.answerPlaceholder}
        className="h-8 min-w-0 flex-1 basis-56 text-sm"
        value={answer}
        onChange={(event) => setAnswer(event.target.value)}
      />
      <Button
        size="sm"
        variant="primary"
        busy={busy}
        icon={<Play aria-hidden className="size-4" />}
        onClick={() => {
          setBusy(true);
          void api
            .startSolve(task.id, answer.trim() || undefined)
            .then(() => notify(r.room.startedToast))
            .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))
            .finally(() => setBusy(false));
        }}
      >
        {r.room.start}
      </Button>
    </div>
  );
}

/** A branch de onde o agente parte, dita do jeito curto: "main" ou "main, master". */
function branchesOf(item: BeforeStart, repositories: ReturnType<typeof useApp>['snapshot']['repositories'], systems: ReturnType<typeof useApp>['snapshot']['systems']): string {
  const system = systems.find((each) => each.id === item.task.systemId);
  const names = new Set(repositories.filter((repository) => system?.repositoryIds.includes(repository.id)).map((repository) => startBaseOf(repository, item.solve.from)).filter(Boolean));
  if (names.size === 0) return 'branch' in item.solve.from ? item.solve.from.branch : t.environment[item.solve.from.environment];
  return [...names].join(', ');
}

const SHOWN = 3;

/**
 * "Antes de começar", na Sala de uma coisa por vez: as tarefas que esperam
 * uma resposta para o agente começar. Cada uma diz quem e o quê, de qual
 * branch ele parte, e tem "Pode começar", "Copiar pergunta" e "Tirar pendência".
 */
export function BeforeStartLine(): ReactNode {
  const { api, snapshot, systemId, now, notify } = useApp();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const items = beforeStart(snapshot, systemId);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, SHOWN);

  function act(key: string, work: () => Promise<void>, done: string): void {
    setBusy(key);
    void work()
      .then(() => notify(done))
      .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(null));
  }

  return (
    <section data-before-start aria-labelledby="before-start-title" className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-card px-4 py-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="before-start-title" className="flex items-center gap-2 text-sm font-semibold">
          <Hourglass aria-hidden className="size-4 text-warning" />
          {r.room.title}
        </h2>
        <span className="text-caption text-muted-foreground">{r.room.intro(items.length)}</span>
      </header>
      <ul className="flex flex-col divide-y divide-border">
        {shown.map((item) => {
          const { task, solve } = item;
          const pending = solve.pending;
          const request = solve.card ? (snapshot.chatRequests ?? []).find((each) => each.id === solve.card!.requestId && each.status === 'waiting') : undefined;
          return (
            <li key={task.id} data-before-start-task={task.id} className="flex flex-col gap-1.5 py-2 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <button type="button" className="min-w-0 text-left font-medium hover:underline" onClick={() => navigate(taskRoute(task))}>
                  {task.cardId ? `#${task.cardId} ` : ''}
                  {task.title}
                </button>
                <span className="text-caption text-muted-foreground">
                  {pending?.who ? r.room.waitingFor(pending.who) : r.room.noWho} · {timeAgo(solve.at, now)}
                </span>
              </div>
              {pending?.what ? <p className="line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{pending.what}</p> : null}
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                <span>
                  {r.room.from}
                  <Code>{branchesOf(item, snapshot.repositories, snapshot.systems)}</Code>
                </span>
                {request && solve.card ? <span>{r.room.cardAsked(solve.card.to)}</span> : null}
              </p>
              <TextInput
                aria-label={r.room.answerFor(task.title)}
                placeholder={r.room.answerPlaceholder}
                className="h-8 text-sm"
                value={answers[task.id] ?? ''}
                onChange={(event) => setAnswers((current) => ({ ...current, [task.id]: event.target.value }))}
              />
              <span className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="primary"
                  busy={busy === `start-${task.id}`}
                  disabled={busy !== null || !snapshot.features.ai}
                  aria-label={r.room.startFor(task.title)}
                  icon={<Play aria-hidden className="size-4" />}
                  onClick={() => act(`start-${task.id}`, () => api.startSolve(task.id, answers[task.id]?.trim() || undefined), r.room.startedToast)}
                >
                  {r.room.start}
                </Button>
                {pending ? (
                  <Button
                    size="sm"
                    disabled={busy !== null}
                    onClick={() =>
                      act(
                        `copy-${task.id}`,
                        async () => {
                          await navigator.clipboard?.writeText(solveQuestionText(task, pending)).catch(() => undefined);
                          if (task.waitingOn) await api.nudgeCopied(task.id);
                        },
                        r.room.copied,
                      )
                    }
                  >
                    {r.room.copy}
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => act(`drop-${task.id}`, () => api.dropSolve(task.id), r.room.dropped)}>
                  {r.room.drop}
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      {items.length > SHOWN ? (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll((value) => !value)}>
          {all ? r.room.less : r.room.more(items.length - SHOWN)}
        </Button>
      ) : null}
    </section>
  );
}
