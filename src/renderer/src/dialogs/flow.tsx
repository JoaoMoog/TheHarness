import { Play, ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { flowFor, flowsOf, workKindOf } from '@shared/domain/ai/flows';
import { Button, Field, Modal, Select, closeDialogThen, useDismiss } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { FlowTrack, stepsOfFlow } from '@/components/agent-flow';
import { readableCode } from '@/components/prevalidation';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * Depois de "Fazer agora": deixar os agentes fazerem? Mostra o fluxo do tipo
 * do card (bug, feature, outro), que pode ser trocado por outro, e roda ele
 * com um clique. "Eu mesmo faço" só fecha: a tarefa já é a atual.
 */

const a = t.flows.ask;

function MyselfButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {a.myself}
    </Button>
  );
}

export function AgentFlowDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const flows = flowsOf(snapshot.settings);
  const [flowId, setFlowId] = useState(() => (task ? flowFor(snapshot.settings, task).id : flows[0]?.id));
  const [dontAsk, setDontAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  if (!task) return null;
  const flow = flows.find((each) => each.id === flowId) ?? flowFor(snapshot.settings, task);
  const { why } = readableCode(task.systemId, snapshot);

  async function run(element: HTMLElement): Promise<void> {
    setBusy(true);
    try {
      if (dontAsk) await api.saveSettings({ askFlowOnFocus: false });
      await api.runAgentFlow(taskId, flow.id);
      notify(a.started(flow.name));
      closeDialogThen(element, () => undefined);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={a.title}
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
          <Button variant="primary" data-autofocus busy={busy} disabled={Boolean(why)} icon={<Play aria-hidden className="size-4" />} onClick={(event) => void run(event.currentTarget)}>
            {a.run}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p>
          <span className="font-semibold">
            {task.cardId ? `#${task.cardId} ` : ''}
            {task.title}
          </span>
        </p>
        <p className="text-sm text-muted-foreground">{a.intro(t.flows.kind[workKindOf(task)])}</p>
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
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={dontAsk} onCheckedChange={(checked) => setDontAsk(checked === true)} />
          {a.dontAsk}
        </label>
      </div>
    </Modal>
  );
}
