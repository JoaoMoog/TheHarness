import type { Connection, ConnectionId, TaskStage } from '../domain';
import type { ScreenId } from '../routes';

/**
 * What the app can do right now. A feature is on only when it works for real:
 * what it needs is connected, and this version of the app knows how to do it.
 * The screens ask here before offering anything, so nothing is shown that
 * cannot work. With nothing connected the app is still useful: requests,
 * follow-ups, simple tasks and "where I stopped" need only this computer.
 *
 * Whoever answers the screens publishes these in the snapshot: the sample
 * turns everything on (it shows the whole design), the real app only what it
 * has.
 */
export interface Features {
  /** Azure DevOps is connected: its projects, boards and repositories are known. */
  azure: boolean;
  /** Tasks follow cards in Azure Boards: number, state and a link to open it. */
  cards: boolean;
  /** "Virar tarefa" creates the card in Azure. */
  cardsCreate: boolean;
  /** Starting, finishing or moving a task moves its card in Azure. Without it, a task with a card follows Azure. */
  cardsMove: boolean;
  /** The repositories are on this computer and linked to Azure's. */
  repos: boolean;
  /** Each task gets its branch and its folder, and opens in the editor. */
  branches: boolean;
  /** Pull Requests, pipelines and the way up to production. */
  pipelines: boolean;
  /** GitHub Copilot is connected. */
  ai: boolean;
  /** "Pré-validar com IA": the AI reads the task's repositories and says what it found. */
  prevalidate: boolean;
  /** The second brain: what the person taught the AI. */
  brain: boolean;
  /** The organizer fills the card in from a loose request. */
  organize: boolean;
  /** The code reviewer, on the task's screen. */
  review: boolean;
  /** The writer: the client's test script and messages. */
  writer: boolean;
  /** The agents' own screen. */
  agents: boolean;
  /** The person's meetings, from the Microsoft 365 calendar: free time, and the task paused while in one. */
  calendar: boolean;
}

export type FeatureId = keyof Features;

/** What each feature needs connected. */
const NEEDS: Record<FeatureId, readonly ConnectionId[]> = {
  azure: ['azure'],
  cards: ['azure'],
  cardsCreate: ['azure'],
  cardsMove: ['azure'],
  repos: ['folders'],
  branches: ['folders'],
  pipelines: ['azure'],
  ai: ['copilot'],
  prevalidate: ['copilot', 'folders'],
  brain: ['copilot'],
  organize: ['copilot'],
  review: ['copilot', 'folders'],
  writer: ['copilot'],
  agents: ['copilot'],
  calendar: ['calendar'],
};

const FEATURE_IDS = Object.keys(NEEDS) as FeatureId[];

const every = (on: boolean): Features =>
  Object.fromEntries(FEATURE_IDS.map((id) => [id, on])) as unknown as Features;

/** Everything on: the sample, which shows the whole design. */
export const ALL_FEATURES: Features = every(true);

/** Everything off: nothing connected. */
export const NO_FEATURES: Features = every(false);

/**
 * What this version of the app really does, once its connection is there.
 * A feature joins this list in the same change that makes it work.
 */
export const IMPLEMENTED: Readonly<Record<FeatureId, boolean>> = {
  ...every(false),
  // 0.4.0: connecting for real. Azure is read only; the AI is signed in and tested.
  azure: true,
  repos: true,
  ai: true,
  // 0.5.0: the AI reads requests and drafts the task, and reads the task's code, only reading; corrections become notes.
  organize: true,
  prevalidate: true,
  brain: true,
  // 0.6.0: the person's cards come in from Azure; a task's card is created with one click.
  cards: true,
  cardsCreate: true,
  // 0.7.0: starting a task moves its card to "in progress"; concluding, with one click, to resolved.
  cardsMove: true,
  // 0.8.0: the Microsoft 365 calendar, only read: meetings pause the task, and the free time shapes the suggestion.
  calendar: true,
};

/** The features that are on, given the connections and what is implemented. */
export function featuresOf(
  connections: readonly Pick<Connection, 'id' | 'status'>[],
  implemented: Readonly<Record<FeatureId, boolean>> = IMPLEMENTED,
): Features {
  const connected = (id: ConnectionId): boolean =>
    connections.some((connection) => connection.id === id && connection.status === 'connected');
  return Object.fromEntries(
    FEATURE_IDS.map((id) => [id, implemented[id] && NEEDS[id].every(connected)]),
  ) as unknown as Features;
}

/** Screens that only make sense with some feature on. Every other screen is always there. */
const SCREEN_NEEDS: Partial<Record<ScreenId, FeatureId>> = {
  promotions: 'pipelines',
  pipelines: 'pipelines',
  agents: 'agents',
  brain: 'brain',
};

/** Whether a screen has anything to show right now. */
export function isScreenAvailable(screen: ScreenId, features: Features): boolean {
  const need = SCREEN_NEEDS[screen];
  return need === undefined || features[need];
}

/**
 * The columns a task goes through. Homologation and "ready for production"
 * are places on the way up, which only exists with pipelines; without them a
 * task is to do, being done, or done.
 */
export function boardStages(features: Pick<Features, 'pipelines'>): Array<Exclude<TaskStage, 'done'>> {
  return features.pipelines ? ['todo', 'doing', 'homologation', 'ready'] : ['todo', 'doing'];
}
