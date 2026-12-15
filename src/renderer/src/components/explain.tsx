import { LoaderCircle, MessageCircle, MessageCircleQuestion, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ExplainLevel, ExplainTarget, Explanation } from '@shared/domain/model';
import { explainKey } from '@shared/domain/review/explain';
import { Button, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { openChat } from '@/lib/chat';
import { t } from '@/textos';

/**
 * "Explica pra mim": um botão pequeno ao lado de um commit, pull request ou
 * falha, e logo abaixo o que a IA disse, em linguagem simples. Só aparece com
 * a IA conectada. A explicação fica guardada enquanto o app está aberto: abrir
 * de novo não pergunta de novo.
 */

const LEVEL_TONE: Record<ExplainLevel, Tone> = { low: 'ok', medium: 'warn', high: 'danger' };

function nameOf(target: ExplainTarget, snapshotName: (runId: string) => string): string {
  const e = t.explain;
  if (target.kind === 'commit') return e.commitNamed(target.subject ?? target.sha.slice(0, 8));
  if (target.kind === 'pull-request') return e.pullRequestNamed(target.title);
  return e.failureNamed(snapshotName(target.runId));
}

/** O botão e, quando aberta, a explicação. Em uma lista, ponha num contêiner `flex-wrap`: a explicação ocupa a linha inteira. */
export function Explain({ target, className }: { target: ExplainTarget; className?: string }): ReactNode {
  const { api, snapshot, features } = useApp();
  const key = explainKey(target);
  const explanation = snapshot.explanations?.find((each) => each.key === key);
  const [open, setOpen] = useState(false);
  if (!features.ai) return null;
  const running = explanation?.status === 'running';
  const pipelineName = (runId: string): string => {
    const run = snapshot.runs.find((candidate) => candidate.id === runId);
    return snapshot.pipelines.find((candidate) => candidate.id === run?.pipelineId)?.name ?? t.explain.aPipeline;
  };

  function ask(): void {
    setOpen(true);
    // Já explicado (ou explicando): só mostra.
    if (explanation && explanation.status !== 'failed') return;
    void api.explain(target);
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className={cx('h-7 px-2 text-caption', className)}
        icon={<MessageCircleQuestion aria-hidden className="size-3.5" />}
        aria-label={nameOf(target, pipelineName)}
        aria-expanded={open}
        busy={running && open}
        onClick={() => (open && explanation?.status === 'done' ? setOpen(false) : ask())}
      >
        {t.explain.button}
      </Button>
      {open && explanation ? (
        <ExplanationCard explanation={explanation} name={nameOf(target, pipelineName)} onAgain={() => void api.explain(target)} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function ExplanationCard({ explanation, name, onAgain, onClose }: { explanation: Explanation; name: string; onAgain: () => void; onClose: () => void }): ReactNode {
  const e = t.explain;
  const failure = explanation.target.kind === 'failure';
  return (
    <section aria-label={e.title} aria-live="polite" className="relative flex basis-full flex-col gap-2 rounded-md border border-border bg-muted/40 px-3.5 py-3 text-sm">
      <button
        type="button"
        aria-label={e.close}
        title={e.close}
        onClick={onClose}
        className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X aria-hidden className="size-3.5" />
      </button>
      {explanation.status === 'running' ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />
          {failure ? e.readingFailure : e.reading}
        </p>
      ) : explanation.status === 'failed' ? (
        <div className="flex flex-wrap items-center gap-3 pr-6">
          <p className="text-muted-foreground">{explanation.problem ?? e.problem.unexpected}</p>
          <Button size="sm" variant="secondary" icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={onAgain}>
            {e.again}
          </Button>
        </div>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2 pr-6 text-caption text-muted-foreground">
            <span className="font-semibold text-foreground">{e.title}</span>
            {explanation.level ? <Pill tone={LEVEL_TONE[explanation.level]}>{e.level[explanation.level]}</Pill> : null}
          </p>
          <p className="font-medium">{explanation.summary}</p>
          {explanation.changes && explanation.changes.length > 0 ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-caption font-semibold text-muted-foreground">{failure ? e.happened : e.changed}</span>
              <ul className="ml-4 list-disc">
                {explanation.changes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {explanation.impact ? (
            <p>
              <span className="text-caption font-semibold text-muted-foreground">{e.impact}: </span>
              {explanation.impact}
            </p>
          ) : null}
          {explanation.watch && explanation.watch.length > 0 ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-caption font-semibold text-muted-foreground">{e.watch}</span>
              <ul className="ml-4 list-disc">
                {explanation.watch.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-1">
            {/* Ficou dúvida: a conversa com o Maestro continua daqui, com a explicação junto. */}
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-caption"
              icon={<MessageCircle aria-hidden className="size-3.5" />}
              data-explain-more
              onClick={() =>
                openChat({
                  subject: { kind: 'explain', id: explanation.key, label: name, detail: [explanation.summary, ...(explanation.changes ?? []), explanation.impact ?? '', ...(explanation.watch ?? [])].filter(Boolean).join(' ') },
                  ask: t.chat.askAbout.explainQuestion,
                })
              }
            >
              {t.chat.askAbout.more}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-caption" icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={onAgain}>
              {e.again}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
