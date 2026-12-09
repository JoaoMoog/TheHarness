import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId } from '@shared/domain/model';
import { RISK_HIGH, RISK_MEDIUM, scoreRisk } from '@shared/domain/delivery/risk';
import type { RiskFacts, RiskFactor, RiskLevel } from '@shared/domain/delivery/risk';
import { Code, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const TONE: Record<RiskLevel, Tone> = { low: 'ok', medium: 'warn', high: 'danger' };
const BAR: Record<RiskLevel, string> = { low: 'bg-success', medium: 'bg-warning', high: 'bg-destructive' };
/** Quantos arquivos cada motivo mostra; o resto fica no número. */
const SHOWN = 3;

function FactorText({ factor, months }: { factor: RiskFactor; months: number }): ReactNode {
  const r = t.risk;
  switch (factor.kind) {
    case 'size':
      return r.size(factor.lines, factor.files);
    case 'sensitive':
      return (
        <>
          {r.sensitive[factor.sensitive]}:{' '}
          {factor.paths.slice(0, SHOWN).map((path) => (
            <Code key={path} className="mr-1 text-xs">
              {path.split('/').pop()}
            </Code>
          ))}
          {factor.paths.length > SHOWN ? `+${factor.paths.length - SHOWN}` : null}
        </>
      );
    case 'history':
      return (
        <>
          {r.history(factor.fixes, months)}{' '}
          {factor.hot.slice(0, SHOWN).map((file) => (
            <Code key={file.path} className="mr-1 text-xs">
              {`${file.path.split('/').pop()} (${file.fixes})`}
            </Code>
          ))}
        </>
      );
    case 'timing':
      return r.timing[factor.timing];
  }
}

/**
 * A previsão de risco antes de subir: a nota de 0 a 100 e o que somou. O Git
 * é lido uma vez quando a janela abre; a hora entra na conta na hora, então a
 * nota muda quando a pessoa escolhe outro horário.
 */
export function ReleaseRisk({ taskIds, environment, at }: { taskIds: string[]; environment: EnvironmentId; at: Date | string }): ReactNode {
  const { api, snapshot } = useApp();
  const [facts, setFacts] = useState<RiskFacts | null>(null);
  const [failed, setFailed] = useState(false);
  const key = taskIds.join(',');

  useEffect(() => {
    let current = true;
    setFacts(null);
    setFailed(false);
    api.assessRisk({ taskIds: key.split(','), environment }).then(
      (found) => current && setFacts(found),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [api, key, environment]);

  if (failed) return null;
  const r = t.risk;
  if (!facts) {
    return (
      <section className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
        <Spinner className="size-4" />
        {r.measuring}
      </section>
    );
  }

  const risk = scoreRisk(facts, { at, environment, freeze: snapshot.settings.releaseFreeze });
  const months = Math.round(facts.historyDays / 30);
  return (
    <section className="flex flex-col gap-3" aria-label={r.title} data-risk-level={risk.level}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{r.title}</h3>
        <Pill tone={TONE[risk.level]}>{`${r.level[risk.level]} · ${r.of100(risk.score)}`}</Pill>
      </div>
      <div
        className="relative h-1.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label={r.title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={risk.score}
        aria-valuetext={`${r.level[risk.level]}, ${r.of100(risk.score)}`}
      >
        <div className={cx('h-full rounded-full transition-[width]', BAR[risk.level])} style={{ width: `${Math.max(2, risk.score)}%` }} />
        {/* As marcas de onde o risco vira médio e alto. */}
        <span aria-hidden className="absolute inset-y-0 w-px bg-background" style={{ left: `${RISK_MEDIUM}%` }} />
        <span aria-hidden className="absolute inset-y-0 w-px bg-background" style={{ left: `${RISK_HIGH}%` }} />
      </div>
      {risk.factors.length === 0 ? (
        <p className="text-sm text-muted-foreground">{r.nothing}</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm">
          {risk.factors.map((factor) => (
            <li key={factor.kind === 'sensitive' ? `sensitive-${factor.sensitive}` : factor.kind} className="flex items-baseline gap-3">
              <span className="w-8 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums">{r.points(factor.points)}</span>
              <span className="min-w-0">
                <FactorText factor={factor} months={months} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {facts.unmeasured.length > 0 ? <p className="text-sm text-muted-foreground">{r.unmeasured(facts.unmeasured)}</p> : null}
      <p className="text-xs text-muted-foreground">{r.hint}</p>
    </section>
  );
}
