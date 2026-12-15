import { RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { AgentId } from '@shared/domain/model';
import { GUIDE_MAX, agentGuideOf, baseGuideOf, isCustomGuide, rulesOf, withGuide, DEFAULT_AGENT_GUIDES, DEFAULT_BASE_GUIDE } from '@shared/domain/ai/agent-guides';
import { Button, CancelButton, Field, Modal, Pill, TextArea, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import type { AgentModelChoice, ModelLevel } from '@shared/domain/model';
import { aiTarget } from '@shared/domain/ai/ai-provider';
import { agentLevelOf, defaultLevel, withAgentLevel, withAgentModel } from '@shared/domain/ai/agent-models';
import { AgentModelPicker } from '@/components/agent-model';
import { t } from '@/textos';

/**
 * "Editar" um agente: o que ele deve e o que não deve fazer, uma regra por
 * linha. Com `agent="base"`, o modelo padrão, que vale para todos antes do
 * texto de cada um. Ao lado, como as regras vão para a IA.
 */

const g = t.flows.guide;

function Rules({ title, does, avoid, muted = false }: { title: string; does: string[]; avoid: string[]; muted?: boolean }): ReactNode {
  if (does.length === 0 && avoid.length === 0) return null;
  return (
    <div className={muted ? 'text-muted-foreground' : undefined}>
      <h4 className="pb-1 text-caption font-semibold tracking-wide uppercase">{title}</h4>
      <ul className="flex flex-col gap-0.5 text-sm">
        {does.map((rule, index) => (
          <li key={`d${index}`} className="flex gap-2">
            <span aria-hidden className="text-success">
              ✓
            </span>
            {rule}
          </li>
        ))}
        {avoid.map((rule, index) => (
          <li key={`a${index}`} className="flex gap-2">
            <span aria-hidden className="text-destructive">
              ✕
            </span>
            {rule}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AgentGuideDialog({ agent }: { agent: AgentId | 'base' }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const settings = snapshot.settings;
  const base = agent === 'base';
  const current = base ? baseGuideOf(settings) : agentGuideOf(settings, agent);
  const factory = base ? DEFAULT_BASE_GUIDE : DEFAULT_AGENT_GUIDES[agent];
  const [does, setDoes] = useState(current.does);
  const [avoid, setAvoid] = useState(current.avoid);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const name = base ? '' : t.agents.names[agent];
  const shared = baseGuideOf(settings);
  const provider = aiTarget(snapshot);
  const [model, setModel] = useState<AgentModelChoice | null>(base ? null : (settings.agentModels?.[provider]?.[agent] ?? null));
  const [level, setLevel] = useState<ModelLevel>(base ? 'balanced' : agentLevelOf(settings, agent));

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const submitter = event.currentTarget;
    setBusy(true);
    try {
      await api.saveSettings({
        agentGuides: withGuide(settings.agentGuides, agent, { does, avoid }),
        ...(base ? {} : { agentLevels: withAgentLevel(settings.agentLevels, agent, level), agentModels: withAgentModel(settings, provider, agent, model, level) }),
      });
      notify(base ? g.baseSaved : g.saved);
      closeDialogThen(submitter, () => undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={base ? g.baseTitle : g.title(name)}
      kind="agent"
      onClose={close}
      width="lg"
      footer={
        <>
          {isCustomGuide(settings, base ? undefined : agent) || does !== factory.does || avoid !== factory.avoid || model !== null || (!base && level !== defaultLevel(agent)) ? (
            <Button
              variant="ghost"
              icon={<RotateCcw aria-hidden className="size-4" />}
              onClick={() => {
                setDoes(factory.does);
                setAvoid(factory.avoid);
                setModel(null);
                if (!base) setLevel(defaultLevel(agent));
              }}
            >
              {g.restore}
            </Button>
          ) : null}
          <CancelButton />
          <Button type="submit" form={`${id}-form`} variant="primary" busy={busy}>
            {g.save}
          </Button>
        </>
      }
    >
      <form id={`${id}-form`} onSubmit={(event) => void save(event)} className="flex flex-col gap-5">
        {base ? null : <AgentModelPicker agent={agent} value={model} onChange={setModel} level={level} onLevel={setLevel} />}
        <div className="grid gap-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <p className="text-sm text-muted-foreground">{base ? g.baseIntro : g.agentIntro}</p>
            <Field label={g.does} htmlFor={`${id}-does`} hint={g.rules(rulesOf(does).length)}>
              <TextArea id={`${id}-does`} data-autofocus value={does} maxLength={GUIDE_MAX} rows={6} onChange={(event) => setDoes(event.target.value)} />
            </Field>
            <Field label={g.avoid} htmlFor={`${id}-avoid`} hint={g.rules(rulesOf(avoid).length)}>
              <TextArea id={`${id}-avoid`} value={avoid} maxLength={GUIDE_MAX} rows={5} onChange={(event) => setAvoid(event.target.value)} />
            </Field>
          </div>
          <aside className="flex min-w-0 flex-col gap-4 rounded-md border border-border bg-muted/40 p-4" aria-label={g.preview}>
            <h3 className="flex items-center gap-2 font-semibold">
              {g.preview}
              {isCustomGuide(settings, base ? undefined : agent) ? <Pill tone="info">{g.custom}</Pill> : null}
            </h3>
            {base ? null : <Rules title={g.fromBase} does={rulesOf(shared.does)} avoid={rulesOf(shared.avoid)} muted />}
            <Rules title={base ? g.baseButton : name} does={rulesOf(does)} avoid={rulesOf(avoid)} />
            <p className="mt-auto text-caption text-muted-foreground">{g.locks}</p>
          </aside>
        </div>
      </form>
    </Modal>
  );
}
