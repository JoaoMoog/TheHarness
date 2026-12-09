import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ReleaseDiagnosis, ReleaseSuspect } from '@shared/domain/model';
import { Code, Disclosure, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { t } from '@/textos';

const TONE: Record<ReleaseDiagnosis['confidence'], Tone> = { high: 'danger', medium: 'warn', low: 'neutral' };

function Suspect({ suspect, taskTitle, main }: { suspect: ReleaseSuspect; taskTitle?: string; main?: boolean }): ReactNode {
  const d = t.diagnosis;
  const why = d.why(suspect.clues);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-x-2">
        <Code>{suspect.sha.slice(0, 8)}</Code>
        <span className={main ? 'font-medium' : undefined}>{suspect.subject}</span>
      </div>
      <span className="text-muted-foreground">
        {suspect.repository}
        {taskTitle ? ` · ${d.task(taskTitle)}` : ''}
        {why ? ` · ${why}` : ''}
      </span>
      {main && suspect.files.length > 0 ? (
        <span className="flex flex-wrap gap-1.5 pt-0.5">
          {suspect.files.slice(0, 4).map((file) => (
            <Code key={file}>{file}</Code>
          ))}
        </span>
      ) : null}
    </div>
  );
}

/** Qual commit da Subida provavelmente piorou produção, e por quê. */
export function ReleaseDiagnosisView({ diagnosis, taskTitle }: { diagnosis: ReleaseDiagnosis; taskTitle: (taskId: string) => string | undefined }): ReactNode {
  const d = t.diagnosis;
  const [first, ...rest] = diagnosis.suspects;
  if (!first) return null;
  const low = diagnosis.confidence === 'low';
  const titleOf = (suspect: ReleaseSuspect): string | undefined => (suspect.taskId ? taskTitle(suspect.taskId) : undefined);
  return (
    <section aria-label={d.title} className="flex flex-col gap-1.5 rounded-md border border-border px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Search aria-hidden className="size-4 text-muted-foreground" />
          {d.title}
        </span>
        <Pill tone={TONE[diagnosis.confidence]}>{d.confidence[diagnosis.confidence]}</Pill>
      </div>
      {low ? (
        <>
          <p className="text-muted-foreground">{d.lowHint}</p>
          {diagnosis.suspects.map((suspect) => (
            <Suspect key={`${suspect.repository}-${suspect.sha}`} suspect={suspect} taskTitle={titleOf(suspect)} />
          ))}
        </>
      ) : (
        <>
          <Suspect suspect={first} taskTitle={titleOf(first)} main />
          {rest.length > 0 ? (
            <Disclosure summary={d.others(rest.length)}>
              <div className="flex flex-col gap-2 pt-2">
                {rest.map((suspect) => (
                  <Suspect key={`${suspect.repository}-${suspect.sha}`} suspect={suspect} taskTitle={titleOf(suspect)} />
                ))}
              </div>
            </Disclosure>
          ) : null}
        </>
      )}
      {diagnosis.problem ? <p className="text-muted-foreground">{d.problem(diagnosis.problem)}</p> : null}
    </section>
  );
}
