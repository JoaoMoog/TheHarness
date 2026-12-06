import { Activity } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ReleaseHealth } from '@shared/domain/model';
import { clock } from '@shared/presentation/format/dates';
import { firedAfterStart, totalErrors } from '@shared/domain/delivery/health';
import { Code, Disclosure, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { t } from '@/textos';

/** Como a saúde de produção aparece: o pior que se viu na janela manda na cor. */
function pillOf(health: ReleaseHealth): { tone: Tone; text: string } {
  const h = t.health.verdict;
  if (health.status === 'unavailable') return { tone: 'neutral', text: h.unavailable };
  const shown = health.status === 'done' ? health.worst : (health.worst === 'bad' ? 'bad' : health.verdict);
  if (shown === 'bad') return { tone: 'danger', text: h.bad };
  if (shown === 'attention') return { tone: 'warn', text: h.attention };
  if (health.status === 'watching') return { tone: 'info', text: h.watching };
  return shown === 'ok' ? { tone: 'ok', text: h.ok } : { tone: 'neutral', text: h.unavailable };
}

/** A saúde de produção depois de uma Subida: os alarmes do CloudWatch e os erros nos logs, na janela. */
export function ReleaseHealthView({ health }: { health: ReleaseHealth }): ReactNode {
  const h = t.health;
  const pill = pillOf(health);
  const errors = totalErrors(health.errors);
  const withErrors = health.errors.filter((each) => each.count > 0);
  return (
    <section aria-label={h.title} className="flex flex-col gap-1.5 rounded-md border border-border px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Activity aria-hidden className="size-4 text-muted-foreground" />
          {h.title}
        </span>
        <Pill tone={pill.tone}>{pill.text}</Pill>
      </div>

      {health.status === 'unavailable' ? (
        <p className="text-muted-foreground">{h.unavailable}</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            {health.status === 'watching' ? h.watching(health.minutes, clock(new Date(health.endsAt))) : h.finished(health.minutes)}{' '}
            {health.checkedAt ? h.checked(clock(new Date(health.checkedAt)), health.checks) : health.status === 'watching' ? h.firstCheck : null}
          </p>

          {health.checks > 0 ? (
            <ul className="flex flex-col gap-0.5">
              {health.firing.map((alarm) => (
                <li key={alarm.name} className={firedAfterStart(alarm, health.startedAt) ? 'text-destructive' : 'text-warning'}>
                  {h.firing(alarm.name)}
                  {firedAfterStart(alarm, health.startedAt) ? null : ` (${h.firingBefore})`}
                  {alarm.reason ? <span className="block text-muted-foreground">{alarm.reason}</span> : null}
                </li>
              ))}
              {health.firing.length === 0 && health.alarmsWatched !== undefined ? (
                <li>{health.alarmsWatched === 0 ? h.noAlarms : `${h.alarms(health.alarmsWatched)}, ${h.noneFiring}.`}</li>
              ) : null}
              {health.firedAfter.some((name) => !health.firing.some((alarm) => alarm.name === name)) ? <li className="text-warning">{h.firedAfter(health.firedAfter)}</li> : null}
              {health.errors.length === 0 ? (
                <li className="text-muted-foreground">{h.noLogs}</li>
              ) : errors === 0 ? (
                <li>{h.noErrors}</li>
              ) : (
                withErrors.map((each) => (
                  <li key={each.group} className="text-warning">
                    {h.errors(each.count, each.group, Boolean(each.more))}
                  </li>
                ))
              )}
            </ul>
          ) : null}

          {withErrors.some((each) => each.samples.length > 0) ? (
            <Disclosure summary={h.seeErrors}>
              <div className="flex flex-col gap-2 pt-2">
                {withErrors.map((each) => (
                  <div key={each.group} className="flex flex-col gap-1">
                    <Code>{each.group}</Code>
                    {each.samples.map((line, index) => (
                      <pre key={index} className="overflow-x-auto whitespace-pre-wrap break-all rounded-sm bg-muted px-2 py-1 font-mono text-caption">
                        {line}
                      </pre>
                    ))}
                  </div>
                ))}
              </div>
            </Disclosure>
          ) : null}

          {health.problem ? <p className="text-destructive">{h.problem(health.problem)}</p> : null}
        </>
      )}
    </section>
  );
}
