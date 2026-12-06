import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { voiceAddonPath } from '../../src/main/workers/voice/addon';
import { openWhisper } from '../../src/main/workers/voice/whisper';
import { SAMPLE_RATE, cleanTranscript, readWav, wordErrorRate } from '../../src/shared/domain/checkin/voice';

/**
 * "Prova da voz": o modelo de voz contra 20 frases faladas em pt-BR (FLEURS,
 * CC-BY-4.0), para escolher o modelo antes de ele entrar no app. Precisa das
 * falas e dos arquivos dos modelos:
 *
 *   node scripts/voz-prova.mjs <pasta das falas>
 *   VOZ_DIR=<pasta das falas> MODELOS_DIR=<pasta dos modelos> npm run prova:voz
 *
 * Opcional: PROVA_NUCLEOS ("2,4" por padrão), PROVA_MODELOS (nomes de arquivo,
 * separados por vírgula), PROVA_SAIDA (um arquivo para o relatório). Sem VOZ_DIR
 * e MODELOS_DIR, não faz nada.
 */

const CLIPS = process.env['VOZ_DIR'];
const MODELS = process.env['MODELOS_DIR'];
const THREADS = (process.env['PROVA_NUCLEOS'] ?? '2,4').split(',').map(Number).filter(Boolean);
const NAMES = process.env['PROVA_MODELOS']?.split(',').map((name) => name.trim()) ?? ['ggml-small-q8_0.bin', 'ggml-large-v3-turbo-q5_0.bin'];

interface Clip {
  file: string;
  seconds: number;
  text: string;
}

const report: string[] = ['# Prova da voz', ''];
const fixed = (value: number, digits = 1): string => value.toFixed(digits);
const percentile = (values: number[], share: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)] ?? 0;
};

afterAll(async () => {
  const text = report.join('\n');
  const out = process.env['PROVA_SAIDA'];
  if (out) await writeFile(out, `${text}\n`);
  console.log(text);
});

describe.skipIf(!CLIPS || !MODELS)('Prova da voz', () => {
  it('cada modelo ouve as 20 frases, com 2 e 4 núcleos', async () => {
    const list = JSON.parse(await readFile(join(import.meta.dirname, 'voz.json'), 'utf8')) as { source: { attribution: string; note: string }; clips: Clip[] };
    report.push(`Falas: ${list.clips.length} (${fixed(list.clips.reduce((sum, clip) => sum + clip.seconds, 0))} s). ${list.source.attribution}. ${list.source.note}`, '');
    const sounds = await Promise.all(list.clips.map(async (clip) => ({ clip, sound: readWav(new Uint8Array(await readFile(join(CLIPS!, clip.file)))) })));
    for (const { sound } of sounds) expect(sound.rate).toBe(SAMPLE_RATE);
    const engine = openWhisper(voiceAddonPath({ packaged: false, resourcesPath: '' }));
    const models = NAMES.filter((name) => existsSync(join(MODELS!, name)));
    expect(models.length).toBeGreaterThan(0);

    for (const model of models) {
      const memoryBefore = process.memoryUsage().rss;
      const loaded = engine.load(join(MODELS!, model));
      const memory = (process.memoryUsage().rss - memoryBefore) / 1e6;
      report.push(`## ${model}`, '', `- Carregou em ${fixed(loaded.seconds)} s; memória: +${Math.round(memory)} MB.`);
      for (const threads of THREADS) {
        const seconds: number[] = [];
        let wrong = 0;
        let said = 0;
        const worst: string[] = [];
        let systemInfo = '';
        for (const { clip, sound } of sounds) {
          const heard = engine.transcribe(sound.samples, { language: 'pt', threads });
          systemInfo ||= heard.systemInfo ?? '';
          seconds.push(heard.seconds);
          const text = cleanTranscript(heard.text);
          const rate = wordErrorRate(clip.text, text);
          const words = clip.text.split(/\s+/).length;
          wrong += rate * words;
          said += words;
          if (rate > 0.15) worst.push(`  - ${fixed(rate * 100, 0)}%: "${clip.text}" → "${text}"`);
        }
        const silence = cleanTranscript(engine.transcribe(new Float32Array(3 * SAMPLE_RATE), { language: 'pt', threads }).text);
        const noise = cleanTranscript(
          engine.transcribe(Float32Array.from({ length: 3 * SAMPLE_RATE }, () => (Math.random() - 0.5) * 0.02), { language: 'pt', threads }).text,
        );
        report.push(
          '',
          `### ${threads} núcleos`,
          '',
          `- Errou ${fixed((wrong / said) * 100)}% das palavras (WER).`,
          `- Por fala: mediana ${fixed(percentile(seconds, 0.5))} s; 90% em até ${fixed(percentile(seconds, 0.9))} s; a mais longa ${fixed(Math.max(...seconds))} s.`,
          `- 3 s de silêncio viraram: "${silence}"; 3 s de ruído viraram: "${noise}".`,
          ...(threads === THREADS[0] ? [`- Processador: ${systemInfo.trim()}`] : []),
          ...(worst.length > 0 ? ['- Falas com mais de 15% de erro:', ...worst] : []),
        );
      }
      engine.unload();
      report.push('');
    }
  }, 3_600_000);
});
