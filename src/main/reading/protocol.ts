/**
 * O que o app e o processo à parte da leitura dizem um ao outro.
 *
 * O processo roda a voz neural (Piper, pelo sherpa-onnx) longe da janela: o
 * texto entra, o som volta como números na memória. Nada vai para o disco nem
 * para a rede.
 */

export type ReadingRequest =
  | { kind: 'hello' }
  /** `speed` 1 é o normal; mais que 1, mais rápido. */
  | { kind: 'say'; text: string; speed: number };

/** Por que um pedido falhou, em poucas palavras. */
export type ReadingProblem =
  /** O arquivo nativo do motor não carregou: falta, ou o antivírus o bloqueou. */
  | 'missing-runtime'
  /** Os arquivos da voz faltam ou não abriram. */
  | 'bad-voice'
  /** O processo parou sozinho. */
  | 'crashed'
  /** Demorou demais e foi parado. */
  | 'timeout'
  /** O app o parou. */
  | 'stopped';

export interface ReadingHello {
  engine: string;
}

export interface SaidReply {
  samples: Float32Array;
  sampleRate: number;
  /** Quanto tempo levou para gerar o som, em segundos. */
  seconds: number;
}

export type ReadingResultOf<R extends ReadingRequest> = R extends { kind: 'hello' } ? ReadingHello : SaidReply;

export type ReadingEnvelope = { id: number } & ReadingRequest;
