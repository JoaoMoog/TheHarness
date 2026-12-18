import { Cpu, GitBranch, Layers, Send, ShieldCheck, Users } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AgentModelChoice } from '@shared/domain/model';
import { LANE_STATIONS, STATION_MASCOT, canJoinLane, laneDefaultModel, laneSlots } from '@shared/domain/ai/esteira';
import { effortFor, modelKey } from '@shared/domain/ai/agent-models';
import { Button, Modal, Select, closeDialogThen } from '@/components/kit';
import { Mascot } from '@/components/mascot';
import { choiceLabel } from '@/components/agent-model';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "Pôr na esteira": as tarefas escolhidas, de onde partem (produção) e o
 * modelo de planejar e codificar. Um modal, sem tela nova. Começar não envia
 * nada: o código fica neste computador até o ok de cada pista.
 */

const e = t.esteira;

export function EsteiraStartDialog({ taskIds }: { taskIds: string[] }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const tasks = snapshot.tasks.filter((task) => taskIds.includes(task.id) && canJoinLane(task));
  const catalog = snapshot.settings.modelCatalogs?.copilot;
  const fallback = laneDefaultModel(snapshot.settings);
  const [choice, setChoice] = useState<AgentModelChoice | undefined>(fallback);
  const [busy, setBusy] = useState(false);
  const blocked = tasks
    .map((task) => snapshot.systems.find((system) => system.id === task.systemId))
    .filter((system, index, all) => system && !system.aiAllowed && all.indexOf(system) === index);
  const slots = laneSlots(snapshot.settings);
  const models = catalog?.models.filter((model) => !model.disabled) ?? [];

  function pick(key: string): void {
    const model = models.find((candidate) => modelKey(candidate) === key);
    if (!model) return setChoice(fallback);
    const effort = effortFor(model, 'high') ?? model.defaultEffort;
    setChoice({ model: model.id, ...(model.tier ? { tier: model.tier } : {}), ...(effort ? { effort } : {}) });
  }

  async function start(element: HTMLElement): Promise<void> {
    setBusy(true);
    try {
      await api.startLanes({ taskIds: tasks.map((task) => task.id), ...(choice ? { model: choice } : {}) });
      notify(e.dialog.started(tasks.length));
      closeDialogThen(element, () => undefined);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={e.dialog.title(tasks.length)}
      kind="agent"
      onClose={close}
      width="lg"
      footer={
        <Button variant="primary" busy={busy} disabled={tasks.length === 0} icon={<Layers aria-hidden className="size-4" />} onClick={(event) => void start(event.currentTarget)} data-esteira-start>
          {e.dialog.start}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {/* O caminho, em bonequinhos: quem trabalha em cada estação. */}
        <ol aria-label={e.title} className="grid grid-cols-3 items-end gap-x-1 gap-y-3 sm:grid-cols-6 rounded-md border border-border bg-muted/40 px-3 py-3">
          {LANE_STATIONS.map((station, index) => (
            <li key={station} className="flex min-w-0 flex-col items-center gap-1 text-center text-[0.6875rem] leading-tight">
              <Mascot id={STATION_MASCOT[station]} mood={index < 2 ? 'working' : station === 'send' ? 'waiting' : 'idle'} size="sm" />
              <span className={station === 'send' ? 'font-semibold text-warning' : 'text-muted-foreground'}>{e.stations[station]}</span>
            </li>
          ))}
        </ol>
        <p className="flex items-start gap-2 text-sm">
          <Send aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          {e.dialog.steps}
        </p>

        <ul aria-label={e.pick.chosen(tasks.length)} className="flex flex-wrap gap-1.5">
          {tasks.map((task) => (
            <li key={task.id} title={task.title} className="max-w-full truncate rounded-full border border-border bg-card px-2.5 py-1 text-caption">
              {task.cardId === undefined ? null : <span className="text-muted-foreground tabular-nums">#{task.cardId} </span>}
              {task.title}
            </li>
          ))}
        </ul>

        <div className="grid gap-3 sm:grid-cols-2">
          <p className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
            <GitBranch aria-hidden className="size-4 text-muted-foreground" />
            {e.base}
          </p>
          <p className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
            <Users aria-hidden className="size-4 text-muted-foreground" />
            {e.dialog.together(slots)}
          </p>
        </div>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <Cpu aria-hidden className="size-4 text-kind-agent" />
            {e.model}
          </span>
          {models.length > 0 ? (
            <Select value={choice ? modelKey(choice) : ''} onChange={(event) => pick(event.target.value)} data-esteira-model>
              {models.map((model) => (
                <option key={modelKey(model)} value={modelKey(model)}>
                  {fallback && modelKey(fallback) === modelKey(model) ? e.modelDefault(model.name) : model.name}
                </option>
              ))}
            </Select>
          ) : null}
          <span className="text-caption text-muted-foreground">{choice && catalog ? `${choiceLabel(catalog, choice)} · ${e.modelHint}` : e.modelHint}</span>
        </label>

        {!snapshot.features.ai ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{e.dialog.noAi}</p> : null}
        {blocked.map((system) => (
          <p key={system!.id} className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">
            {e.dialog.notAllowed(system!.name)}
          </p>
        ))}
        <p className="flex items-start gap-2 text-caption text-muted-foreground">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
          {e.stationHint.send}
        </p>
      </div>
    </Modal>
  );
}
