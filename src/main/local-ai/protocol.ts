/**
 * What the app and the local AI's own process say to each other.
 *
 * The process runs the model (node-llama-cpp, which is llama.cpp) away from the
 * window: at the lowest priority, with half the cores, and only while it is
 * needed. Stopping it is how its memory comes back, and how a long answer is
 * cut short when the person comes back to the computer.
 */

/** The two models this process runs: one finds notes by meaning, the other judges pairs of notes for the gardener. The voice has a process of its own (../voice). */
export type LlamaPurpose = 'search' | 'gardener';

/**
 * A JSON schema in the subset the engine turns into a grammar, so the answer
 * always has this shape: `enum`, `const`, `oneOf`, string `minLength`/`maxLength`,
 * list `minItems`/`maxItems`. Every property is always written (`required` is
 * not read), and the model never sees the `description`s.
 */
export type AnswerSchema = Record<string, unknown>;

export type LocalAiRequest =
  | { kind: 'hello' }
  | { kind: 'load'; purpose: LlamaPurpose; modelPath: string; contextSize: number }
  | { kind: 'unload'; purpose: LlamaPurpose }
  | { kind: 'embed'; texts: string[] }
  | { kind: 'ask'; system: string; prompt: string; schema: AnswerSchema; maxTokens: number };

/** Why a request failed, in a few words the app can turn into plain words for the person. */
export type LocalAiProblem =
  /** The engine's own files did not load: missing, blocked by the antivirus, or the C++ runtime is missing. */
  | 'missing-runtime'
  /** Not enough memory for the model. */
  | 'no-memory'
  /** The model file is missing or is not a model the engine can read. */
  | 'bad-file'
  /** A question for a model that is not loaded. */
  | 'not-loaded'
  /** The process stopped on its own. */
  | 'crashed'
  /** The process took too long and was stopped. */
  | 'timeout'
  /** The app stopped it: the person came back, or the work was cancelled. */
  | 'stopped';

export interface LocalAiHello {
  /** The node-llama-cpp version. */
  engine: string;
  /** How many cores it may use. */
  threads: number;
  /** Where the engine's own files were loaded from: its native part and the C++ runtime next to it. */
  loadedFrom: string[];
}

export interface Loaded {
  purpose: LlamaPurpose;
  /** How long loading took. */
  seconds: number;
  contextSize: number;
}

export interface Embedded {
  /** One vector per text, in the same order, each of length 1. */
  vectors: number[][];
}

export interface Answered {
  /** The answer, already read as JSON and checked against the schema. */
  answer: unknown;
  /** How many pieces of text (tokens) the answer took, and how long. */
  tokens: number;
  seconds: number;
}

export type ResultOf<R extends LocalAiRequest> = R extends { kind: 'hello' }
  ? LocalAiHello
  : R extends { kind: 'load' }
    ? Loaded
    : R extends { kind: 'embed' }
      ? Embedded
      : R extends { kind: 'ask' }
        ? Answered
        : null;

/** A request on its way to the process, with the number its reply will carry. */
export type Envelope = { id: number } & LocalAiRequest;

export type Reply = { id: number; ok: true; result: unknown } | { id: number; ok: false; problem: LocalAiProblem; detail?: string };

export function isReply(message: unknown): message is Reply {
  if (typeof message !== 'object' || message === null) return false;
  const reply = message as Record<string, unknown>;
  return typeof reply['id'] === 'number' && typeof reply['ok'] === 'boolean';
}
