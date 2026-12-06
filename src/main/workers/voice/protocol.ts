/**
 * O que o app e o processo à parte da voz dizem um ao outro.
 *
 * O processo roda o modelo de voz (whisper.cpp) longe da janela, com alguns
 * núcleos e só enquanto uma conversa precisa dele. O som chega como números na
 * memória e volta como texto: ele nunca é escrito no disco.
 */

export type VoiceRequest =
  | { kind: 'hello' }
  | { kind: 'load'; modelPath: string }
  | { kind: 'transcribe'; samples: Float32Array; language: 'pt'; threads: number }
  | { kind: 'unload' };

/** Por que um pedido falhou, em poucas palavras que o app transforma em palavras simples para a pessoa. */
export type VoiceProblem =
  /** O arquivo nativo do motor não carregou: falta, o antivírus o bloqueou, ou ele não roda neste processador. */
  | 'missing-runtime'
  /** Não há memória suficiente para o modelo. */
  | 'no-memory'
  /** O arquivo de modelo falta ou não é um modelo de voz. */
  | 'bad-file'
  /** Som para um modelo que não está carregado. */
  | 'not-loaded'
  /** O som não é algo que o modelo consiga ouvir (longo demais, quebrado). */
  | 'bad-audio'
  /** O processo parou sozinho. */
  | 'crashed'
  /** Demorou demais e foi parado. */
  | 'timeout'
  /** O app o parou: o trabalho foi cancelado. */
  | 'stopped';

export interface VoiceHello {
  /** Qual motor: "whisper.cpp". */
  engine: string;
  /** De onde o arquivo nativo do motor foi carregado. */
  loadedFrom: string[];
}

export interface VoiceLoadedReply {
  /** Quanto tempo levou para carregar, em segundos. */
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

/** Um pedido a caminho do processo, com o número que a resposta dele vai levar. */
export type VoiceEnvelope = { id: number } & VoiceRequest;

export type VoiceReply = { id: number; ok: true; result: unknown } | { id: number; ok: false; problem: VoiceProblem; detail?: string };
