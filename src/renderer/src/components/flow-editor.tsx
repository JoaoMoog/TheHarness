import { ArrowDown, ArrowUp, ChevronRight, Hand, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { AgentFlow, FlowAgentId, FlowStep, WorkKind } from '@shared/domain/model';
import { FLOW_AGENTS, MAX_FLOW_STEPS, WORK_KINDS, cleanFlow, flowsOf } from '@shared/domain/ai/flows';
import { Button, Field, Modal, Panel, PanelHeader, Pill, Select, Switch, TextInput } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { FlowTrack, stepName, stepsOfFlow } from '@/components/agent-flow';
import { useApp } from '@/lib/app';
import { Mascot } from '@/components/mascot';
import { t } from '@/textos';

/**
 * Os fluxos de agentes na tela Agentes: um por tipo de card, cada um com o
 * desenho dos agentes em ordem. "Editar" abre o fluxo ali mesmo: o nome, para
 * que tipo de card ele vale, os passos (subir, descer, tirar, adicionar) e em
 * qual deles o fluxo para e espera o seu ok.
 */

const e = t.flows.editor;

function FlowForm({ flow, onCancel, onSave }: { flow: AgentFlow; onCancel: () => void; onSave: (flow: AgentFlow) => Promise<void> }): ReactNode {
  const [name, setName] = useState(flow.name);
  const [kind, setKind] = useState<WorkKind>(flow.kind);
  const [steps, setSteps] = useState<FlowStep[]>(flow.steps);
  const [adding, setAdding] = useState<FlowAgentId>(FLOW_AGENTS.find((agent) => !flow.steps.some((each) => each.agent === agent)) ?? 'tester');
  const [busy, setBusy] = useState(false);
  const id = useId();

  const move = (index: number, by: -1 | 1): void =>
    setSteps((current) => {
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(index + by, 0, moved!);
      return next;
    });

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const clean = cleanFlow({ ...flow, name, kind, steps });
    if (!clean) return;
    setBusy(true);
    try {
      await onSave(clean);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4 rounded-lg border border-kind-agent/40 bg-card p-4" aria-label={`${e.edit}: ${flow.name}`}>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Field label={e.name} htmlFor={`${id}-name`}>
          <TextInput id={`${id}-name`} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Field label={e.kind} htmlFor={`${id}-kind`}>
          <Select id={`${id}-kind`} value={kind} onChange={(event) => setKind(event.target.value as WorkKind)}>
            {WORK_KINDS.map((each) => (
              <option key={each} value={each}>
                {t.flows.kind[each]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">{e.steps}</h4>
        <ol className="flex flex-col rounded-md border border-border">
          {steps.map((step, index) => {
            const label = stepName(step.agent, kind);
            return (
              <li key={`${step.agent}-${index}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3 py-2 last:border-b-0">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-caption font-semibold">{index + 1}</span>
                <Mascot id={step.agent} size="sm" />
                <span className="flex min-w-0 flex-1 basis-40 flex-col">
                  <span className="font-medium">
                    {t.mascots.names[step.agent]} <span className="font-normal text-muted-foreground">· {label}</span>
                  </span>
                  <span className="text-caption text-muted-foreground">{t.flows.stepDoes[step.agent]}</span>
                </span>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={step.waitForMe === true}
                    onCheckedChange={(checked) => setSteps((current) => current.map((each, at) => (at === index ? (checked === true ? { ...each, waitForMe: true } : { agent: each.agent }) : each)))}
                  />
                  {e.waitForMe}
                </label>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label={e.up(label)} disabled={index === 0} icon={<ArrowUp aria-hidden className="size-4" />} onClick={() => move(index, -1)} />
                  <Button size="sm" variant="ghost" aria-label={e.down(label)} disabled={index === steps.length - 1} icon={<ArrowDown aria-hidden className="size-4" />} onClick={() => move(index, 1)} />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={e.remove(label)}
                    disabled={steps.length <= 1}
                    icon={<Trash2 aria-hidden className="size-4" />}
                    onClick={() => setSteps((current) => current.filter((_, at) => at !== index))}
                  />
                </span>
              </li>
            );
          })}
        </ol>
        <span className="flex flex-wrap items-end gap-2">
          <span className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-add`} className="sr-only">
              {e.addAgent}
            </label>
            <Select id={`${id}-add`} value={adding} onChange={(event) => setAdding(event.target.value as FlowAgentId)}>
              {FLOW_AGENTS.map((agent) => (
                <option key={agent} value={agent}>
                  {stepName(agent, kind)}
                </option>
              ))}
            </Select>
          </span>
          <Button size="sm" disabled={steps.length >= MAX_FLOW_STEPS} icon={<Plus aria-hidden className="size-4" />} onClick={() => setSteps((current) => [...current, { agent: adding }])}>
            {e.add}
          </Button>
        </span>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[24rem]">
          <FlowTrack steps={stepsOfFlow({ ...flow, kind, steps })} kind={kind} size="sm" describe />
        </div>
      </div>
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {e.cancel}
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={steps.length === 0 || !name.trim()}>
          {e.save}
        </Button>
      </span>
    </form>
  );
}

export function FlowsPanel(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const flows = flowsOf(snapshot.settings);
  const custom = Boolean(snapshot.settings.agentFlows?.length);
  const [editing, setEditing] = useState<string | null>(null);
  const askId = useId();

  async function save(flow: AgentFlow): Promise<void> {
    await api.saveSettings({ agentFlows: flows.map((each) => (each.id === flow.id ? flow : each)) });
    setEditing(null);
    notify(e.saved);
  }

  return (
    <Panel aria-labelledby="agent-flows-title">
      <PanelHeader
        id="agent-flows-title"
        title={e.title}
        action={
          custom ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw aria-hidden className="size-4" />}
              // Uma lista vazia volta aos fluxos de fábrica (e some do arquivo de dados).
              onClick={() => void api.saveSettings({ agentFlows: [] }).then(() => notify(e.restored))}
            >
              {e.restore}
            </Button>
          ) : null
        }
      />
      <p className="px-5 pb-3 text-sm text-muted-foreground">{e.intro}</p>
      <ul className="flex flex-col gap-2 px-5 pb-4">
        {/* Uma linha por fluxo (0.128.0): os mascotes em ordem; o desenho e a edição abrem no modal. */}
        {flows.map((flow) => (
          <li key={flow.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-4 py-2.5" data-flow={flow.id}>
            <span className="font-semibold">{flow.name}</span>
            <Pill tone={flow.kind === 'bug' ? 'danger' : flow.kind === 'feature' ? 'info' : 'neutral'}>{t.flows.kind[flow.kind]}</Pill>
            {flow.steps.some((step) => step.waitForMe) ? (
              <Pill tone="warn" icon={<Hand aria-hidden className="size-3" />}>
                {e.waitForMe}
              </Pill>
            ) : null}
            <ol aria-label={flow.name} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1 text-caption text-muted-foreground">
              {flow.steps.map((step, index) => (
                <li key={`${step.agent}-${index}`} data-agent={step.agent} className="flex items-center gap-1">
                  {index > 0 ? <ChevronRight aria-hidden className="size-3" /> : null}
                  <Mascot id={step.agent} mood="idle" size="xs" />
                  <span className="font-medium text-foreground">{t.mascots.names[step.agent]}</span>
                </li>
              ))}
            </ol>
            <Button size="sm" variant="ghost" icon={<Pencil aria-hidden className="size-4" />} aria-label={`${e.edit}: ${flow.name}`} onClick={() => setEditing(flow.id)}>
              {e.edit}
            </Button>
            {editing === flow.id ? (
              <Modal title={flow.name} width="xl" onClose={() => setEditing(null)}>
                <div className="flex flex-col gap-4">
                  <span className="text-caption text-muted-foreground">{t.flows.kindLong[flow.kind]}</span>
                  <div className="overflow-x-auto pb-1" tabIndex={0} role="region" aria-label={flow.name}>
                    <div className="min-w-[30rem]">
                      <FlowTrack steps={stepsOfFlow(flow)} kind={flow.kind} describe />
                    </div>
                  </div>
                  <FlowForm flow={flow} onCancel={() => setEditing(null)} onSave={save} />
                </div>
              </Modal>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3 border-t border-border px-5 py-3">
        <Switch labelledBy={askId} checked={snapshot.settings.askFlowOnFocus !== false} onChange={(checked) => void api.saveSettings({ askFlowOnFocus: checked })} />
        <span id={askId} className="text-sm">
          {e.askOnFocus}
        </span>
      </div>
    </Panel>
  );
}
