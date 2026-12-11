import { Cpu, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AgentId, AgentModelChoice, AiModelCatalog, AiModelInfo, AiProviderId } from '@shared/domain/model';
import { activeAi, aiTarget, modelFor } from '@shared/domain/ai/ai-provider';
import { AGENT_WEIGHT, agentModelOf, listedModel, modelKey, suggestedModel } from '@shared/domain/ai/agent-models';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Field, Panel, Pill, Select } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O modelo de IA de cada agente, na tela Agentes: o painel com a lista que
 * veio do provedor (e o "Atualizar lista"), a linha do modelo em cada agente
 * e a escolha dentro do "Editar" do agente.
 */

const m = t.models;

/** O nome de um modelo da lista com o raciocínio: "Claude Opus 5.5 · raciocínio alto". */
export function choiceLabel(catalog: AiModelCatalog | undefined, choice: AgentModelChoice): string {
  const listed = listedModel(catalog, choice);
  return m.label(listed?.name ?? (choice.tier ? `${choice.model} ${choice.tier}` : choice.model), choice.effort);
}

/** O que a lista diz do preço de um modelo, numa frase curta. */
function priceOf(model: AiModelInfo): string | undefined {
  if (model.router) return m.router;
  if (model.dollars) return m.dollars(model.dollars.input, model.dollars.output);
  if (typeof model.multiplier === 'number') return m.multiplier(model.multiplier);
  return model.price ? m.price[model.price] : undefined;
}

/** A IA dos modelos: a em uso, ou a escolhida mesmo sem estar conectada. */
function useProvider(): {
  provider: AiProviderId;
  connected: boolean;
  catalog: AiModelCatalog | undefined;
} {
  const { snapshot } = useApp();
  const provider = aiTarget(snapshot);
  return {
    provider,
    connected: activeAi(snapshot) !== null,
    catalog: snapshot.settings.modelCatalogs?.[provider],
  };
}

export function ModelsPanel(): ReactNode {
  const { api, notify, now } = useApp();
  const { provider, connected, catalog } = useProvider();
  const [busy, setBusy] = useState(false);
  const name = m.provider[provider];

  async function refresh(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshAiModels(provider);
      notify(m.refreshed);
    } catch {
      notify(m.refreshFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5" aria-label={m.panelTitle}>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
        <Cpu aria-hidden className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1">
        <h2 className="text-base font-semibold">{m.panelTitle}</h2>
        <p className="text-sm text-muted-foreground">{m.panelIntro}</p>
        <p className="text-caption">
          {!connected ? m.noAi : catalog ? m.listFrom(name, catalog.models.filter((model) => !model.disabled).length, timeAgo(catalog.fetchedAt, now)) : m.noList(name)}
        </p>
      </div>
      {connected ? (
        <Button size="sm" icon={<RefreshCw aria-hidden className="size-4" />} busy={busy} onClick={() => void refresh()}>
          {busy ? m.refreshing : m.refresh}
        </Button>
      ) : null}
    </Panel>
  );
}

/** A linha do modelo no cartão de um agente. */
export function AgentModelLine({ agent }: { agent: AgentId }): ReactNode {
  const { snapshot } = useApp();
  const { provider, catalog } = useProvider();
  const chosen = agentModelOf(snapshot.settings, provider, agent);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption" data-testid={`agent-model-${agent}`}>
      <Cpu aria-hidden className="size-3.5 text-muted-foreground" />
      <span className="text-muted-foreground">{m.model}:</span>
      <span className="font-medium">{chosen ? choiceLabel(catalog, chosen.choice) : m.adminModel(modelFor(snapshot))}</span>
      {chosen ? <Pill tone={chosen.source === 'mine' ? 'info' : 'neutral'}>{chosen.source === 'mine' ? m.mine : m.suggested}</Pill> : null}
    </p>
  );
}

/** O valor do campo "Modelo": vazio é o sugerido. */
const SUGGESTED = '';

/** A escolha dentro do "Editar" do agente. `value` nulo: o sugerido. */
export function AgentModelPicker({
  agent,
  value,
  onChange,
}: {
  agent: AgentId;
  value: AgentModelChoice | null;
  onChange: (next: AgentModelChoice | null) => void;
}): ReactNode {
  const { provider, catalog } = useProvider();
  const suggested = suggestedModel(catalog, AGENT_WEIGHT[agent]);
  const weight = m.weight[AGENT_WEIGHT[agent]];
  if (!catalog || !suggested) {
    return (
      <section className="flex flex-col gap-1 rounded-md border border-border p-4" aria-label={m.section}>
        <h3 className="font-semibold">{m.section}</h3>
        <p className="text-sm text-muted-foreground">{m.noListHere}</p>
      </section>
    );
  }
  const current = value ?? suggested;
  const model = listedModel(catalog, current);
  const efforts = model?.efforts ?? [];
  const selectable = catalog.models;
  const pick = (key: string): void => {
    if (key === SUGGESTED) return onChange(null);
    const next = selectable.find((candidate) => modelKey(candidate) === key);
    if (!next) return;
    const effort = next.efforts?.includes(current.effort ?? '') ? current.effort : next.defaultEffort;
    onChange({
      model: next.id,
      ...(next.tier ? { tier: next.tier } : {}),
      ...(effort ? { effort } : {}),
    });
  };
  return (
    <section className="flex flex-col gap-3 rounded-md border border-border p-4" aria-label={m.section}>
      <div>
        <h3 className="font-semibold">
          {m.section} <span className="text-caption font-normal text-muted-foreground">· {m.provider[provider]}</span>
        </h3>
        <p className="text-sm text-muted-foreground">{m.sectionIntro(weight)}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Field label={m.model} htmlFor={`model-${agent}`} hint={model ? priceOf(model) : undefined}>
          <Select id={`model-${agent}`} value={value ? modelKey(value) : SUGGESTED} onChange={(event) => pick(event.target.value)}>
            <option value={SUGGESTED}>{m.useSuggested(choiceLabel(catalog, suggested))}</option>
            {selectable.map((candidate) => (
              <option key={modelKey(candidate)} value={modelKey(candidate)} disabled={candidate.disabled}>
                {candidate.name}
                {candidate.disabled ? ` (${m.disabled})` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={m.reasoning} htmlFor={`effort-${agent}`} hint={efforts.length === 0 ? (model?.router ? m.reasoningRouter : m.reasoningNone) : undefined}>
          <Select
            id={`effort-${agent}`}
            value={current.effort ?? ''}
            disabled={efforts.length === 0}
            onChange={(event) => {
              const { effort: _old, ...rest } = current;
              onChange({
                ...rest,
                ...(event.target.value ? { effort: event.target.value } : {}),
              });
            }}
          >
            <option value="">{m.reasoningDefault}</option>
            {efforts.map((effort) => (
              <option key={effort} value={effort}>
                {m.effort(effort)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </section>
  );
}
