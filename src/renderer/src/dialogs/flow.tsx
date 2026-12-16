import { Hourglass, Play, ShieldCheck } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { flowFor, flowsOf, workKindOf } from '@shared/domain/ai/flows';
import { openQuestionsOf, pendingStateIn, solveFromOf } from '@shared/domain/ai/agent-solve';
import type { BranchFrom } from '@shared/domain/tasks/naming';
import type { CardStatus } from '@shared/domain/tasks/cards';
import { Button, Field, Modal, Segmented, Select, TextArea, TextInput, closeDialogThen, useDismiss } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { BranchChoice } from '@/components/branch-choice';
import { FlowTrack, stepsOfFlow } from '@/components/agent-flow';
import { readableCode } from '@/components/prevalidation';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Resolver com o agente" (0.81.0; antes "Deixar os agentes fazerem?"). Antes
 * de o agente começar, duas perguntas: de qual branch ele parte (produção, por
 * padrão) e se falta alguma resposta ou alguém para consultar. Sem pendência,
 * o fluxo do tipo do card (que pode ser trocado) começa com um clique. Com
 * pendência, a tarefa espera, aparece na Sala em "Antes de começar", e o card
 * pode ir para um estado de pendente no Azure, só pelo "Para aprovar".
 *
 * Abre sozinho depois de "Fazer agora" (com "Não perguntar de novo") e pelo
 * botão "Resolver com o agente" da tarefa, da tela Tarefas e da Sala.
 */

const a = t.flows.ask;
const r = t.resolver;

function MyselfButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {a.myself}
    </Button>
  );
}

type PendingChoice = 'no' | 'yes';

/** Os estados do card no Azure, lidos quando a pessoa diz que há pendência. */
function useCardStatus(cardId: number | undefined, wanted: boolean): { status: CardStatus | null; loading: boolean } {
  const { api } = useApp();
  const [status, setStatus] = useState<CardStatus | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!wanted || cardId === undefined || status) return;
    let live = true;
    setLoading(true);
    void api
      .cardStatus(cardId)
      .then((found) => live && setStatus(found))
      .catch(() => undefined)
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [api, cardId, wanted, status]);
  return { status, loading };
}

