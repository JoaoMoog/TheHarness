import { useState } from 'react';
import type { ReactNode } from 'react';
import type { InboxItem, Task } from '@shared/domain/model';
import type { WhoTakesCard as WhoTakesCardAnswer } from '@shared/contracts/api';
import { flowsOf } from '@shared/domain/ai/flows';
import type { Certain, RequestTriage } from '@shared/domain/ai/decisions';
import { isLow, percent, triageNeedsLook } from '@shared/domain/ai/decisions';
import { Button, Pill, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const c = t.dezembro.certainty;

/** A menor certeza das respostas: é a que o selo da lista mostra. */
function weakest(triage: RequestTriage): number {
  return Math.min(...[triage.isRequest, triage.cardType, triage.urgent, triage.system].filter((each): each is Certain<string | boolean> => each !== undefined).map((each) => each.certainty));
}

/** O selo curto ao lado do título do pedido: a certeza mais baixa, amarela quando o Maestro espera você conferir. */
export function CertaintyChip({ item }: { item: InboxItem }): ReactNode {
  if (!item.triage) return null;
  const low = triageNeedsLook(item.triage);
  const value = percent(weakest(item.triage));
  return (
    <span title={c.hint} className="shrink-0">
      <Pill tone={low ? 'warn' : 'ok'}>{low ? c.chipLow(value) : c.chip(value)}</Pill>
    </span>
  );
}

function Answer({ label, value, certainty }: { label: string; value: string; certainty: number }): ReactNode {
  const low = isLow(certainty);
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-medium">{value}</span>
        <span className={cx('shrink-0 rounded px-1.5 text-caption font-semibold tabular-nums', low ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success')}>{c.percent(percent(certainty))}</span>
      </dd>
    </div>
  );
}

/** As quatro respostas das perguntas rápidas, cada uma com a certeza, no pedido aberto. */
export function TriageAnswers({ item }: { item: InboxItem }): ReactNode {
  const { snapshot } = useApp();
  const triage = item.triage;
  if (!triage) return null;
  const yesNo = (value: boolean): string => (value ? c.yes : c.no);
  const system = triage.system ? (snapshot.systems.find((each) => each.id === triage.system!.value)?.name ?? triage.system.value) : undefined;
  return (
    <section aria-label={c.title} className="rounded-md border border-border p-3">
      <h3 className="mb-2 text-caption font-semibold text-muted-foreground" title={c.hint}>
        {c.title}
      </h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Answer label={c.isRequest} value={yesNo(triage.isRequest.value)} certainty={triage.isRequest.certainty} />
        {triage.cardType ? <Answer label={c.cardType} value={triage.cardType.value} certainty={triage.cardType.certainty} /> : null}
        {triage.urgent ? <Answer label={c.urgent} value={yesNo(triage.urgent.value)} certainty={triage.urgent.certainty} /> : null}
        {system && triage.system ? <Answer label={c.system} value={system} certainty={triage.system.certainty} /> : null}
      </dl>
      {triageNeedsLook(triage) ? <p className="mt-2 rounded-md bg-warning-soft px-3 py-2 text-sm">{c.lowNote}</p> : null}
    </section>
  );
}

/**
 * "Quem pega este card": uma pergunta rápida por fluxo de agentes, todas de
 * uma vez. Mostra a chance de cada um em barras e deixa rodar o escolhido; nada
 * começa sozinho.
 */
export function WhoTakesCard({ task, disabledWhy }: { task: Task; disabledWhy?: string | null }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [answer, setAnswer] = useState<WhoTakesCardAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const flows = flowsOf(snapshot.settings);

  async function ask(): Promise<void> {
    setAsking(true);
    try {
      setAnswer(await api.whoTakesCard(task.id));
    } catch {
      setAnswer({ kind: 'failed' });
    } finally {
      setAsking(false);
    }
  }

  async function run(flowId: string, name: string): Promise<void> {
    try {
      await api.runAgentFlow(task.id, flowId);
      notify(t.flows.ask.started(name));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <section aria-label={c.whoTitle} className="flex basis-full flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="flex-1 text-sm font-semibold">{c.whoTitle}</h3>
        <Button size="sm" variant="ghost" busy={asking} disabled={asking} onClick={() => void ask()}>
          {asking ? c.whoAsking : c.whoAsk}
        </Button>
      </div>
      <p className="text-caption text-muted-foreground">{c.whoHint}</p>
      <div aria-live="polite">
        {answer?.kind === 'answered' ? (
          <ul className="flex flex-col gap-2">
            {answer.picks.map((pick, index) => {
              const flow = flows.find((each) => each.id === pick.flowId);
              if (!flow) return null;
              const value = percent(pick.certainty);
              const tone = value >= 75 ? 'bg-success' : value >= 30 ? 'bg-warning' : 'bg-destructive';
              return (
                <li key={pick.flowId} className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{flow.name}</span>
                    <span className="text-caption font-semibold tabular-nums">{c.percent(value)}</span>
                    {index === 0 ? (
                      <Button size="sm" disabled={Boolean(disabledWhy)} title={disabledWhy ?? undefined} onClick={() => void run(flow.id, flow.name)}>
                        {c.whoUse}
                      </Button>
                    ) : null}
                  </span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className={cx('block h-full rounded-full', tone)} style={{ width: `${value}%` }} />
                  </span>
                </li>
              );
            })}
            <li className="text-caption text-muted-foreground">{c.whoOne(answer.picks.length)} {c.model(answer.model)}</li>
          </ul>
        ) : answer ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm">{answer.kind === 'unavailable' ? c.whoUnavailable : answer.kind === 'no-ai' ? c.whoNoAi : c.whoFailed}</p>
        ) : null}
      </div>
    </section>
  );
}
