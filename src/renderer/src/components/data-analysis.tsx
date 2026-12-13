import { Copy, Database, RefreshCw, Settings2, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { DataAnalysis, Task } from '@shared/domain/model';
import { agentsCanRead } from '@shared/domain/databases/model';
import { questionOf } from '@shared/domain/databases/analysis';
import { activeAi } from '@shared/domain/ai/ai-provider';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Panel, PanelHeader, Pill, TextArea, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Analisar com o banco", na aba Agentes da tarefa: a pergunta (já com o que o
 * card diz), os bancos que o analista pode consultar e, quando ele termina, a
 * resposta com o que a sustenta e as consultas usadas, para conferir no DBeaver.
 */

const a = t.databases.analysis;

const CONFIDENCE_TONE: Record<NonNullable<DataAnalysis['confidence']>, Tone> = { high: 'ok', medium: 'info', low: 'warn' };

function copy(text: string, notify: (text: string) => void): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
  notify(a.copied);
}

function Result({ run }: { run: DataAnalysis }): ReactNode {
  const { now, notify } = useApp();
  if (!run.answer) return null;
  const answerText = [run.answer, ...(run.findings ?? []).map((line) => `- ${line}`)].join('\n');
  return (
    <div className="flex flex-col gap-4" data-testid="data-analysis-result">
      <div className="flex flex-wrap items-center gap-2">
        {run.confidence ? <Pill tone={CONFIDENCE_TONE[run.confidence]}>{a.confidence[run.confidence]}</Pill> : null}
        {run.ran ? <span className="text-caption text-muted-foreground">{a.ran(run.ran)}</span> : null}
        {run.finishedAt ? <span className="text-caption text-muted-foreground">· {timeAgo(run.finishedAt, now)}</span> : null}
        <Button size="sm" variant="ghost" className="ml-auto" icon={<Copy aria-hidden className="size-4" />} onClick={() => copy(answerText, notify)}>
          {a.copyAnswer}
        </Button>
      </div>
      <div>
        <h4 className="text-sm font-semibold">{a.answer}</h4>
        <p className="mt-1">{run.answer}</p>
      </div>
      {/* Veio do arquivo: o que o banco devolveu não fica guardado no computador. */}
      {run.trimmed ? <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">{t.agentList.trimmed}</p> : null}
      {run.findings && run.findings.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{a.findings}</h4>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
            {run.findings.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.queries && run.queries.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{a.queries}</h4>
          <ol className="mt-1 flex flex-col gap-2">
            {run.queries.map((query, index) => (
              <li key={`${index}-${query.sql}`} className="flex flex-col gap-1 rounded-md border border-border p-2.5">
                <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                  <Database aria-hidden className="size-3.5" />
                  <span className="truncate">{query.database}</span>
                  {query.showed ? <span className="text-foreground">· {query.showed}</span> : null}
                </p>
                <div className="flex items-start gap-2">
                  <pre className="min-w-0 flex-1 overflow-x-auto rounded bg-muted px-2.5 py-1.5 font-mono text-caption whitespace-pre-wrap [overflow-wrap:anywhere]">{query.sql}</pre>
                  <Button size="sm" variant="ghost" aria-label={a.copySql} title={a.copySql} icon={<Copy aria-hidden className="size-4" />} onClick={() => copy(query.sql, notify)} />
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {run.caveats && run.caveats.length > 0 ? (
        <div className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">
          <h4 className="font-semibold">{a.caveats}</h4>
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">
            {run.caveats.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.next && run.next.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{a.next}</h4>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
            {run.next.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** `bare`: sem a moldura, para abrir dentro da linha do agente na lista da tarefa. */
export function DataAnalysisPanel({ task, bare = false }: { task: Task; bare?: boolean }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const titleId = useId();
  const questionId = useId();
  const run = task.dataAnalysis;
  const ready = (snapshot.databases ?? []).filter(agentsCanRead);
  const [question, setQuestion] = useState(() => run?.question ?? questionOf(task));
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(run?.databaseIds ?? ready.filter((each) => each.environment !== 'prod').map((each) => each.id)));
  const [starting, setStarting] = useState(false);
  const running = run?.status === 'running';
  const provider = activeAi(snapshot);
  const picked = ready.filter((each) => chosen.has(each.id));

  async function start(): Promise<void> {
    setStarting(true);
    try {
      await api.analyzeWithDatabase(task.id, { question, databaseIds: picked.map((each) => each.id) });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  }

  const body = (
      <div className="flex flex-col gap-4 px-5 pb-5" data-tour={bare ? 'data-analysis' : undefined}>
        <p className="text-sm text-muted-foreground">{a.lead}</p>
        {ready.length === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-border-strong px-4 py-3 text-sm">
            <p>{a.noDatabases}</p>
            <Button size="sm" icon={<Settings2 aria-hidden className="size-4" />} onClick={() => navigate({ screen: 'connections' })}>
              {a.openSettings}
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!running) void start();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor={questionId} className="text-sm font-medium">
                {a.question}
              </label>
              <TextArea id={questionId} grow value={question} disabled={running} onChange={(event) => setQuestion(event.target.value)} />
              <p className="text-caption text-muted-foreground">{a.questionHint}</p>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">{a.databases}</legend>
              <ul className="flex flex-wrap gap-2">
                {ready.map((database) => {
                  const inputId = `${questionId}-${database.id}`;
                  const prod = database.environment === 'prod';
                  return (
                    <li key={database.id}>
                      <label
                        htmlFor={inputId}
                        className={cx(
                          'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm',
                          chosen.has(database.id) ? 'border-primary bg-accent' : 'border-border',
                          prod && 'border-destructive/50',
                        )}
                      >
                        <Checkbox
                          id={inputId}
                          checked={chosen.has(database.id)}
                          disabled={running}
                          onCheckedChange={(value) =>
                            setChosen((current) => {
                              const next = new Set(current);
                              if (value === true) next.add(database.id);
                              else next.delete(database.id);
                              return next;
                            })
                          }
                        />
                        <span className="truncate">{database.name}</span>
                        {prod ? (
                          <span className="inline-flex items-center gap-1 text-caption text-destructive">
                            <TriangleAlert aria-hidden className="size-3.5" />
                            {a.production}
                          </span>
                        ) : null}
                      </label>
                    </li>
                  );
                })}
              </ul>
              {provider ? <p className="text-caption text-muted-foreground">{a.dataGoesToAi(t.connections.name[provider])}</p> : null}
            </fieldset>
            {running ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground" aria-live="polite">
                <span className="inline-flex items-center gap-2">
                  <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
                  {run?.progress ?? a.running}
                </span>
                <Button size="sm" variant="ghost" onClick={() => void api.stopDataAnalysis(task.id)}>
                  {a.stop}
                </Button>
              </p>
            ) : (
              <div>
                <Button type="submit" variant="primary" busy={starting} disabled={picked.length === 0 || !question.trim()} icon={<Database aria-hidden className="size-4" />}>
                  {run?.status === 'done' ? a.again : a.start}
                </Button>
              </div>
            )}
          </form>
        )}
        {run && run.status !== 'running' && run.status !== 'done' ? (
          <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm" role="status">
            {run.status === 'interrupted'
              ? t.agentWork.interrupted
              : run.status === 'cancelled'
              ? a.cancelled
              : run.problem === 'no-database'
                ? a.noDatabase
                : run.problem
                  ? t.agentWork.problem[run.problem]
                  : a.failed}
          </p>
        ) : null}
        {run?.status === 'done' ? <Result run={run} /> : null}
      </div>
  );
  if (bare) return body;
  return (
    <Panel aria-labelledby={titleId} data-tour="data-analysis">
      <PanelHeader id={titleId} title={a.title} action={<HelpTip topic="dataAnalysis" />} />
      {body}
    </Panel>
  );
}
