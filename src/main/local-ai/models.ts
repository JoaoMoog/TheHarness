import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { LocalAiChoice, LocalAiPurpose } from '@shared/domain';
import catalogFile from './modelos.json';

/**
 * The local AI's model files: which ones the app knows (the catalog, with the
 * size and the fingerprint, sha256, of each file and of each part), how files
 * the person chose are recognized, checked and kept, and where a usable model
 * is.
 *
 * huggingface.co is blocked on some networks (the bank's among them), so the
 * person may bring the files from elsewhere: a copy published on GitHub, in
 * parts of under 2 GB, or a file the IT team left in a folder (Administração).
 * A file is recognized by its contents, never by its name: a browser may well
 * rename what it downloads.
 */

export interface ModelPart {
  bytes: number;
  sha256: string;
}

export interface ModelPin {
  id: string;
  purpose: LocalAiPurpose;
  /** How the person sees it, e.g. "Qwen3.5 4B". */
  name: string;
  /** The file's name in the local AI's folder (and on huggingface.co). */
  file: string;
  bytes: number;
  sha256: string;
  /** The parts it is published in, in order. A file small enough is one part: itself. */
  parts: ModelPart[];
  /** How much text the model reads at once, here. */
  contextSize: number;
  source: { repo: string; revision: string; license: string };
}

export interface ModelCatalog {
  /** The size of every part but the last (GitHub takes files of up to 2 GiB). */
  partBytes: number;
  models: ModelPin[];
}

export const CATALOG = catalogFile as ModelCatalog;

/** A model, once checked, is kept with this mark next to it: the mark holds its sha256. */
const CHECKED = '.conferido';
/** Kept free on the disk after a copy. */
const SPARE_BYTES = 256 * 1024 * 1024;
/** Read in large pieces: a model is a few GB. */
const CHUNK = 1024 * 1024;

/* ------------------------------------------------------------ where it is */

/** Where a usable model is, for one purpose. */
export type ModelHere =
  | { from: 'chosen'; path: string; pin: ModelPin }
  | { from: 'variable'; path: string; bytes: number }
  | { from: 'bad-variable'; path: string }
  | null;

/**
 * The model to use for this purpose: the file Administração points to (used
 * as it is, like COPILOT_MOTOR), or else one checked and kept in the folder.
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

/** How each kind of model file starts: "GGUF" for llama.cpp's, "lmgg" (ggml's number, little-endian) for whisper.cpp's. */
const FILE_START: Readonly<Record<LocalAiPurpose, string>> = { search: 'GGUF', gardener: 'GGUF', voice: 'lmgg' };

/** The size of a model file, or null when it is missing or is not a model for this purpose. */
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

/** True when the file is there, with its size and the mark of the check. */
async function kept(path: string, pin: ModelPin): Promise<boolean> {
  try {
    const [info, mark] = await Promise.all([stat(path), readFile(path + CHECKED, 'utf8')]);
    return info.size === pin.bytes && mark.trim() === pin.sha256;
  } catch {
    return false;
  }
}

/** Takes away the models of this purpose kept in the folder (and their marks). */
export async function removeModels(purpose: LocalAiPurpose, options: { dir: string; catalog?: ModelCatalog }): Promise<void> {
  for (const pin of (options.catalog ?? CATALOG).models) {
    if (pin.purpose !== purpose) continue;
    const path = join(options.dir, pin.file);
    await rm(path + CHECKED, { force: true });
    await rm(path, { force: true });
  }
}

/* ------------------------------------------------------ bringing files in */

export interface ImportOptions {
  dir: string;
  catalog?: ModelCatalog;
  /** How far along the check and copy is, from 0 to 100. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  /** Free bytes on the disk where `dir` is; the tests make it small. */
  freeBytes?: (dir: string) => Promise<number>;
  now?: () => Date;
}

/** A place a chosen file may fill: a whole model, or one of its parts. */
interface Slot {
  pin: ModelPin;
  index: number;
  bytes: number;
  sha256: string;
}

/** The index of a slot that is a whole model, not one of its parts. */
const WHOLE = -1;

interface Plan {
  pin: ModelPin;
  /** The files to read, in order: the whole file, or each part. */
  sources: string[];
}

/**
 * Recognizes the chosen files, checks each one against the catalog while
 * copying it (parts joined, in order) into the local AI's folder, and keeps
 * the models that came out right. A file that is none of the local AI's is
 * named back, and so is a missing part. Choosing again a model already kept
 * costs nothing.
 *
 * Only one model of the gardener is kept at a time: keeping a new one lets
 * the one there go.
 */
export async function importModelFiles(paths: readonly string[], options: ImportOptions): Promise<LocalAiChoice> {
  const catalog = options.catalog ?? CATALOG;
  const choice: LocalAiChoice = { at: (options.now?.() ?? new Date()).toISOString(), kept: [], unknown: [], incomplete: [] };

  // Where each chosen file may go: a whole model, or one part of one. The size says it at
  // once; only when two places have the same size does the file's fingerprint decide.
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
  // One model per purpose: when both gardeners were chosen, the bigger one stays.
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
    // The other gardener, if any, goes: one is enough, and each is a few GB.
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
 * Copies the sources into a file of their own in `dir`, checking each part
 * and the whole on the way. Returns the source that turned out not to be what
 * its size suggested, or null when everything checked out and the model is kept.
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