export function AgentFlowDialog({ taskId, fromButton = false }: { taskId: string; fromButton?: boolean }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const flows = flowsOf(snapshot.settings);
  const [flowId, setFlowId] = useState(() => (task ? flowFor(snapshot.settings, task).id : flows[0]?.id));
  const [from, setFrom] = useState<BranchFrom>(() => (task ? solveFromOf(task) : { environment: 'prod' }));
  const questions = task ? openQuestionsOf(task) : [];
  const [pending, setPending] = useState<PendingChoice>(() => (task?.solve?.pending ? 'yes' : 'no'));
  const [who, setWho] = useState(task?.solve?.pending?.who ?? '');
  const [what, setWhat] = useState(task?.solve?.pending?.what ?? questions.map((question) => `- ${question}`).join('\n'));
  const [moveCard, setMoveCard] = useState(true);
  const [dontAsk, setDontAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const id = useId();
  const waiting = pending === 'yes';
  const { status: card, loading } = useCardStatus(task?.cardId, waiting && snapshot.features.azure);
  if (!task) return null;
  const flow = flows.find((each) => each.id === flowId) ?? flowFor(snapshot.settings, task);
  const { why } = readableCode(task.systemId, snapshot);
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const repositories = snapshot.repositories.filter((repository) => system?.repositoryIds.includes(repository.id));
  const started = task.repositories.some((entry) => entry.from);
  const pendingState = card ? pendingStateIn(card.moves) : undefined;
  const missing = waiting && !what.trim() && !who.trim();
  const badBranch = 'branch' in from && !from.branch.trim();

  async function go(element: HTMLElement): Promise<void> {
    setTried(true);
    if (missing || badBranch) return;
    setBusy(true);
    try {
      if (dontAsk) await api.saveSettings({ askFlowOnFocus: false });
      // Outro fluxo que não o do tipo do card: sem pendência ele roda já; com pendência, quando a pessoa disser "pode começar".
      const chosen = flow.id !== flowFor(snapshot.settings, task!).id ? flow.id : undefined;
      const cardState = waiting && moveCard && card && pendingState ? { from: card.state, to: pendingState } : undefined;
      const result = await api.solveWithAgent(taskId, {
        from,
        ...(waiting ? { pending: { what, ...(who.trim() ? { who } : {}) } } : {}),
        ...(cardState ? { cardState } : {}),
        ...(chosen ? { flowId: chosen } : {}),
      });
      notify(result.started ? r.started(flow.name) : result.requestId ? r.waitingWithCard : r.waiting);
      closeDialogThen(element, () => undefined);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={r.title}
      kind="agent"
      onClose={() => {
        if (dontAsk) void api.saveSettings({ askFlowOnFocus: false });
        close();
      }}
      width="lg"
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate({ screen: 'agents' }))}>
            {a.edit}
          </Button>
          <MyselfButton />
          <Button
            variant="primary"
            data-autofocus
            busy={busy}
            disabled={Boolean(why) && !waiting}
            icon={waiting ? <Hourglass aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
            onClick={(event) => void go(event.currentTarget)}
          >
            {waiting ? r.wait : r.start}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <p className="font-semibold">
            {task.cardId ? `#${task.cardId} ` : ''}
            {task.title}
          </p>
          <p className="text-sm text-muted-foreground">{r.intro(t.flows.kind[workKindOf(task)])}</p>
        </div>

        <section aria-label={r.branchLabel} className="flex flex-col gap-2">
          {started ? (
            <>
              <p className="text-sm font-semibold">{r.branchLabel}</p>
              <p className="text-sm text-muted-foreground">{r.branchKept}</p>
            </>
          ) : (
            <BranchChoice label={r.branchLabel} environments={['prod', 'hml', 'dev']} repositories={repositories} value={from} onChange={setFrom} prefix={r.branchPrefix} />
          )}
        </section>

        <section className="flex flex-col gap-3" data-solve-pending>
          <p className="text-sm font-semibold">{r.pendingLabel}</p>
          <div className="flex">
            <Segmented<PendingChoice>
              label={r.pendingLabel}
              value={pending}
              options={[
                { value: 'no', label: r.pendingNo },
                { value: 'yes', label: r.pendingYes },
              ]}
              onChange={setPending}
            />
          </div>
          {questions.length > 0 && !waiting ? (
            <div className="rounded-md border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
              <p className="text-muted-foreground">{r.found}</p>
              <ul className="mt-1 list-disc pl-5">
                {questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {waiting ? (
            <div className="flex flex-col gap-3 rounded-md border border-border px-4 py-3">
              <Field label={r.what} htmlFor={`${id}-what`}>
                <TextArea id={`${id}-what`} grow value={what} placeholder={r.whatPlaceholder} onChange={(event) => setWhat(event.target.value)} aria-invalid={tried && missing ? true : undefined} />
              </Field>
              <Field label={r.who} hint={r.whoHint} htmlFor={`${id}-who`} optional>
                <TextInput id={`${id}-who`} value={who} autoComplete="off" className="max-w-80" onChange={(event) => setWho(event.target.value)} />
              </Field>
              {tried && missing ? <p className="text-sm text-destructive">{r.whatNeeded}</p> : null}
              {task.cardId === undefined || !snapshot.features.azure ? (
                <p className="text-caption text-muted-foreground">{r.noCard}</p>
              ) : loading && !card ? (
                <p className="text-caption text-muted-foreground">{r.cardStateLoading}</p>
              ) : pendingState ? (
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <Checkbox className="mt-0.5" checked={moveCard} onCheckedChange={(checked) => setMoveCard(checked === true)} />
                  <span className="flex flex-col">
                    <span>{r.cardState(pendingState)}</span>
                    <span className="text-caption text-muted-foreground">{r.cardStateHint}</span>
                  </span>
                </label>
              ) : card ? (
                <p className="text-caption text-muted-foreground">{r.noPendingState}</p>
              ) : null}
            </div>
          ) : null}
        </section>

        {flows.length > 1 ? (
          <Field label={a.flowLabel} htmlFor={`${id}-flow`}>
            <Select id={`${id}-flow`} value={flow.id} onChange={(event) => setFlowId(event.target.value)}>
              {flows.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name} ({t.flows.kind[each.kind]})
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <div className="overflow-x-auto rounded-md border border-border bg-muted/40 px-4 py-4">
          <div className="min-w-[30rem]">
            <FlowTrack steps={stepsOfFlow(flow)} kind={flow.kind} describe />
          </div>
        </div>
        {why ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{why}</p> : null}
        <p className="flex items-start gap-2 text-caption text-muted-foreground">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
          {a.nothingApproves}
        </p>
        {fromButton ? null : (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={dontAsk} onCheckedChange={(checked) => setDontAsk(checked === true)} />
            {a.dontAsk}
          </label>
        )}
      </div>
    </Modal>
  );
}
