import { MessageSquare, Search, SquarePen } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { keyOf, lookUp } from '@shared/domain/control/magnifier';
import type { MagnifierFinding } from '@shared/domain/control/magnifier';
import { taskRoute } from '@shared/contracts/routes';
import { dayAndTime } from '@shared/presentation/format/dates';
import { Button, Modal, TextArea, closeDialogThen, cx } from '@/components/kit';
import { KindIcon } from '@/components/kind';
import type { Kind } from '@/components/kind';
import { useApp } from '@/lib/app';
import type { Overlay } from '@/lib/app';
import { openChat } from '@/lib/chat';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * A lupa (0.49.0): o modal "O que eu sei sobre isso", aberto pelo Ctrl Alt M
 * sobre o texto copiado em qualquer programa. Procura só no que o Maestro já
 * tem, sem custo; sem nada achado, leva o texto para a conversa, que pergunta
 * ao Copilot só quando a pessoa manda. Nada é criado sem um clique.
 */

/** A borda da esquerda na cor do tipo (escrita por inteiro, para o Tailwind achar a classe). */
const LEFT_EDGE: Record<MagnifierFinding['kind'], string> = {
  incident: 'border-l-destructive',
  task: 'border-l-kind-card',
  run: 'border-l-kind-pipeline',
  release: 'border-l-kind-release',
  history: 'border-l-kind-agent',
  note: 'border-l-kind-agent',
};

const KIND_OF: Record<MagnifierFinding['kind'], Kind> = {
  incident: 'danger',
  task: 'card',
  run: 'pipeline',
  release: 'release',
  history: 'agent',
  note: 'agent',
};

/** Ir até o achado deixa o app aberto: avisa o Shell para não voltar para onde estava. */
let following = false;
export const followedMagnifier = (): boolean => {
  const was = following;
  following = false;
  return was;
};

