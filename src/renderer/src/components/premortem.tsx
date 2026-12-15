import { Eye, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Likelihood, Premortem, PremortemRisk } from '@shared/domain/delivery/premortem';
import { clock } from '@shared/presentation/format/dates';
import { Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O pré-mortem da Subida (ideia 5, 15/12): dentro do "Agendar Subida", os três
 * jeitos mais prováveis de dar errado, cada um com como perceber e o plano. Com
 * "Vigiar esses sinais" (ligado por padrão), os sinais vão com a Subida e o app
 * os confere na primeira hora depois de ela ficar no ar.
 */

const p = t.premortem;
const TONE: Record<Likelihood, Tone> = { high: 'danger', medium: 'warn', low: 'neutral' };

function RiskItem({ risk, index }: { risk: PremortemRisk; index: number }): ReactNode {
  return (
    <li className={cx('flex flex-col gap-1 rounded-md border p-2.5', risk.trippedAt ? 'border-destructive/60 bg-destructive/5' : 'border-border')} data-premortem-risk={risk.signal.kind}>
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <span className="text-muted-foreground tabular-nums">{index + 1}.</span>
        <span className="min-w-0 flex-1">{risk.title}</span>
        {risk.trippedAt ? (
          <Pill tone="danger" icon={<TriangleAlert aria-hidden className="size-3" />}>
            {p.tripped(clock(new Date(risk.trippedAt)))}
          </Pill>
        ) : (
          <Pill tone={TONE[risk.likelihood]}>{p.likelihood[risk.likelihood]}</Pill>
        )}
      </p>
      <p className="text-caption">
        <span className="text-muted-foreground">{p.how}: </span>
        {risk.how}
      </p>
      <p className="text-caption">
        <span className="text-muted-foreground">{p.plan}: </span>
        {risk.plan}
      </p>
      <p className="flex items-center gap-1 text-caption text-muted-foreground">
        <Eye aria-hidden className="size-3" />
        {p.signal(risk.signal)}
      </p>
    </li>
  );
}

/** O pré-mortem guardado, só leitura: no detalhe da Subida e na sala de guerra. */
export function PremortemView({ premortem, heading = p.title }: { premortem: Premortem; heading?: string }): ReactNode {
  const tripped = premortem.risks.filter((risk) => risk.trippedAt).length;
  return (
    <section className="flex flex-col gap-2" aria-label={heading} data-premortem-view>
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <ShieldAlert aria-hidden className="size-4 text-muted-foreground" />
        {heading}
        {premortem.watch ? <span className="text-caption font-normal text-muted-foreground">{p.watched(premortem.risks.length)} · {tripped > 0 ? p.trippedCount(tripped) : p.calm}</span> : null}
      </h3>
      <ol className="flex flex-col gap-1.5">
        {premortem.risks.map((risk, index) => (
          <RiskItem key={risk.id} risk={risk} index={index} />
        ))}
      </ol>
    </section>
  );
}

/**
 * No modal de agendar: pede o pré-mortem das tarefas escolhidas (de novo quando
 * a escolha muda) e devolve o que vai com a Subida, com "Vigiar" ou sem.
 */
export function PremortemPanel({ taskIds, onChange }: { taskIds: readonly string[]; onChange: (premortem: Premortem | undefined) => void }): ReactNode {
  const { api } = useApp();
  const [premortem, setPremortem] = useState<Premortem | null>(null);
  const [state, setState] = useState<'thinking' | 'ready' | 'failed'>('thinking');
  const [watch, setWatch] = useState(true);
  const watchId = useId();
  const key = [...taskIds].sort().join(',');
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    if (!key) return;
    let live = true;
    setState('thinking');
    const timer = window.setTimeout(() => {
      api
        .premortemFor({ taskIds: key.split(',') })
        .then((found) => {
          if (!live) return;
          setPremortem(found);
          setState('ready');
        })
        .catch(() => {
          if (!live) return;
          setPremortem(null);
          setState('failed');
        });
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [api, key]);

  useEffect(() => {
    changeRef.current(premortem && state === 'ready' ? { ...premortem, watch } : undefined);
  }, [premortem, state, watch]);

  if (!key) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={p.title} data-premortem={state}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <ShieldAlert aria-hidden className="size-4 text-muted-foreground" />
        {p.title}
      </h3>
      {state === 'thinking' ? (
        <p className="flex items-center gap-2 text-caption text-muted-foreground" aria-live="polite">
          <Spinner className="size-3.5" />
          {p.thinking}
        </p>
      ) : state === 'failed' || !premortem ? (
        <p className="text-caption text-muted-foreground">{p.failed}</p>
      ) : (
        <>
          <p className="text-caption text-muted-foreground">{p.question}</p>
          <ol className="flex flex-col gap-1.5">
            {premortem.risks.map((risk, index) => (
              <RiskItem key={risk.id} risk={risk} index={index} />
            ))}
          </ol>
          {premortem.by === 'rules' ? <p className="text-caption text-muted-foreground">{p.byRules}</p> : null}
          <div className="flex items-start gap-2">
            <input id={watchId} type="checkbox" className="mt-0.5 size-4 accent-kind-release" checked={watch} onChange={(event) => setWatch(event.target.checked)} />
            <label htmlFor={watchId} className="flex flex-col">
              <span className="text-sm font-medium">{p.watch}</span>
              <span className="text-caption text-muted-foreground">{p.watchHint}</span>
            </label>
          </div>
        </>
      )}
    </section>
  );
}
