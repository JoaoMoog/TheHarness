import type { Snapshot } from '../api';
import type { ConnectionId, TaskStage } from '../domain';
import type { ScreenId } from '../routes';

/**
 * What the app can do right now, given what is connected. The screens ask
 * here before offering something, so nothing is shown that cannot work.
 * With nothing connected the app is still useful: requests, follow-ups,
 * simple tasks and "where I stopped" need only this computer.
 */
export interface Capabilities {
  /** Azure Boards: a task has a card, and the card follows the task. */
  cards: boolean;
  /** The repositories on this computer: branches, the task's folder, opening the editor. */
  code: boolean;
  /** Pull Requests, pipelines and the way up to production. */
  pipelines: boolean;
  /** The agents: organizing a request, reviewing, writing to the client. */
  ai: boolean;
}

export function capabilitiesOf(snapshot: Pick<Snapshot, 'connections'>): Capabilities {
  const connected = (id: ConnectionId): boolean =>
    snapshot.connections.some((connection) => connection.id === id && connection.status === 'connected');
  const azure = connected('azure');
  return { cards: azure, code: connected('folders'), pipelines: azure, ai: connected('copilot') };
}

/** Screens that only make sense with something connected. Every other screen is always there. */
const NEEDS: Partial<Record<ScreenId, keyof Capabilities>> = {
  promotions: 'pipelines',
  pipelines: 'pipelines',
  agents: 'ai',
};

/** Whether a screen has anything to show right now. */
export function isScreenAvailable(screen: ScreenId, capabilities: Capabilities): boolean {
  const need = NEEDS[screen];
  return need === undefined || capabilities[need];
}

/**
 * The columns a task goes through. Homologation and "ready for production"
 * are places on the way up, which only exists with pipelines; without them a
 * task is to do, being done, or done.
 */
export function boardStages(capabilities: Capabilities): Array<Exclude<TaskStage, 'done'>> {
  return capabilities.pipelines ? ['todo', 'doing', 'homologation', 'ready'] : ['todo', 'doing'];
}
