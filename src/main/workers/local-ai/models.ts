import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { LocalAiChoice, LocalAiPurpose } from '@shared/domain/model';
import catalogFile from './modelos.json';

/**
 * Os arquivos de modelo da IA local: quais o app conhece (o catálogo, com o
 * tamanho e a impressão digital, sha256, de cada arquivo e de cada parte), como
 * os arquivos que a pessoa escolheu são reconhecidos, conferidos e guardados, e
 * onde está um modelo que dá para usar.
 *
 * O huggingface.co é bloqueado em algumas redes (a do banco entre elas), então a
 * pessoa pode trazer os arquivos de outro lugar: uma cópia publicada no GitHub,
 * em partes de menos de 2 GB, ou um arquivo que a equipe de TI deixou numa pasta
 * (Administração). Um arquivo é reconhecido pelo conteúdo, nunca pelo nome: um
 * navegador pode muito bem renomear o que baixa.
 */

export interface ModelPart {
  bytes: number;
  sha256: string;
}

export interface ModelPin {
  id: string;
  purpose: LocalAiPurpose;
  /** Como a pessoa o vê, por exemplo "Qwen3.5 4B". */
  name: string;
  /** O nome do arquivo na pasta da IA local (e no huggingface.co). */
  file: string;
  bytes: number;
  sha256: string;
  /** As partes em que ele é publicado, em ordem. Um arquivo pequeno o bastante é uma parte só: ele mesmo. */
  parts: ModelPart[];
  /** Quanto texto o modelo lê de uma vez, aqui. */
  contextSize: number;
  source: { repo: string; revision: string; license: string };
}

export interface ModelCatalog {
  /** O tamanho de cada parte menos a última (o GitHub aceita arquivos de até 2 GiB). */
  partBytes: number;
  models: ModelPin[];
}

export const CATALOG = catalogFile as ModelCatalog;

/** Um modelo, depois de conferido, fica guardado com esta marca ao lado: a marca guarda o sha256 dele. */
const CHECKED = '.conferido';
/** O que fica livre no disco depois de uma cópia. */
const SPARE_BYTES = 256 * 1024 * 1024;
/** Lido em pedaços grandes: um modelo tem alguns GB. */
const CHUNK = 1024 * 1024;

/* ---------------------------------------------------------- onde ele está */

/** Onde está um modelo que dá para usar, para um fim. */
export type ModelHere =
  | { from: 'chosen'; path: string; pin: ModelPin }
  | { from: 'variable'; path: string; bytes: number }
  | { from: 'bad-variable'; path: string }
  | null;

/**
 * O modelo a usar para este fim: o arquivo que a Administração aponta (usado
 * como está, como o COPILOT_MOTOR), ou então um conferido e guardado na pasta.
 */
export async function modelHere(
  purpose: LocalAiPurpose,
  options: { dir: string; variable?: string; catalog?: ModelCatalog },
): Promise<ModelHere> {
  const pointed = options.variable?.trim().replace(/^"(.*)"$/, '$1');
  if (pointed) {
    const bytes = await modelFileBytes(pointed, purpose);
    return bytes === null ? { from: 'bad-variable', path: pointed } : { from: 'variable', path: pointed, bytes };
  }
  for (const pin of (options.catalog ?? CATALOG).models) {
    if (pin.purpose !== purpose) continue;
    const path = join(options.dir, pin.file);
    if (await kept(path, pin)) return { from: 'chosen', path, pin };
  }
  return null;
}

/** Como começa cada tipo de arquivo de modelo: "GGUF" nos do llama.cpp, "lmgg" (o número do ggml, little-endian) nos do whisper.cpp. */
const FILE_START: Readonly<Record<LocalAiPurpose, string>> = { search: 'GGUF', gardener: 'GGUF', voice: 'lmgg' };

