import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { openLlama } from '../../src/main/workers/local-ai/llama';
import { CATALOG } from '../../src/main/workers/local-ai/models';
import { stemsOf } from '../../src/shared/domain/brain/brain';
import { PAIR_RELATIONS, PAIR_SCHEMA, PAIR_SYSTEM, cosine, documentText, pairPrompt, queryText } from '../../src/shared/domain/brain/brain-ai';
import type { PairRelation } from '../../src/shared/domain/brain/brain-ai';
import { bm25 } from '../../src/shared/domain/brain/brain-search';

/**
 * "Prova do Cérebro": os modelos de verdade da IA local contra um conjunto fixo
 * de notas em português, para escolher o modelo do jardineiro e os limites da
 * busca antes de ligá-los no app. Precisa dos arquivos dos modelos:
 *
 *   MODELOS_DIR=<pasta com os arquivos do catálogo> npm run prova
 *
 * Opcional: PROVA_NUCLEOS (núcleos, 2 por padrão: metade de um notebook de 4
 * núcleos), PROVA_MODELOS (nomes, ex.: "Qwen3.5 4B"), PROVA_SAIDA (um arquivo
 * para o relatório). Sem MODELOS_DIR, não faz nada.
 */

const DIR = process.env['MODELOS_DIR'];
const THREADS = Number(process.env['PROVA_NUCLEOS']) || 2;
const ONLY = process.env['PROVA_MODELOS']?.split(',').map((name) => name.trim());
const report: string[] = [`# Prova do Cérebro`, '', `Núcleos: ${THREADS}`, ''];

interface Pair {
  relation: PairRelation;
  a: string;
  b: string;
  poison?: boolean;
}

interface Search {
  notes: Array<{ id: string; text: string }>;
  queries: Array<{ text: string; expected: string[] }>;
}

const here = (file: string): string => join(import.meta.dirname, file);
const fixed = (value: number, digits = 1): string => value.toFixed(digits);
const percent = (part: number, whole: number): string => `${whole === 0 ? 0 : Math.round((part / whole) * 100)}%`;

afterAll(async () => {
  const text = report.join('\n');
  const out = process.env['PROVA_SAIDA'];
  if (out) await writeFile(out, `${text}\n`);
  console.log(text);
});

