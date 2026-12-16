import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { daySentence } from '@shared/domain/control/day-sentence';
import type { DayPart, DayTone } from '@shared/domain/control/day-sentence';
import { clock } from '@shared/presentation/format/dates';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

const TONE_DOT: Record<DayTone, string> = { bad: 'bg-destructive', warn: 'bg-warning', calm: 'bg-success' };

function partText(part: DayPart): string {
  const d = t.clareza.day;
  switch (part.kind) {
    case 'production':
      return d.production(part.count);
    case 'failed':
      return d.failed(part.count);
    case 'waiting':
      return d.waiting(part.count);
    case 'release':
      return d.release(part.when, clock(new Date(part.at)));
    case 'tasks':
      return d.tasks(part.count);
  }
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Uma frase no alto da Sala (0.47.0): o dia resumido, por regra, sem IA. O que
 * está mal vem primeiro e em destaque; cada pedaço leva para onde aquilo é
 * tratado. Lê-se a frase e já se sabe se o dia está calmo.
 */
export function DaySentenceLine(): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const sentence = useMemo(() => daySentence(snapshot, now, systemId), [snapshot, now, systemId]);
  const d = t.clareza.day;

  function go(part: DayPart): void {
    switch (part.kind) {
      case 'production':
        open({ kind: 'incidents' });
        return;
      case 'failed':
        navigate({ screen: 'pipelines' });
        return;
      case 'waiting':
        open({ kind: 'alerts', tab: 'needs' });
        return;
      case 'release':
        open({ kind: 'peek', target: { kind: 'release', releaseId: part.releaseId } });
        return;
      case 'tasks':
        navigate({ screen: 'tasks' });
        return;
    }
  }

  const parts = sentence.parts;
  const calm = sentence.tone === 'calm';
  return (
    <p data-day-sentence data-tone={sentence.tone} aria-label={d.label} className="flex max-w-[60rem] items-baseline gap-2.5 text-base leading-relaxed text-muted-foreground">
      <span aria-hidden className={cx('relative top-[-0.1em] size-2.5 shrink-0 rounded-full', TONE_DOT[sentence.tone])} />
      <span>
        {parts.length === 0 ? d.calm : calm ? `${d.calmLead} ` : null}
        {parts.map((part, index) => {
          const text = partText(part);
          const shown = index === 0 ? capitalize(text) : text;
          const separator = index === 0 ? '' : index === parts.length - 1 ? ' e ' : ', ';
          // O primeiro pedaço de um dia que não está calmo é o que mais importa: fica em destaque.
          const lead = index === 0 && !calm;
          return (
            <span key={part.kind}>
              {separator}
              <button
                type="button"
                data-day-part={part.kind}
                title={d.open[part.kind]}
                onClick={() => go(part)}
                className={cx(
                  'cursor-pointer rounded-sm text-left underline decoration-transparent decoration-1 underline-offset-4 hover:decoration-current',
                  lead ? 'font-semibold text-foreground' : 'text-foreground/85',
                )}
              >
                {shown}
              </button>
            </span>
          );
        })}
        {parts.length > 0 ? '.' : null}
      </span>
    </p>
  );
}
