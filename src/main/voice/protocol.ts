/**
 * What the app and the voice's own process say to each other.
 *
 * The process runs the speech model (whisper.cpp) away from the window, with
 * a few cores and only while a conversation needs it. The sound comes as
 * numbers in memory and goes back as text: it is never written to the disk.
 */

export type VoiceRequest =
  | { kind: 'hello' }
  | { kind: 'load'; modelPath: string }
  | { kind: 'transcribe'; samples: Float32Array; language: 'pt'; threads: number }
  | { kind: 'unload' };

/** Why a request failed, in a few words the app turns into plain words for the person. */
export type VoiceProblem =
  /** The engine's native file did not load: missing, blocked by the antivirus, or a processor it cannot run on. */
  | 'missing-runtime'
  /** Not enough memory for the model. */
  | 'no-memory'
  /** The model file is missing or is not a speech model. */
  | 'bad-file'
  /** Sound for a model that is not loaded. */
  | 'not-loaded'
  /** The sound is not something the model can hear (too long, broken). */
  | 'bad-audio'
  /** The process stopped on its own. */
  | 'crashed'
  /** It took too long and was stopped. */
  | 'timeout'
  /** The app stopped it: the work was cancelled. */
  | 'stopped';

export interface VoiceHello {
  /** Which engine: "whisper.cpp". */
  engine: string;
  /** Where the engine's native file was loaded from. */
  loadedFrom: string[];
}

export interface VoiceLoadedReply {
  /** How long loading took, in seconds. */
  seconds: number;
}

export interface TranscribedReply {
  text: string;
  seconds: number;
  audioSeconds: number;
  systemInfo?: string;
}

export type VoiceResultOf<R extends VoiceRequest> = R extends { kind: 'hello' }
  ? VoiceHello
  : R extends { kind: 'load' }
    ? VoiceLoadedReply
    : R extends { kind: 'transcribe' }
      ? TranscribedReply
      : null;

/** A request on its way to the process, with the number its reply will carry. */
export type VoiceEnvelope = { id: number } & VoiceRequest;

export type VoiceReply = { id: number; ok: true; result: unknown } | { id: number; ok: false; problem: VoiceProblem; detail?: string };
