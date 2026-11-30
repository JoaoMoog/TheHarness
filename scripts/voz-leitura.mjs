// Baixa a voz neural que lê as perguntas do check-in (a "faber", do Piper, em
// português do Brasil), numa versão fixa, confere o arquivo byte a byte e guarda
// só o que ela usa em resources/leitura/voz. O instalador a leva junto: ela roda
// no computador, sem rede, e nada precisa ser baixado do huggingface.co.
//
//   node scripts/voz-leitura.mjs [pasta]
//
// A pasta padrão é resources/leitura/voz. Uma voz que já esteja lá, conferida, é mantida.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const NAME = 'vits-piper-pt_BR-faber-medium';
const SOURCE = `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${NAME}.tar.bz2`;
const BYTES = 67_183_065;
const SHA256 = '7add3f923ad6bc25ca8a192805fd1a64d1b3893e4611c4a9719545a825039a83';
/** O que a voz usa: o modelo, as letras dele e, dos dados do espeak-ng, só o português. */
const KEEP = [
  'pt_BR-faber-medium.onnx',
  'tokens.txt',
  'MODEL_CARD',
  'espeak-ng-data/intonations',
  'espeak-ng-data/phondata',
  'espeak-ng-data/phondata-manifest',
  'espeak-ng-data/phonindex',
  'espeak-ng-data/phontab',
  'espeak-ng-data/pt_dict',
  'espeak-ng-data/lang/roa/pt',
  'espeak-ng-data/lang/roa/pt-BR',
];
const MARK = '.conferido';

const folder = resolve(process.argv[2] ?? fileURLToPath(new URL('../resources/leitura/voz', import.meta.url)));
const mark = join(folder, MARK);

if ((await readFile(mark, 'utf8').catch(() => '')).trim() === SHA256) {
  console.log(folder);
  process.exit(0);
}

const work = await mkdtemp(join(tmpdir(), 'harness-leitura-'));
try {
  const archive = join(work, `${NAME}.tar.bz2`);
  const response = await fetch(SOURCE, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`${SOURCE} answered ${response.status}`);
  const hash = createHash('sha256');
  let size = 0;
  const counting = new Transform({
    transform(chunk, _encoding, done) {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), counting, createWriteStream(archive));
  const sha256 = hash.digest('hex');
  if (size !== BYTES || sha256 !== SHA256) throw new Error(`${NAME} came with ${size} bytes and sha256 ${sha256}; expected ${BYTES} and ${SHA256}`);

  // O tar do Windows (bsdtar) e o do Linux abrem .tar.bz2.
  execFileSync('tar', ['-xjf', archive, '-C', work], { stdio: 'inherit' });
  await rm(folder, { recursive: true, force: true });
  for (const file of KEEP) {
    const from = join(work, NAME, file);
    if (!(await stat(from).catch(() => null))) throw new Error(`${file} is missing from ${NAME}`);
    await mkdir(join(folder, file, '..'), { recursive: true });
    await cp(from, join(folder, file));
  }
  await writeFile(mark, `${SHA256}\n`);
  console.log(folder);
} catch (error) {
  console.error(`leitura: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await rm(work, { recursive: true, force: true });
}
