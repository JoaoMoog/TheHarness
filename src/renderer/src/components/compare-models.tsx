import { Scale } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ModelComparison, ModelComparisonSide } from '@shared/contracts/api';
import type { AgentId, AgentModelChoice } from '@shared/domain/model';
import { aiTarget, modelFor } from '@shared/domain/ai/ai-provider';
import { modelKey, modelSpec, readModelSpec, withAgentModel } from '@shared/domain/ai/agent-models';
import { Button, CancelButton, Field, Modal, Pill, Select } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { choiceLabel } from '@/components/agent-model';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { usd } from '@shared/presentation/textos-costs';

const c = t.dezembro.compare;

/** Os agentes que leem o código de um card: só eles dá para comparar lendo o mesmo card. */
export const COMPARABLE: ReadonlySet<AgentId> = new Set<AgentId>(['prevalidator', 'reproducer', 'fixer', 'code-reviewer', 'tester']);

/** O botão do cartão do agente. */
export function CompareButton({ agent }: { agent: AgentId }): ReactNode {
  const { snapshot, open } = useApp();
  if (!COMPARABLE.has(agent) || !snapshot.settings.modelCatalogs?.copilot?.models.length) return null;
  return (
    <Button size="sm" variant="ghost" icon={<Scale aria-hidden className="size-4" />} aria-label={`${c.open}: ${t.agents.names[agent]}`} onClick={() => open({ kind: 'compare-models', agent })}>
      {c.open}
    </Button>
  );
}

const scoreTone = (score: number | undefined): Tone => (score === undefined ? 'neutral' : score >= 8 ? 'ok' : score >= 5 ? 'warn' : 'danger');

function Side({ side, title, catalogLabel }: { side: ModelComparisonSide; title: string; catalogLabel: string }): ReactNode {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-md border border-border p-3" aria-label={`${title}: ${catalogLabel}`}>
      <h3 className="flex min-w-0 flex-col">
        <span className="text-caption text-muted-foreground">{title}</span>
        <span className="truncate font-semibold">{catalogLabel}</span>
      </h3>
      {side.status === 'failed' ? (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-sm">{side.problem ?? c.failed}</p>
      ) : (
        <>
          <p className="text-sm">{side.said}</p>
          <div className="flex flex-wrap gap-1.5">
            <Pill tone={scoreTone(side.score)}>{side.score === undefined ? c.noScore : c.score(side.score.toFixed(1).replace('.', ','))}</Pill>
            <Pill tone="info">{usd(side.credits / 100)}</Pill>
            <Pill tone="neutral">{c.took(side.seconds)}</Pill>
          </div>
          {side.why ? (
            <p className="text-caption text-muted-foreground">
              <span className="font-medium">{c.judgeWhy}: </span>
              {side.why}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * "Comparar com outro modelo" (ideia 2): escolhe o card e o outro modelo; os
 * dois leem o mesmo card, só lendo; "Usar este neste agente" troca o modelo.
 */
export function CompareModelsDialog({ agent, taskId: firstTask }: { agent: AgentId; taskId?: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const provider = aiTarget(snapshot);
  const catalog = snapshot.settings.modelCatalogs?.[provider];
  const current = modelFor(snapshot, agent);
  const currentChoice = readModelSpec(current);
  const tasks = useMemo(
    () =>
      snapshot.tasks
        .filter((task) => task.stage !== 'done' && snapshot.systems.some((system) => system.id === task.systemId && system.aiAllowed && system.repositoryIds.some((id) => snapshot.repositories.some((each) => each.id === id && each.localPath))))
        .slice(0, 50),
    [snapshot],
  );
  const models = (catalog?.models ?? []).filter((model) => !model.disabled && !model.router && modelKey(model) !== modelKey(currentChoice));
  const [taskId, setTaskId] = useState(firstTask ?? tasks[0]?.id ?? '');
  const [otherKey, setOtherKey] = useState(models[0] ? modelKey(models[0]) : '');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ModelComparison | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const otherModel = models.find((model) => modelKey(model) === otherKey);
  const otherChoice: AgentModelChoice | null = otherModel ? { model: otherModel.id, ...(otherModel.tier ? { tier: otherModel.tier } : {}), ...(otherModel.defaultEffort ? { effort: otherModel.defaultEffort } : {}) } : null;
  const name = t.agents.names[agent];

  async function run(): Promise<void> {
    if (!otherChoice || !taskId) return;
    setRunning(true);
    setProblem(null);
    setResult(null);
    try {
      setResult(await api.compareModels({ agent, taskId, other: modelSpec(otherChoice) }));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(false);
    }
  }

  async function use(): Promise<void> {
    if (!otherChoice) return;
    await api.saveSettings({ agentModels: withAgentModel(snapshot.settings, provider, agent, otherChoice) });
    notify(c.used(choiceLabel(catalog, otherChoice), name));
    close();
  }

  const otherLabel = otherChoice ? choiceLabel(catalog, otherChoice) : '';
  return (
    <Modal
      title={c.title(name)}
      onClose={close}
      width="lg"
      kind="agent"
      footer={
        result ? (
          <>
            <Button variant="ghost" onClick={close}>
              {c.keep}
            </Button>
            <Button variant="primary" disabled={result.sides[1].status !== 'done'} onClick={() => void use()}>
              {c.use(otherLabel)}
            </Button>
          </>
        ) : (
          <>
            <CancelButton />
            <Button variant="primary" busy={running} disabled={running || !otherChoice || !taskId} onClick={() => void run()}>
              {c.run}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{c.intro}</p>
        {tasks.length === 0 ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm">{c.noCards}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={c.card} htmlFor={`${id}-card`}>
              <Select id={`${id}-card`} value={taskId} disabled={running} onChange={(event) => setTaskId(event.target.value)}>
                {tasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.cardId ? `${task.cardId} · ` : ''}
                    {task.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={c.other} htmlFor={`${id}-model`} hint={`${c.current}: ${choiceLabel(catalog, currentChoice)}`}>
              <Select id={`${id}-model`} value={otherKey} disabled={running} onChange={(event) => setOtherKey(event.target.value)}>
                {models.map((model) => (
                  <option key={modelKey(model)} value={modelKey(model)}>
                    {model.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <p className="text-caption text-muted-foreground">{c.readOnly}</p>
        {running ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Spinner />
            {c.running}
          </p>
        ) : null}
        {result ? (
          <div className="grid gap-3 sm:grid-cols-2" aria-live="polite">
            <Side side={result.sides[0]} title={c.current} catalogLabel={choiceLabel(catalog, currentChoice)} />
            <Side side={result.sides[1]} title={c.other} catalogLabel={otherLabel} />
          </div>
        ) : null}
        {problem ? (
          <p className="rounded-md bg-warning-soft px-3 py-2 text-sm" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
