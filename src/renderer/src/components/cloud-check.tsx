import { CloudCog, Copy, RefreshCw, Settings2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { CfnChange, CloudCheck, Task } from '@shared/domain/model';
import { changesAddress, evidenceSummary, isRisky, maskAccount } from '@shared/domain/cloudformation/model';
import type { CfnSeverity, CloudVerdict } from '@shared/domain/cloudformation/model';
import { variableValue } from '@shared/domain/connections/variables';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Disclosure, Field, Panel, PanelHeader, Pill, TextArea, TextInput, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Conferir CloudFormation", na aba Agentes da tarefa: um botão, e o que o
 * especialista concluiu ao lado do que a AWS de fato respondeu (a conta da
 * conexão, os modelos conferidos e o rascunho da subida, apagado em seguida).
 * A pilha, a região e a dúvida ficam recolhidas: o especialista acha sozinho
 * no repositório quando a pessoa não diz.
 */

const c = t.cloudCheck;

const VERDICT_TONE: Record<CloudVerdict, Tone> = { 'will-work': 'ok', 'will-fail': 'danger', attention: 'warn', unclear: 'info' };
const SEVERITY_TONE: Record<CfnSeverity, Tone> = { error: 'danger', warning: 'warn', info: 'info' };
/** Quantas mudanças do rascunho aparecem antes do "Ver todos". */
const CHANGES_SHOWN = 8;

const STACK = /^[A-Za-z][-A-Za-z0-9]{0,127}$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

function resultText(run: CloudCheck): string {
  const answer = run.answer;
  if (!answer) return '';
  return [
    `${c.verdict[answer.verdict]}: ${answer.summary}`,
    ...answer.problems.map((problem) => `- [${c.severity[problem.severity]}] ${problem.where}: ${problem.what} ${c.fix}: ${problem.fix}`),
    ...(answer.impact.length > 0 ? ['', `${c.impact}:`, ...answer.impact.map((line) => `- ${line}`)] : []),
    ...(answer.next.length > 0 ? ['', `${c.next}:`, ...answer.next.map((line) => `- ${line}`)] : []),
  ].join('\n');
}

function ChangeRow({ change }: { change: CfnChange }): ReactNode {
  const address = changesAddress(change);
  const risky = isRisky(change);
  return (
    <li className={cx('flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-1.5 text-sm', risky ? 'border-warning/60 bg-warning-soft' : 'border-border')}>
      <span className="w-16 shrink-0 font-medium">{c.dryRun.action[change.action] ?? change.action}</span>
      <span className="min-w-0 truncate font-mono text-caption" title={change.logicalId}>
        {change.logicalId}
      </span>
      <span className="min-w-0 truncate text-caption text-muted-foreground" title={change.type}>
        {change.type}
      </span>
      {change.replacement === 'True' ? <Pill tone="warn">{c.dryRun.replaced}</Pill> : change.replacement === 'Conditional' ? <Pill tone="warn">{c.dryRun.maybeReplaced}</Pill> : null}
      {address ? <Pill tone="danger" icon={<TriangleAlert aria-hidden className="size-3.5" />}>{c.dryRun.addressChanges}</Pill> : null}
    </li>
  );
}

function Evidence({ run }: { run: CloudCheck }): ReactNode {
  const [all, setAll] = useState(false);
  const seen = evidenceSummary(run.evidence);
  if (!seen.identity && seen.files === 0 && seen.dryRuns.length === 0) return null;
  return (
    <section className="flex flex-col gap-3 rounded-md border border-border p-3.5" aria-label={c.evidence}>
      <div>
        <h4 className="text-sm font-semibold">{c.evidence}</h4>
        <p className="text-caption text-muted-foreground">{c.evidenceLead}</p>
      </div>
      <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
        {seen.identity ? (
          <>
            <dt className="text-muted-foreground">{c.connection}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">
              {seen.identity.ok ? c.connectionOk(maskAccount(seen.identity.account ?? ''), seen.identity.who ?? '', seen.identity.region) : c.connectionFailed(seen.identity.problem ?? '')}
            </dd>
          </>
        ) : null}
        {seen.files > 0 ? (
          <>
            <dt className="text-muted-foreground">{c.models}</dt>
            <dd>{c.files(seen.files, seen.errors, seen.warnings)}</dd>
          </>
        ) : null}
      </dl>
      {seen.dryRuns.map((dry, index) => {
        const shown = all ? dry.changes : dry.changes.slice(0, CHANGES_SHOWN);
        return (
          <div key={`${dry.stack}-${dry.at}-${index}`} className="flex flex-col gap-2">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{c.dryRun.title(dry.stack, dry.region)}</span>
              <Pill tone={dry.status === 'ok' || dry.status === 'no-changes' ? 'ok' : dry.status === 'failed' ? 'danger' : 'neutral'}>{c.dryRun.status[dry.status]}</Pill>
              {dry.mode ? <span className="text-caption text-muted-foreground">{c.dryRun.mode[dry.mode]}</span> : null}
              {dry.status !== 'skipped' ? (
                dry.cleaned ? (
                  <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                    <ShieldCheck aria-hidden className="size-3.5" />
                    {c.dryRun.cleaned}
                  </span>
                ) : (
                  <span className="text-caption text-destructive">{c.dryRun.notCleaned}</span>
                )
              ) : null}
            </p>
            {dry.reason ? <p className="text-sm [overflow-wrap:anywhere]">{dry.reason}</p> : null}
            {dry.status === 'ok' || dry.status === 'failed' ? (
              dry.changes.length > 0 ? (
                <>
                  <p className="text-caption text-muted-foreground">{c.dryRun.changes(dry.changes.length)}</p>
                  <ul className="flex flex-col gap-1.5">
                    {shown.map((change) => (
                      <ChangeRow key={change.logicalId} change={change} />
                    ))}
                  </ul>
                  {dry.changes.length > CHANGES_SHOWN ? (
                    <div>
                      <Button size="sm" variant="ghost" onClick={() => setAll((value) => !value)}>
                        {all ? c.dryRun.showLess : c.dryRun.showAll(dry.changes.length)}
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-caption text-muted-foreground">{c.dryRun.noChanges}</p>
              )
            ) : null}
            {dry.validations.length > 0 ? (
              <div>
                <h5 className="text-caption font-semibold">{c.dryRun.validations}</h5>
                <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
                  {dry.validations.map((each, at) => (
                    <li key={`${each.logicalId ?? ''}-${at}`} className="[overflow-wrap:anywhere]">
                      {each.logicalId ? <span className="font-mono text-caption">{each.logicalId}: </span> : null}
                      {each.reason}
                      {each.mode === 'WARN' ? <span className="text-muted-foreground"> ({c.severity.warning})</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function Result({ run }: { run: CloudCheck }): ReactNode {
  const { now, notify } = useApp();
  const answer = run.answer;
  if (!answer) return null;
  return (
    <div className="flex flex-col gap-4" data-testid="cloud-check-result">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={VERDICT_TONE[answer.verdict]}>{c.verdict[answer.verdict]}</Pill>
        {run.finishedAt ? <span className="text-caption text-muted-foreground">{timeAgo(run.finishedAt, now)}</span> : null}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          icon={<Copy aria-hidden className="size-4" />}
          onClick={() => {
            void navigator.clipboard?.writeText(resultText(run)).catch(() => undefined);
            notify(c.copied);
          }}
        >
          {c.copy}
        </Button>
      </div>
      <p>{answer.summary}</p>
      {answer.problems.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{c.problems}</h4>
          <ol className="mt-1.5 flex flex-col gap-2">
            {answer.problems.map((problem, index) => (
              <li key={`${index}-${problem.where}`} className="flex flex-col gap-1 rounded-md border border-border p-2.5">
                <p className="flex flex-wrap items-center gap-2">
                  <Pill tone={SEVERITY_TONE[problem.severity]}>{c.severity[problem.severity]}</Pill>
                  {problem.where ? <span className="min-w-0 font-mono text-caption text-muted-foreground [overflow-wrap:anywhere]">{problem.where}</span> : null}
                </p>
                <p className="text-sm">{problem.what}</p>
                {problem.fix ? (
                  <p className="text-sm">
                    <span className="font-medium">{c.fix}: </span>
                    {problem.fix}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {answer.impact.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{c.impact}</h4>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
            {answer.impact.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {answer.next.length > 0 ? (
        <div>
          <h4 className="text-sm font-semibold">{c.next}</h4>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm">
            {answer.next.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Evidence run={run} />
      {answer.checked.length > 0 ? (
        <Disclosure summary={c.checked}>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {answer.checked.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}

/** `bare`: sem a moldura, para abrir dentro da linha do agente na lista da tarefa. */
export function CloudCheckPanel({ task, bare = false }: { task: Task; bare?: boolean }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const titleId = useId();
  const stackId = useId();
  const regionId = useId();
  const questionId = useId();
  const run = task.cloudCheck;
  const [stack, setStack] = useState(run?.ask.stack ?? '');
  const [region, setRegion] = useState(run?.ask.region ?? '');
  const [question, setQuestion] = useState(run?.ask.question ?? '');
  const [starting, setStarting] = useState(false);
  const running = run?.status === 'running';
  const awsReady = snapshot.connections.some((each) => each.id === 'bedrock' && each.status === 'connected');
  const defaultRegion = variableValue(snapshot.variables, 'AWS_REGION') ?? 'us-east-1';
  const stackBad = stack.trim() !== '' && !STACK.test(stack.trim());
  const regionBad = region.trim() !== '' && !REGION.test(region.trim().toLowerCase());

  async function start(): Promise<void> {
    setStarting(true);
    try {
      await api.checkCloudFormation(task.id, { stack: stack.trim(), region: region.trim().toLowerCase(), question: question.trim() });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  }

  const body = (
      <div className="flex flex-col gap-4 px-5 pb-5" data-tour={bare ? 'cloud-check' : undefined}>
        <p className="text-sm text-muted-foreground">{c.lead}</p>
        {!awsReady ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-dashed border-border-strong px-4 py-3 text-sm">
            <p className="min-w-0 flex-1">{c.noAws}</p>
            <Button size="sm" icon={<Settings2 aria-hidden className="size-4" />} onClick={() => navigate({ screen: 'connections' })}>
              {c.openConnections}
            </Button>
          </div>
        ) : snapshot.proof?.rehearsal?.aws === true ? (
          <p className="rounded-md bg-muted/60 px-3.5 py-2.5 text-sm" role="note" data-rehearsing="aws">
            {c.rehearsing}
          </p>
        ) : null}
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!running && !stackBad && !regionBad) void start();
          }}
        >
          <Disclosure summary={c.more}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={c.stack} htmlFor={stackId} optional hint={stackBad ? c.stackInvalid : c.stackHint}>
                <TextInput id={stackId} value={stack} disabled={running} autoComplete="off" spellCheck={false} aria-invalid={stackBad || undefined} placeholder="portal-api-hml" onChange={(event) => setStack(event.target.value)} />
              </Field>
              <Field label={c.region} htmlFor={regionId} optional hint={regionBad ? c.regionInvalid : c.regionHint(defaultRegion)}>
                <TextInput id={regionId} value={region} disabled={running} autoComplete="off" spellCheck={false} aria-invalid={regionBad || undefined} placeholder={defaultRegion} onChange={(event) => setRegion(event.target.value)} />
              </Field>
              <div className="sm:col-span-2">
                <Field label={c.question} htmlFor={questionId} optional>
                  <TextArea id={questionId} grow value={question} disabled={running} placeholder={c.questionPlaceholder} onChange={(event) => setQuestion(event.target.value)} />
                </Field>
              </div>
            </div>
          </Disclosure>
          {running ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground" aria-live="polite">
              <span className="inline-flex items-center gap-2">
                <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
                {run?.progress ?? c.running}
              </span>
              <Button size="sm" variant="ghost" onClick={() => void api.stopCloudCheck(task.id)}>
                {c.stop}
              </Button>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button type="submit" variant="primary" busy={starting} disabled={stackBad || regionBad} icon={<CloudCog aria-hidden className="size-4" />}>
                {run?.status === 'done' ? c.again : c.start}
              </Button>
              <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
                <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
                {c.safe}
              </span>
            </div>
          )}
        </form>
        {run && run.status !== 'running' && run.status !== 'done' ? (
          <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm" role="status">
            {run.status === 'interrupted' ? t.agentWork.interrupted : run.status === 'cancelled' ? c.cancelled : run.problem === 'no-code' ? c.noCode : run.problem ? t.agentWork.problem[run.problem] : c.failed}
          </p>
        ) : null}
        {run?.status === 'done' ? <Result run={run} /> : null}
      </div>
  );
  if (bare) return body;
  return (
    <Panel aria-labelledby={titleId} data-tour="cloud-check">
      <PanelHeader id={titleId} title={c.title} action={<HelpTip topic="cloudCheck" />} />
      {body}
    </Panel>
  );
}
