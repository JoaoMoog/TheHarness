import { LocalAiClient } from './client';
import type { AnswerSchema } from './protocol';
import { forkLocalAi } from './utility';

/**
 * A verificação de partida da IA local, para o `--smoke`: o processo inicia e os
 * próprios arquivos do motor carregam, como empacotados. Com
 * HARNESS_LOCAL_AI_SELFTEST apontando para um arquivo de modelo (o minúsculo dos
 * testes), ela também responde uma pergunta em JSON e transforma um texto em
 * vetor.
 */

const SELFTEST_SCHEMA: AnswerSchema = {
  type: 'object',
  properties: { relation: { enum: ['same', 'refines', 'compatible', 'contradicts', 'unrelated'] } },
};

export interface LocalAiCheck {
  ok: boolean;
  engine?: string;
  /** De onde os arquivos nativos do motor foram carregados. */
  loadedFrom?: string[];
  selftest?: { answer: unknown; vector: number };
  problem?: string;
}

export async function checkLocalAi(): Promise<LocalAiCheck> {
  const output: string[] = [];
  const client = new LocalAiClient(() => forkLocalAi({ threads: 1, onOutput: (text) => output.push(text) }));
  try {
    const hello = await client.start();
    const check: LocalAiCheck = { ok: true, engine: hello.engine, loadedFrom: hello.loadedFrom };
    const model = process.env['HARNESS_LOCAL_AI_SELFTEST'];
    if (model) {
      await client.request({ kind: 'load', purpose: 'gardener', modelPath: model, contextSize: 1024 });
      const asked = await client.request({
        kind: 'ask',
        system: 'Responda só com o JSON pedido.',
        prompt: 'Nota A: a homologação cai às 22h. Nota B: a homologação para às 22h. Qual a relação?',
        schema: SELFTEST_SCHEMA,
        maxTokens: 64,
      });
      await client.request({ kind: 'load', purpose: 'search', modelPath: model, contextSize: 512 });
      const embedded = await client.request({ kind: 'embed', texts: ['Todo PDF do Portal é gerado no portal-api.'] });
      check.selftest = { answer: asked.answer, vector: embedded.vectors[0]?.length ?? 0 };
      check.ok = check.selftest.vector > 0;
    }
    return check;
  } catch (error) {
    return { ok: false, problem: [String((error as Error)?.message ?? error), ...output].join(' | ').slice(0, 1500) };
  } finally {
    client.stop();
  }
}
