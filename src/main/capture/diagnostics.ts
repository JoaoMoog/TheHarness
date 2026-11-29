import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';
import type { Reading } from '@shared/capture/protocol';
import { redactReading } from '@shared/capture/redact';
import { t } from '@shared/textos';
import { diagnosticsDir } from '../paths';

/**
 * Guarda o que uma captura produziu, para que, quando o texto sair errado, dê
 * para achar a causa. A leitura é guardada sem o que as pessoas escreveram; o
 * print é o único arquivo que mostra a conversa de verdade.
 */

/** Capturas antigas não servem para nada quando já existem outras mais novas. */
const KEEP = 20;

const two = (value: number): string => String(value).padStart(2, '0');

function folderName(now: Date): string {
  return (
    `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}` +
    `_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
  );
}

export interface DiagnosticsInput {
  now: Date;
  png: Buffer | null;
  reading: Reading | null;
  /** O que mais valer a pena saber: qual tela, quanto tempo levou, o que deu errado. */
  facts: Record<string, unknown>;
}

/** Escreve os arquivos de uma captura e devolve a pasta onde eles estão. */
export async function writeDiagnostics({ now, png, reading, facts }: DiagnosticsInput): Promise<string> {
  const root = diagnosticsDir();
  const folder = join(root, folderName(now));
  await mkdir(folder, { recursive: true });

  const report = {
    app: app.getVersion(),
    system: `${process.platform} ${process.getSystemVersion()}`,
    at: now.toISOString(),
    ...facts,
    reading: reading?.ok ? redactReading(reading) : reading,
  };
  await writeFile(join(folder, 'leitura.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(join(folder, 'LEIA-ME.txt'), `${t.pick.diagnosticsReadme}\n`, 'utf8');
  if (png) await writeFile(join(folder, 'captura.png'), png);

  // Os nomes das pastas seguem a ordem das datas, então as mais antigas vêm primeiro.
  const folders = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}_/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const old of folders.slice(0, Math.max(0, folders.length - KEEP))) {
    await rm(join(root, old), { recursive: true, force: true });
  }
  return folder;
}