export function MagnifierDialog({ text: given }: { text: string }): ReactNode {
  const { snapshot, now, close, open } = useApp();
  const [draft, setDraft] = useState(given);
  const [text, setText] = useState(given);
  const look = useMemo(() => lookUp(snapshot, text, now), [snapshot, text, now]);
  const box = useRef<HTMLDivElement>(null);
  const m = t.foraDaTela.magnifier;

  /** Fecha o modal e vai para lá; o app fica aberto. */
  function go(next: () => void): void {
    following = true;
    closeDialogThen(box.current, next);
  }

  function openFinding(finding: MagnifierFinding): void {
    switch (finding.kind) {
      case 'incident':
        go(() => open({ kind: 'incident', incidentId: finding.incident.id }));
        return;
      case 'task':
        go(() => navigate(taskRoute(finding.task)));
        return;
      case 'run':
        go(() => open({ kind: 'peek', target: { kind: 'run', pipelineId: finding.pipelineId, runId: finding.runId } }));
        return;
      case 'release':
        go(() => open({ kind: 'peek', target: { kind: 'release', releaseId: finding.releaseId } }));
        return;
      case 'history': {
        const task = finding.taskId ? snapshot.tasks.find((each) => each.id === finding.taskId) : undefined;
        const next: Overlay | null = finding.releaseId ? { kind: 'peek', target: { kind: 'release', releaseId: finding.releaseId } } : null;
        go(() => (task ? navigate(taskRoute(task)) : next ? open(next) : navigate({ screen: 'brain' })));
        return;
      }
      case 'note':
        go(() => navigate({ screen: 'brain' }));
        return;
    }
  }

  const toChat = (): void =>
    go(() => openChat({ fresh: true, subject: { kind: 'text', label: m.chatSubject, detail: look.text } }));

  const hasText = look.text.length > 0;
  const nothing = hasText && look.findings.length === 0;

  return (
    <Modal
      title={m.title}
      onClose={close}
      footer={
        hasText ? (
          <div ref={box} className="flex w-full flex-wrap items-center justify-end gap-2">
            {look.request ? (
              <Button icon={<SquarePen aria-hidden className="size-4" />} onClick={() => go(() => open({ kind: 'capture', pasted: look.text }))}>
                {m.makeRequest}
              </Button>
            ) : null}
            <Button variant={nothing ? 'primary' : 'secondary'} icon={<MessageSquare aria-hidden className="size-4" />} onClick={toChat}>
              {nothing ? m.askCopilot : m.chat}
            </Button>
          </div>
        ) : undefined
      }
    >
      <div data-magnifier className="flex flex-col gap-4">
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setText(draft);
          }}
        >
          <label htmlFor="lupa-texto" className="text-sm font-medium">
            {m.copied}
          </label>
          <TextArea
            id="lupa-texto"
            data-autofocus={hasText ? undefined : true}
            value={draft}
            rows={hasText ? 2 : 3}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                setText(draft);
              }
            }}
            placeholder={m.empty}
            className="min-h-16 font-mono text-caption"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-muted-foreground">{m.copiedHint}</p>
            {draft !== text ? (
              <Button size="sm" type="submit" icon={<Search aria-hidden className="size-4" />}>
                {m.look}
              </Button>
            ) : null}
          </div>
        </form>

        {!hasText ? null : nothing ? (
          <div className="flex flex-col gap-1 rounded-lg border border-dashed border-border p-4">
            <p className="font-medium">{m.nothing}</p>
            <p className="text-sm text-muted-foreground">{m.nothingHint}</p>
          </div>
        ) : (
          <section aria-label={m.found(look.findings.length)} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-muted-foreground">{m.found(look.findings.length)}</h3>
            <ul className="flex flex-col gap-2">
              {look.findings.map((finding, index) => (
                <li key={keyOf(finding)}>
                  <FindingRow finding={finding} now={now} first={index === 0} onOpen={() => openFinding(finding)} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {hasText ? (
          <p className="text-caption text-muted-foreground">
            {look.request ? `${m.request} ` : ''}
            {m.localOnly}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

function FindingRow({ finding, now, first, onOpen }: { finding: MagnifierFinding; now: Date; first: boolean; onOpen: () => void }): ReactNode {
  const m = t.foraDaTela.magnifier;
  const kind = KIND_OF[finding.kind];
  const line = ((): string => {
    switch (finding.kind) {
      case 'incident':
        return m.incident(finding.incident.alarm, finding.errors, finding.active, dayAndTime(finding.incident.since, now).toLowerCase());
      case 'task':
        return m.task(finding.task.cardId !== undefined ? `#${finding.task.cardId} ${finding.task.title}` : finding.task.title, t.stage[finding.task.stage]);
      case 'run':
        return `${finding.pipelineName}: ${m.run(finding.status, dayAndTime(finding.at, now).toLowerCase())}`;
      case 'release':
        return `${finding.name}: ${m.release(dayAndTime(finding.at, now).toLowerCase())}`;
      case 'history':
      case 'note':
        return finding.text.length > 180 ? `${finding.text.slice(0, 179)}…` : finding.text;
    }
  })();
  return (
    <button
      type="button"
      data-finding={finding.kind}
      data-autofocus={first ? true : undefined}
      onClick={onOpen}
      title={m.open[finding.kind]}
      className={cx(
        'flex w-full cursor-pointer items-start gap-3 rounded-lg border border-l-[3px] border-border bg-card p-3 text-left hover:border-border-strong hover:bg-accent/40',
        LEFT_EDGE[finding.kind],
      )}
    >
      <KindIcon kind={kind} className="mt-0.5 size-4 shrink-0" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-caption font-medium text-muted-foreground">{m.kind[finding.kind]}</span>
        <span className="text-sm break-words">{line}</span>
      </span>
      <span className="ml-auto hidden shrink-0 self-center text-caption text-muted-foreground sm:inline">{m.open[finding.kind]}</span>
    </button>
  );
}
