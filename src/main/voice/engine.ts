/**
 * What the voice's process does with the speech model: load it, turn sound
 * into text, let it go. One implementation (whisper.cpp, in whisper.ts); the
 * tests use a stand-in.
 */

export interface VoiceLoaded {
  /** How long loading took, in seconds. */
  seconds: number;
}

export interface Transcribed {
  text: string;
  /** How long turning the sound into text took, in seconds. */
  seconds: number;
  /** How long the sound was, in seconds. */
  audioSeconds: number;
  /** What the engine says about the processor (AVX2 and the like), for the diagnostics. */
  systemInfo?: string;
}

export interface TranscribeOptions {
  language: 'pt';
  threads: number;
}

export interface VoiceEngine {
  /** Which engine this is. */
  readonly name: string;
  load(modelPath: string): VoiceLoaded;
  /** Synchronous: it holds the process until done, so it runs in a process of its own. */
  transcribe(samples: Float32Array, options: TranscribeOptions): Transcribed;
  unload(): void;
}