/** O tamanho de um arquivo de modelo, ou null quando ele falta ou não é um modelo para este fim. */
async function modelFileBytes(path: string, purpose: LocalAiPurpose): Promise<number | null> {
  try {
    const handle = await open(path, 'r');
    try {
      const head = Buffer.alloc(4);
      await handle.read(head, 0, 4, 0);
      if (head.toString('latin1') !== FILE_START[purpose]) return null;
      return (await handle.stat()).size;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

/** Verdadeiro quando o arquivo está lá, com o tamanho dele e a marca da conferência. */
async function kept(path: string, pin: ModelPin): Promise<boolean> {
  try {
    const [info, mark] = await Promise.all([stat(path), readFile(path + CHECKED, 'utf8')]);
    return info.size === pin.bytes && mark.trim() === pin.sha256;
  } catch {
    return false;
  }
}

/** Tira os modelos deste fim guardados na pasta (e as marcas deles). */
export async function removeModels(purpose: LocalAiPurpose, options: { dir: string; catalog?: ModelCatalog }): Promise<void> {
  for (const pin of (options.catalog ?? CATALOG).models) {
    if (pin.purpose !== purpose) continue;
    const path = join(options.dir, pin.file);
    await rm(path + CHECKED, { force: true });
    await rm(path, { force: true });
  }
}

/* -------------------------------------------------------- trazer arquivos */

export interface ImportOptions {
  dir: string;
  catalog?: ModelCatalog;
  /** Em que ponto estão a conferência e a cópia, de 0 a 100. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  /** Bytes livres no disco onde `dir` está; os testes deixam isso pequeno. */
  freeBytes?: (dir: string) => Promise<number>;
  now?: () => Date;
}

/** Um lugar que um arquivo escolhido pode ocupar: um modelo inteiro, ou uma das partes dele. */
interface Slot {
  pin: ModelPin;
  index: number;
  bytes: number;
  sha256: string;
}

/** O índice de um lugar que é um modelo inteiro, não uma das partes dele. */
const WHOLE = -1;

interface Plan {
  pin: ModelPin;
  /** Os arquivos a ler, em ordem: o arquivo inteiro, ou cada parte. */
  sources: string[];
}

/**
 * Reconhece os arquivos escolhidos, confere cada um contra o catálogo enquanto
 * o copia (partes juntadas, em ordem) para a pasta da IA local, e guarda os
 * modelos que saíram certos. Um arquivo que não é de nenhum modelo da IA local
 * volta citado pelo nome, e uma parte que falta também. Escolher de novo um
 * modelo já guardado não custa nada.
 *
 * Só um modelo do jardineiro fica guardado por vez: guardar um novo descarta o
 * que estava lá.
 */
export async function importModelFiles(paths: readonly string[], options: ImportOptions): Promise<LocalAiChoice> {
  const catalog = options.catalog ?? CATALOG;
  const choice: LocalAiChoice = { at: (options.now?.() ?? new Date()).toISOString(), kept: [], unknown: [], incomplete: [] };

  // Onde cada arquivo escolhido pode ir: um modelo inteiro, ou uma parte de um. O tamanho diz
  // isso na hora; só quando dois lugares têm o mesmo tamanho a impressão digital do arquivo decide.
  const slots: Slot[] = catalog.models.flatMap((pin) => [
    { pin, index: WHOLE, bytes: pin.bytes, sha256: pin.sha256 },
    ...(pin.parts.length > 1 ? pin.parts.map((part, index) => ({ pin, index, bytes: part.bytes, sha256: part.sha256 })) : []),
  ]);
  const wholes = new Map<string, string>();
  const parts = new Map<string, Map<number, string>>();
  for (const path of paths) {
    let bytes: number;
    try {
      const info = await stat(path);
      if (!info.isFile()) continue;
      bytes = info.size;
    } catch {
      continue;
    }
    let fits = slots.filter((slot) => slot.bytes === bytes);
    if (fits.length > 1) {
      const fingerprint = await sha256Of(path, options.signal);
      fits = fits.filter((slot) => slot.sha256 === fingerprint);
    }
    if (fits.length === 0) {
      choice.unknown.push(basename(path));
      continue;
    }
    for (const slot of fits) {
      if (slot.index === WHOLE) {
        if (!wholes.has(slot.pin.id)) wholes.set(slot.pin.id, path);
        continue;
      }
      const found = parts.get(slot.pin.id) ?? new Map<number, string>();
      if (!found.has(slot.index)) found.set(slot.index, path);
      parts.set(slot.pin.id, found);
    }
  }

  const plans: Plan[] = [];
  for (const pin of catalog.models) {
    const whole = wholes.get(pin.id);
    if (whole) {
      plans.push({ pin, sources: [whole] });
      continue;
    }
    const found = parts.get(pin.id);
    if (!found) continue;
    const missing = pin.parts.map((_, index) => index).filter((index) => !found.has(index));
    if (missing.length > 0) {
      choice.incomplete.push({ model: pin.name, missing: missing.map((index) => index + 1), of: pin.parts.length });
      continue;
    }
    plans.push({ pin, sources: pin.parts.map((_, index) => found.get(index)!) });
  }
  // Um modelo por fim: quando os dois jardineiros foram escolhidos, o maior fica.
  const chosen = plans
    .sort((a, b) => b.pin.bytes - a.pin.bytes)
    .filter((plan, index, all) => all.findIndex((other) => other.pin.purpose === plan.pin.purpose) === index);

  await mkdir(options.dir, { recursive: true });
  const toCopy: Plan[] = [];
  for (const plan of chosen) {
    if (await kept(join(options.dir, plan.pin.file), plan.pin)) choice.kept.push(plan.pin.name);
    else toCopy.push(plan);
  }
  const needed = toCopy.reduce((sum, plan) => sum + plan.pin.bytes, 0);
  if (needed > 0) {
    const free = await (options.freeBytes ?? freeBytesAt)(options.dir);
    if (free < needed + SPARE_BYTES) {
      choice.noSpace = { needed: needed + SPARE_BYTES, free };
      return choice;
    }
  }

  let done = 0;
  const progress = (bytes: number): void => {
    done += bytes;
    options.onProgress?.(Math.min(99, Math.floor((done / needed) * 100)));
  };
  for (const plan of toCopy) {
    const wrong = await copyChecked(plan, options.dir, progress, options.signal);
    if (wrong) {
      choice.unknown.push(basename(wrong));
      continue;
    }
    // O outro jardineiro, se houver, sai: um basta, e cada um tem alguns GB.
    for (const other of catalog.models) {
      if (other.purpose !== plan.pin.purpose || other.id === plan.pin.id) continue;
      await rm(join(options.dir, other.file) + CHECKED, { force: true });
      await rm(join(options.dir, other.file), { force: true });
    }
    choice.kept.push(plan.pin.name);
  }
  if (needed > 0) options.onProgress?.(100);
  return choice;
}

/**
 * Copia as fontes para um arquivo só delas em `dir`, conferindo cada parte e o
 * todo no caminho. Devolve a fonte que se revelou não ser o que o tamanho dela
 * sugeria, ou null quando tudo conferiu e o modelo está guardado.
 */
async function copyChecked(plan: Plan, dir: string, progress: (bytes: number) => void, signal?: AbortSignal): Promise<string | null> {
  const { pin } = plan;
  const target = join(dir, pin.file);
  const partial = join(dir, `.${pin.file}.copiando-${Date.now().toString(36)}`);
  const whole = createHash('sha256');
  const handle = await open(partial, 'w');
  let finished = false;
  try {
    for (const [index, source] of plan.sources.entries()) {
      const expected = plan.sources.length === 1 ? pin.sha256 : pin.parts[index]!.sha256;
      const part = createHash('sha256');
      for await (const chunk of createReadStream(source, { highWaterMark: CHUNK, signal })) {
        const bytes = chunk as Buffer;
        part.update(bytes);
        whole.update(bytes);
        await handle.write(bytes);
        progress(bytes.length);
      }
      if (part.digest('hex') !== expected) return source;
    }
    if (whole.digest('hex') !== pin.sha256) return plan.sources[0]!;
    await handle.close();
    finished = true;
    await rm(target + CHECKED, { force: true });
    await rename(partial, target);
    await writeFile(target + CHECKED, `${pin.sha256}\n`);
    return null;
  } finally {
    if (!finished) {
      await handle.close().catch(() => undefined);
      await rm(partial, { force: true });
    }
  }
}

async function sha256Of(path: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { highWaterMark: CHUNK, signal })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function freeBytesAt(dir: string): Promise<number> {
  const info = await statfs(dir);
  return Number(info.bavail) * Number(info.bsize);
}

/* ------------------------------------------------------------- baixar sozinho */

/**
 * De onde cada parte de um modelo pode vir, na ordem: a cópia conferida (ao
 * lado das atualizações do app, quando a TI indicou uma; o huggingface.co é
 * bloqueado em algumas redes) e, se ela faltar ou falhar, o huggingface.co.
 */
export function modelUrls(pin: ModelPin, copy?: string | null): string[][] {
  const hub = [`https://huggingface.co/${pin.source.repo}/resolve/${pin.source.revision}/${pin.file}`];
  if (!copy) return [hub];
  const base = copy.replace(/\/+$/, '');
  const copied =
    pin.parts.length > 1
      ? pin.parts.map((_, index) => `${base}/${pin.file}.parte-${index + 1}-de-${pin.parts.length}`)
      : [`${base}/${pin.file}`];
  return [copied, hub];
}

export interface DownloadOptions {
  dir: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  catalog?: ModelCatalog;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  freeBytes?: (dir: string) => Promise<number>;
  /** Onde está a cópia conferida dos arquivos (localAiCopyOf); sem ela, só o huggingface.co. */
  copy?: string | null;
}

/** Por que um modelo não foi baixado. */
export class ModelDownloadError extends Error {
  constructor(
    readonly problem: 'no-space' | 'offline' | 'wrong-file',
    detail: string,
  ) {
    super(detail);
  }
}

/**
 * Baixa o modelo deste fim, do catálogo, e o guarda conferido, como se a pessoa
 * o tivesse escolhido. Tenta a cópia do GitHub e depois o huggingface.co; cada
 * parte é conferida pela impressão digital no caminho, e nada fica pela metade
 * na pasta. Um modelo que já está lá não é baixado de novo.
 */
export async function downloadModel(purpose: LocalAiPurpose, options: DownloadOptions): Promise<ModelPin> {
  const catalog = options.catalog ?? CATALOG;
  // O menor do fim: para a voz há um só; para o jardineiro, o mais leve basta para começar.
  const pin = catalog.models.filter((model) => model.purpose === purpose).sort((a, b) => a.bytes - b.bytes)[0];
  if (!pin) throw new ModelDownloadError('wrong-file', `no model for ${purpose}`);
  const target = join(options.dir, pin.file);
  if (await kept(target, pin)) return pin;
  await mkdir(options.dir, { recursive: true });
  const free = await (options.freeBytes ?? freeBytesAt)(options.dir);
  if (free < pin.bytes + SPARE_BYTES) throw new ModelDownloadError('no-space', `needs ${pin.bytes + SPARE_BYTES}, has ${free}`);

  let last: ModelDownloadError = new ModelDownloadError('offline', 'nothing tried');
  for (const urls of modelUrls(pin, options.copy)) {
    try {
      await fetchChecked(pin, urls, target, options);
      return pin;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      last = error instanceof ModelDownloadError ? error : new ModelDownloadError('offline', (error as Error)?.message ?? String(error));
    }
  }
  throw last;
}

/** Baixa as partes, em ordem, para um arquivo só, conferindo cada uma e o todo; no lugar só quando tudo confere. */
async function fetchChecked(pin: ModelPin, urls: readonly string[], target: string, options: DownloadOptions): Promise<void> {
  const partial = join(dirname(target), `.${basename(target)}.baixando-${Date.now().toString(36)}`);
  const whole = createHash('sha256');
  const handle = await open(partial, 'w');
  let finished = false;
  let done = 0;
  let lastPercent = -1;
  try {
    for (const [index, url] of urls.entries()) {
      const expected = urls.length === 1 ? pin.sha256 : pin.parts[index]!.sha256;
      const response = await options.fetch(url, { signal: options.signal ?? null });
      if (!response.ok || !response.body) throw new ModelDownloadError('offline', `${url} answered ${response.status}`);
      const part = createHash('sha256');
      const reader = response.body.getReader();
      for (;;) {
        const { done: ended, value } = await reader.read();
        if (ended) break;
        part.update(value);
        whole.update(value);
        await handle.write(value);
        done += value.length;
        const percent = Math.min(99, Math.floor((done / pin.bytes) * 100));
        if (percent !== lastPercent) {
          lastPercent = percent;
          options.onProgress?.(percent);
        }
      }
      if (part.digest('hex') !== expected) throw new ModelDownloadError('wrong-file', `${url} is not the expected file`);
    }
    if (whole.digest('hex') !== pin.sha256) throw new ModelDownloadError('wrong-file', 'the joined file is not the expected one');
    await handle.close();
    finished = true;
    await rm(target + CHECKED, { force: true });
    await rename(partial, target);
    await writeFile(target + CHECKED, `${pin.sha256}\n`);
    options.onProgress?.(100);
  } finally {
    if (!finished) {
      await handle.close().catch(() => undefined);
      await rm(partial, { force: true });
    }
  }
}
