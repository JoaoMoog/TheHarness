/**
 * O que o processo da voz faz com o modelo de voz: carregá-lo, transformar som
 * em texto, soltá-lo. Uma implementação (whisper.cpp, em whisper.ts); os testes
 * usam um motor de mentira.
 */

export interface VoiceLoaded {
  /** Quanto tempo levou para carregar, em segundos. */
  seconds: number;
}

export interface Transcribed {
  text: string;
  /** Quanto tempo levou para transformar o som em texto, em segundos. */
  seconds: number;
  /** Quanto tempo durava o som, em segundos. */
  audioSeconds: number;
  /** O que o motor diz sobre o processador (AVX2 e afins), para o diagnóstico. */
  systemInfo?: string;
}

export interface TranscribeOptions {
  language: 'pt';
  threads: number;
}

export interface VoiceEngine {
  /** Qual motor é este. */
  readonly name: string;
  load(modelPath: string): VoiceLoaded;
  /** Síncrono: segura o processo até terminar, por isso roda num processo à parte. */
  transcribe(samples: Float32Array, options: TranscribeOptions): Transcribed;
  unload(): void;
}