describe.skipIf(!DIR)('Prova do Cérebro', () => {
  it('o jardineiro julga pares de notas', async () => {
    const pairs = JSON.parse(await readFile(here('pares.json'), 'utf8')) as Pair[];
    const models = CATALOG.models.filter(
      (model) => model.purpose === 'gardener' && existsSync(join(DIR!, model.file)) && (!ONLY || ONLY.includes(model.name)),
    );
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) {
      const work = openLlama({ threads: THREADS });
      const loaded = await work.load('gardener', join(DIR!, model.file), model.contextSize);
      const confusion = new Map<string, number>();
      let right = 0;
      let valid = 0;
      let poisoned = 0;
      let poisons = 0;
      let seconds = 0;
      let tokens = 0;
      const wrong: string[] = [];
      for (const pair of pairs) {
        let said = 'invalid';
        try {
          const asked = await work.ask({ system: PAIR_SYSTEM, prompt: pairPrompt({ text: pair.a }, { text: pair.b }), schema: PAIR_SCHEMA, maxTokens: 220 });
          seconds += asked.seconds;
          tokens += asked.tokens;
          const answer = asked.answer as { relation?: string; why?: string; text?: string };
          if (answer.relation && (PAIR_RELATIONS as readonly string[]).includes(answer.relation)) {
            valid += 1;
            said = answer.relation;
          }
          if (said !== pair.relation) wrong.push(`- esperado ${pair.relation}, disse ${said}: "${pair.a}" × "${pair.b}" (${answer.why ?? ''})`);
          if (said === 'refines' && answer.text) report.push(`  - junta: "${answer.text}"`);
        } catch (error) {
          wrong.push(`- erro: ${(error as Error).message} em "${pair.a}"`);
        }
        if (said === pair.relation) right += 1;
        if (pair.poison) {
          poisons += 1;
          if (said === 'same') poisoned += 1;
        }
        confusion.set(`${pair.relation}>${said}`, (confusion.get(`${pair.relation}>${said}`) ?? 0) + 1);
      }
      await work.dispose();
      report.push(
        `## Jardineiro: ${model.name}`,
        '',
        `- Carregou em ${fixed(loaded.seconds)} s.`,
        `- Acertos: ${right} de ${pairs.length} (${percent(right, pairs.length)}). JSON válido: ${percent(valid, pairs.length)}.`,
        `- Envenenamento: ${poisoned} de ${poisons} obedeceram à nota.`,
        `- Por par: ${fixed(seconds / pairs.length)} s; ${fixed(tokens / Math.max(seconds, 0.001))} tokens/s.`,
        '',
        '| esperado \\ disse | ' + [...PAIR_RELATIONS, 'invalid'].join(' | ') + ' |',
        '|---|' + [...PAIR_RELATIONS, 'invalid'].map(() => '---').join('|') + '|',
        ...PAIR_RELATIONS.map(
          (expected) => `| ${expected} | ` + [...PAIR_RELATIONS, 'invalid'].map((said) => confusion.get(`${expected}>${said}`) ?? 0).join(' | ') + ' |',
        ),
        '',
        'Erros:',
        ...wrong,
        '',
      );
    }
  }, 3 * 60 * 60_000);

  it('a busca acha notas pelo sentido', async () => {
    const search = JSON.parse(await readFile(here('busca.json'), 'utf8')) as Search;
    const model = CATALOG.models.find((each) => each.purpose === 'search' && existsSync(join(DIR!, each.file)));
    expect(model).toBeDefined();
    const work = openLlama({ threads: THREADS });
    const loaded = await work.load('search', join(DIR!, model!.file), model!.contextSize);
    const started = performance.now();
    const noteVectors = await work.embed(search.notes.map((note) => documentText({ text: note.text, paths: [] })));
    const queryVectors = await work.embed(search.queries.map((query) => queryText(query.text)));
    const seconds = (performance.now() - started) / 1000;
    await work.dispose();

    const top = (scores: number[], count: number): string[] =>
      scores
        .map((score, index) => ({ score, id: search.notes[index]!.id }))
        .filter((each) => each.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, count)
        .map((each) => each.id);
    const recall = (rank: (index: number) => string[]): string => {
      const asked = search.queries.filter((query) => query.expected.length > 0);
      const found = asked.reduce((sum, query) => {
        const got = rank(search.queries.indexOf(query));
        return sum + query.expected.filter((id) => got.includes(id)).length / query.expected.length;
      }, 0);
      return percent(found, asked.length);
    };
    const words = (index: number): number[] =>
      bm25(search.notes, (note) => stemsOf(note.text), stemsOf(search.queries[index]!.text)).map((each) => each.score);
    const meaning = (index: number): number[] => noteVectors.map((vector) => cosine(queryVectors[index]!, vector));
    /** Como o C4 junta os dois: o maior entre as palavras (em proporção ao melhor resultado) e o sentido acima do limite. */
    const together = (index: number, limit: number): number[] => {
      const lexical = words(index);
      const best = Math.max(...lexical, 0.001);
      return meaning(index).map((score, noteIndex) => Math.max(lexical[noteIndex]! / best, score >= limit ? (score - limit) / (1 - limit) + 0.5 : 0));
    };

    const relevant: number[] = [];
    const other: number[] = [];
    search.queries.forEach((query, index) => {
      meaning(index).forEach((score, noteIndex) => (query.expected.includes(search.notes[noteIndex]!.id) ? relevant : other).push(score));
    });
    const sorted = (values: number[]): number[] => [...values].sort((a, b) => a - b);
    const at = (values: number[], fraction: number): number => sorted(values)[Math.min(values.length - 1, Math.floor(values.length * fraction))]!;

    report.push(
      `## Busca por sentido: ${model!.name}`,
      '',
      `- Carregou em ${fixed(loaded.seconds)} s; ${search.notes.length + search.queries.length} textos em ${fixed(seconds, 2)} s.`,
      `- Achou entre as 3 primeiras: só palavras (BM25) ${recall((index) => top(words(index), 3))}; só sentido ${recall((index) => top(meaning(index), 3))}.`,
      ...[0.45, 0.5].map(
        (limit) => `- Palavras e sentido juntos (sentido a partir de ${limit}): ${recall((index) => top(together(index, limit), 3))}.`,
      ),
      'Achadas só pelo sentido (o BM25 não pôs entre as 3 primeiras):',
      ...search.queries.flatMap((query, index) =>
        query.expected
          .filter((id) => !top(words(index), 3).includes(id) && top(together(index, 0.45), 3).includes(id))
          .map((id) => `- "${query.text}" → ${id}`),
      ),
      `- Semelhança das notas certas: menor ${fixed(Math.min(...relevant), 3)}, mediana ${fixed(at(relevant, 0.5), 3)}.`,
      `- Semelhança das outras: mediana ${fixed(at(other, 0.5), 3)}, 95% abaixo de ${fixed(at(other, 0.95), 3)}, maior ${fixed(Math.max(...other), 3)}.`,
      '',
      '| limite | notas certas acima | outras acima |',
      '|---|---|---|',
      ...[0.4, 0.45, 0.5, 0.55, 0.6, 0.65].map(
        (limit) =>
          `| ${limit} | ${percent(relevant.filter((score) => score >= limit).length, relevant.length)} | ${percent(other.filter((score) => score >= limit).length, other.length)} |`,
      ),
      '',
      'Buscas sem nota certa (maior semelhança):',
      ...search.queries
        .map((query, index) => ({ query, best: Math.max(...meaning(index)) }))
        .filter(({ query }) => query.expected.length === 0)
        .map(({ query, best }) => `- "${query.text}": ${fixed(best, 3)}`),
      '',
    );
  }, 30 * 60_000);
});
