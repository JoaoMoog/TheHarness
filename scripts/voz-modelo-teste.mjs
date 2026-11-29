// Baixa o modelo de voz minúsculo que as verificações no GitHub usam para ouvir a
// frase de teste de ponta a ponta (o ggml-tiny-q8_0.bin do whisper.cpp, 43,5 MB,
// MIT), numa revisão fixa, e confere o arquivo byte a byte. O app nunca o inclui.
//
//   node scripts/voz-modelo-teste.mjs <folder>
//
// Mostra o caminho do modelo. Um arquivo que já esteja lá com o sha256 certo é mantido.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const REVISION = '5359861c739e955e79d9a303bcbc70fb988958b1';
const FILE = 'ggml-tiny-q8_0.bin';
const BYTES = 43_537_433;
const SHA256 = 'c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca';
const URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${REVISION}/${FILE}`;

const folder = process.argv[2];
if (!folder) {
  console.error('usage: node scripts/voz-modelo-teste.mjs <folder>');
  process.exit(2);
}
const target = resolve(join(folder, FILE));

async function sha256Of(path) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

const present = await stat(target).catch(() => null);
if (present?.size === BYTES && (await sha256Of(target)) === SHA256) {
  console.log(target);
  process.exit(0);
}

await mkdir(folder, { recursive: true });
const partial = `${target}.part`;
const response = await fetch(URL, { redirect: 'follow' });
if (!response.ok || !response.body) {
  console.error(`voz: ${URL} answered ${response.status}`);
  process.exit(1);
}
const hash = createHash('sha256');
let size = 0;
const counting = new Transform({
  transform(chunk, _encoding, done) {
    hash.update(chunk);
    size += chunk.length;
    done(null, chunk);
  },
});
await pipeline(Readable.fromWeb(response.body), counting, createWriteStream(partial));
const sha256 = hash.digest('hex');
if (size !== BYTES || sha256 !== SHA256) {
  await rm(partial, { force: true });
  console.error(`voz: ${FILE} came with ${size} bytes and sha256 ${sha256}; expected ${BYTES} and ${SHA256}`);
  process.exit(1);
}
await rename(partial, target);
console.log(target);
