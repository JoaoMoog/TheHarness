import { createRequire } from 'node:module';
import { SAMPLE_RATE } from '@shared/rules/voice';
import type { TranscribeOptions, Transcribed, VoiceEngine, VoiceLoaded } from './engine';

/**
 * The speech model through whisper.cpp, by the native part of the
 * nodejs-whisper package (MIT) and nothing else: the sound goes in as
 * numbers, from memory, and never touches the disk.
 */

/** The native part's contract (nodejs-whisper's native/addon.cpp, apiVersion 2). */
interface NativeSegment {
  text: string;
}

interface NativeContext {
  transcribe(audio: Float32Array, options: Record<string, unknown>, onSegment: (segment: NativeSegment) => void): { segments: NativeSegment[]; systeminfo?: string };
  close(): void;
}

interface NativeAddon {
  /** 2 in builds from the package's current sources; missing in the prebuilt Windows and Linux files of 0.4.1, which are older. */
  apiVersion?: number;
  Context?: new (modelPath: string, useGpu: boolean) => NativeContext;
}

export function openWhisper(addonPath: string): VoiceEngine {
  const addon = createRequire(import.meta.url)(addonPath) as NativeAddon;
  // Only what both builds have is used: the context, and transcribing a Float32Array.
  if (typeof addon.Context !== 'function' || (addon.apiVersion !== undefined && addon.apiVersion !== 2)) {
    throw new Error(`The speech engine is a version this app does not know (${String(addon.apiVersion)}).`);
  }
  const Context = addon.Context;
  let context: NativeContext | null = null;

  return {
    name: 'whisper.cpp',

    load(modelPath): VoiceLoaded {
      const started = performance.now();
      context?.close();
      context = null;
      // On the processor only: the bank's laptops have no graphics card to count on.
      context = new Context(modelPath, false);
      return { seconds: (performance.now() - started) / 1000 };
    },

    transcribe(samples, options: TranscribeOptions): Transcribed {
      if (!context) throw new Error('No speech model is loaded.');
      const started = performance.now();
      const result = context.transcribe(samples, { language: options.language, threads: options.threads }, () => undefined);
      return {
        text: result.segments
          .map((segment) => segment.text)
          .join('')
          .trim(),
        seconds: (performance.now() - started) / 1000,
        audioSeconds: samples.length / SAMPLE_RATE,
        ...(result.systeminfo ? { systemInfo: result.systeminfo } : {}),
      };
    },

    unload() {
      context?.close();
      context = null;
    },
  };
}
