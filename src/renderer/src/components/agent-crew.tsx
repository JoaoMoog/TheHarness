import { ArrowRight, Check, Hand, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { crewOf } from '@shared/domain/ai/mascots';
import type { Crew, CrewMember } from '@shared/domain/ai/mascots';
import { taskRoute } from '@shared/contracts/routes';
import { cx } from '@/components/kit';
import { FlowControls, stepName } from '@/components/agent-flow';
import { Mascot } from '@/components/mascot';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * A equipe embaixo do card (18/12, pedido do João): depois de "Fazer agora",
 * os agentes aparecem ali mesmo, trabalhando, sem precisar abrir a aba
 * Agentes. O da vez fica grande, se mexendo, e diz num balão o que está
 * fazendo agora; os outros ficam numa fileira, na ordem do fluxo: os que já
 * terminaram sorrindo, os que esperam a vez cochilando.
 *
 * Aparece na tarefa atual da Sala, no detalhe da tela Tarefas e no Resumo da
 * tarefa. Sem ninguém trabalhando, não aparece.
 */

const m = t.mascots;

/** O nome do personagem, e o papel dele no fluxo. */
const roleOf = (member: CrewMember, crew: Crew): string => stepName(member.agent, crew.workKind);

const MARK = { done: Check, failed: X, waiting: Hand } as const;

/** Um da fileira: pequeno, com um selo de como terminou. */
function Teammate({ member, crew, speaking }: { member: CrewMember; crew: Crew; speaking: boolean }): ReactNode {
  const Mark = member.mood in MARK ? MARK[member.mood as keyof typeof MARK] : null;
  const name = m.names[member.agent];
  return (
    <li
      className={cx('relative flex shrink-0 flex-col items-center rounded-md px-0.5 pt-0.5', speaking && 'bg-kind-agent/10 ring-1 ring-kind-agent/40')}
      data-crew-member={member.agent}
      data-mood={member.mood}
      title={`${m.withRole(name, roleOf(member, crew))}: ${m.mood[member.mood]}`}
    >
      <Mascot id={member.agent} mood={member.mood} size="sm" />
      {Mark ? (
        <span
          aria-hidden
          className={cx(
            'absolute right-0 bottom-0 grid size-3.5 place-items-center rounded-full border border-card',
            member.mood === 'done' ? 'bg-success text-background' : member.mood === 'failed' ? 'bg-destructive text-background' : 'bg-warning text-background',
          )}
        >
          <Mark className="size-2.5" strokeWidth={3} />
        </span>
      ) : null}
      <span className="sr-only">
        {m.withRole(name, roleOf(member, crew))}: {m.mood[member.mood]}
      </span>
    </li>
  );
}

export function AgentCrew({ task, className, link = true }: { task: Task; className?: string; link?: boolean }): ReactNode {
  const { now } = useApp();
  const crew = crewOf(task, now);
  const speaker = crew?.members[crew.speaker];
  const allDone = crew?.status === 'done';
  const saying = !crew || !speaker ? '' : allDone ? m.crew.allDone : (crew.saying ?? m.says[speaker.mood]);
  if (!crew || !speaker) return null;
  const name = m.names[speaker.agent];
  return (
    <section
      aria-label={m.crew.label(task.title)}
      data-agent-crew
      data-crew-status={crew.status ?? 'alone'}
      className={cx('flex flex-col gap-2.5 rounded-lg border border-kind-agent/30 bg-kind-agent/[0.05] px-3 py-2.5', className)}
    >
      {/* O da vez, grande, e o balão com o que ele está fazendo. */}
      <div className="flex min-w-0 items-start gap-3">
        <Mascot id={speaker.agent} mood={allDone ? 'done' : speaker.mood} size="lg" className="mt-0.5" />
        {/* O balão chega de leve quando muda quem fala (não a cada linha que o agente lê). */}
        <div key={`${speaker.agent}-${speaker.mood}-${allDone}`} className="mascot-bubble min-w-0 flex-1 rounded-lg border border-border bg-card px-3 py-2 shadow-xs" aria-live="polite">
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
            <span className="font-semibold">{name}</span>
            <span className="text-caption text-muted-foreground">{roleOf(speaker, crew)}</span>
          </p>
          <p className={cx('text-sm [overflow-wrap:anywhere]', speaker.mood === 'failed' ? 'text-destructive' : speaker.mood === 'waiting' ? 'text-warning' : 'text-foreground')} data-crew-says>
            {saying}
          </p>
        </div>
      </div>
      {/* A equipe toda, na ordem do fluxo, e o que dá para fazer daqui. */}
      {crew.kind === 'flow' || crew.members.length > 1 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ol className="flex min-w-0 items-end gap-1 overflow-x-auto" aria-label={m.crew.team}>
            {crew.members.map((member, index) => (
              <Teammate key={`${member.agent}-${index}`} member={member} crew={crew} speaking={index === crew.speaker && !allDone} />
            ))}
          </ol>
          {crew.step ? <span className="text-caption text-muted-foreground tabular-nums">{m.crew.step(crew.step.at, crew.step.of)}</span> : null}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {task.flowRun && crew.kind === 'flow' ? <FlowControls run={task.flowRun} taskId={task.id} /> : null}
            {link ? (
              <a href={hrefFor(taskRoute(task))} aria-label={m.crew.seeNamed(task.title)} className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline">
                {m.crew.see}
                <ArrowRight aria-hidden className="size-3" />
              </a>
            ) : null}
          </span>
        </div>
      ) : null}
    </section>
  );
}
