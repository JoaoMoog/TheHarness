// A cópia conferida dos arquivos de modelo da IA local, para as redes onde o
// huggingface.co é bloqueado: baixa cada arquivo do catálogo
// (src/main/workers/local-ai/modelos.json) na revisão fixada, confere cada parte e o
// arquivo inteiro com as impressões digitais (sha256) do catálogo, e grava numa
// pasta as partes (cada uma com menos de 2 GiB, o limite do GitHub para um
// arquivo de release), o SHA256SUMS e o LEIA-ME.md. Rodado por
// .github/workflows/modelos.yml.
//
//   node scripts/modelos-release.mjs <folder>          baixa, confere, divide
//   node scripts/modelos-release.mjs --sums            mostra o SHA256SUMS que o catálogo espera
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';

const catalog = JSON.parse(await readFile(new URL('../src/main/workers/local-ai/modelos.json', import.meta.url), 'utf8'));

/** Os nomes dos arquivos de um modelo na release: o nome dele, ou um por parte. */
const partNames = (model) =>
  model.parts.length === 1 ? [model.file] : model.parts.map((_, index) => `${model.file}.parte-${index + 1}-de-${model.parts.length}`);

const sums = () =>
  catalog.models.flatMap((model) => partNames(model).map((name, index) => `${model.parts[index].sha256}  ${name}`)).join('\n') + '\n';

if (process.argv[2] === '--sums') {
  process.stdout.write(sums());
  process.exit(0);
}

const out = process.argv[2];
if (!out) {
  console.error('usage: modelos-release.mjs <folder> | --sums');
  process.exit(2);
}
await mkdir(out, { recursive: true });

const close = (stream) => new Promise((resolve, reject) => stream.end((error) => (error ? reject(error) : resolve())));
const check = (got, expected, what) => {
  if (got !== expected) throw new Error(`${what}: sha256 ${got}, expected ${expected}`);
  console.log(`${what}: ok`);
};

for (const model of catalog.models) {
  const url = `https://huggingface.co/${model.source.repo}/resolve/${model.source.revision}/${model.file}`;
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${model.file}: ${response.status} ${response.statusText}`);
  const names = partNames(model);
  const whole = createHash('sha256');
  let index = 0;
  let inPart = 0;
  let part = createHash('sha256');
  let file = createWriteStream(join(out, names[0]));
  for await (const chunk of response.body) {
    let offset = 0;
    while (offset < chunk.length) {
      if (index >= model.parts.length) throw new Error(`${model.file}: longer than ${model.bytes} bytes`);
      const piece = chunk.subarray(offset, offset + (model.parts[index].bytes - inPart));
      whole.update(piece);
      part.update(piece);
      if (!file.write(piece)) await once(file, 'drain');
      inPart += piece.length;
      offset += piece.length;
      if (inPart === model.parts[index].bytes) {
        await close(file);
        check(part.digest('hex'), model.parts[index].sha256, names[index]);
        index += 1;
        inPart = 0;
        part = createHash('sha256');
        if (index < model.parts.length) file = createWriteStream(join(out, names[index]));
      }
    }
  }
  if (index !== model.parts.length) throw new Error(`${model.file}: shorter than ${model.bytes} bytes`);
  check(whole.digest('hex'), model.sha256, model.file);
}

await writeFile(join(out, 'SHA256SUMS'), sums());

const gb = (bytes) => `${(bytes / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
const purpose = { search: 'Busca por sentido', gardener: 'IA do jardineiro', voice: 'Voz (fala vira texto)' };
/** Onde está o texto de cada licença, na release. */
const LICENCE_FILES = { 'Apache-2.0': 'LICENSE-Apache-2.0.txt', MIT: 'LICENSE-MIT-whisper.txt' };
const licences = [...new Set(catalog.models.map((model) => model.source.license))];
const readme = [
  '# IA local do mharness: arquivos conferidos',
  '',
  'Cópia dos arquivos da IA local, para redes em que o huggingface.co é bloqueado.',
  'Cada arquivo foi baixado do huggingface.co na revisão fixada, e conferido pela impressão digital (sha256).',
  '',
  '## Como usar',
  '',
  '1. Baixe os arquivos do que você quer usar. Do modelo dividido em partes, baixe todas.',
  '2. No mharness, em Ajustes › Geral › IA local, clique em "Escolher arquivos" e marque todos de uma vez.',
  '3. O app reconhece cada arquivo pelo conteúdo, confere, junta as partes e guarda.',
  '',
  '## Arquivos',
  '',
  '| Para quê | Modelo | Tamanho | Arquivos | Origem | Licença |',
  '|---|---|---|---|---|---|',
  ...catalog.models.map(
    (model) =>
      `| ${purpose[model.purpose]} | ${model.name} | ${gb(model.bytes)} | ${partNames(model).join('<br>')} | [${model.source.repo}](https://huggingface.co/${model.source.repo}/tree/${model.source.revision}) | ${model.source.license} |`,
  ),
  '',
  ...licences.map((licence) => {
    const names = catalog.models.filter((model) => model.source.license === licence).map((model) => model.name);
    const which = names.length === 1 ? `O modelo ${names[0]} é distribuído` : `Os modelos ${names.join(' e ')} são distribuídos`;
    return `${which} sob a licença ${licence.replace('-', ' ')} (o texto está em ${LICENCE_FILES[licence]}), sem alteração.`;
  }),
  'As impressões digitais de cada arquivo estão em SHA256SUMS.',
  '',
].join('\n');
await writeFile(join(out, 'LEIA-ME.md'), readme);
console.log('done');
