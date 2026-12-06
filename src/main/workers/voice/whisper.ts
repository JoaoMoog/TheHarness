import { createRequire } from 'node:module';
import { SAMPLE_RATE } from '@shared/domain/checkin/voice';
import type { TranscribeOptions, Transcribed, VoiceEngine, VoiceLoaded } from './engine';

/**
 * O modelo de voz pelo whisper.cpp, só pela parte nativa do pacote
 * nodejs-whisper (MIT) e nada mais: o som entra como números, da memória, e
 * nunca toca no disco.
 */

/** O contrato da parte nativa (o native/addon.cpp do nodejs-whisper, apiVersion 2). */
interface NativeSegment {
  text: string;
}

interface NativeContext {
  transcribe(audio: Float32Array, options: Record<string, unknown>, onSegment: (segment: NativeSegment) => void): { segments: NativeSegment[]; systeminfo?: string };
  close(): void;
}

interface NativeAddon {
  /** 2 nos builds das fontes atuais do pacote; falta nos arquivos pré-compilados de Windows e Linux da 0.4.1, mais antigos. */
  apiVersion?: number;
  Context?: new (modelPath: string, useGpu: boolean) => NativeContext;
}

export function openWhisper(addonPath: string): VoiceEngine {
  const addon = createRequire(import.meta.url)(addonPath) as NativeAddon;
  // Só se usa o que os dois builds têm: o contexto, e transcrever um Float32Array.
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
      // Só no processador: os notebooks do banco não têm placa de vídeo com que contar.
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
