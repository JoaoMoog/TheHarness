import { open, rename } from 'node:fs/promises';

/** Pequenas promessas sobre arquivos que mais de uma parte do app cumpre. */

export const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';

const isBusy = (error: unknown): boolean =>
  ['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException | null)?.code ?? '');

/** Outro programa (antivírus, cópia de segurança) pode prender o arquivo um instante: espera tanto, tantas vezes. */
const RETRY_MS = 60;
const RETRIES = 15;

/** Faz `work`, tentando de novo por um momento enquanto outro programa prende o arquivo. */
export async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!isBusy(error) || attempt >= RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

/** Escreve `text` num arquivo que está no disco de verdade quando isto resolve. */
export async function writeToDisk(path: string, text: string, mode?: number): Promise<void> {
  const handle = await open(path, 'w', mode);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Troca um arquivo num passo só: ele nunca é visto pela metade. */
export async function replaceFile(path: string, text: string, mode?: number): Promise<void> {
  const temporary = `${path}.tmp`;
  await writeToDisk(temporary, text, mode);
  await patiently(() => rename(temporary, path));
}
