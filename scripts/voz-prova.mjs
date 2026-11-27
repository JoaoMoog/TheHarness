// Brings the 20 spoken pt-BR sentences of the "Prova da voz" (tests/eval/voz.json)
// into a folder: downloads the FLEURS pt_br dev archive at the pinned revision,
// checks its fingerprint, takes out only the listed clips and checks each one.
//
//   node scripts/voz-prova.mjs <folder>
//
// FLEURS is CC-BY-4.0 (Google, 2022). Nothing of it goes into the repository or
// the app: the clips stay in the folder given.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/voz-prova.mjs <folder>');
  process.exit(2);
}
const folder = resolve(out);
const list = JSON.parse(await readFile(new URL('../tests/eval/voz.json', import.meta.url), 'utf8'));
const { source, clips } = list;

const sha256 = (path) =>
  new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => done(hash.digest('hex')))
      .on('error', fail);
  });

await mkdir(folder, { recursive: true });
const missing = [];
for (const clip of clips) if (!existsSync(join(folder, clip.file)) || (await sha256(join(folder, clip.file))) !== clip.sha256) missing.push(clip);
if (missing.length === 0) {
  console.log(`The ${clips.length} clips are already in ${folder}.`);
  process.exit(0);
}

const archive = join(folder, 'dev.tar.gz');
if (!existsSync(archive) || (await sha256(archive)) !== source.archiveSha256) {
  const url = `https://huggingface.co/datasets/${source.dataset}/resolve/${source.revision}/${source.archive}`;
  console.log(`Downloading ${url} (${Math.round(source.archiveBytes / 1e6)} MB)…`);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed: ${response.status}`);
  const partial = `${archive}.part`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  if ((await sha256(partial)) !== source.archiveSha256) {
    await rm(partial, { force: true });
    throw new Error('The archive is not the expected one (sha256).');
  }
  await rename(partial, archive);
}

const names = join(folder, 'clips.txt');
await writeFile(names, `${missing.map((clip) => `dev/${clip.file}`).join('\n')}\n`);
const untar = spawnSync('tar', ['-xzf', archive, '-C', folder, '-T', names], { stdio: 'inherit' });
if (untar.status !== 0) throw new Error('Could not take the clips out of the archive.');
for (const clip of missing) {
  await rename(join(folder, 'dev', clip.file), join(folder, clip.file));
  if ((await sha256(join(folder, clip.file))) !== clip.sha256) throw new Error(`${clip.file} is not the expected clip (sha256).`);
}
await rm(join(folder, 'dev'), { recursive: true, force: true });
await rm(names, { force: true });
console.log(`${clips.length} clips ready in ${folder}. ${source.attribution}, ${source.license}.`);
