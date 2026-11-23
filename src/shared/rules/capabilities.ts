import type { Snapshot } from '../api';
import type { ConnectionId } from '../domain';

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
