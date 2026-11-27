import type { BrainNote, BrainNoteFile, NoteKind, NoteReview, NoteSource, NoteSourceKind, NoteStatus, NoteTrust } from '../domain';
import { TRUST_OF_SOURCE } from './brain';
import { plainWords, slugify } from './naming';

/**
 * A note of the second brain as a Markdown file: a header with what the app
 * needs to know about the note, then the note itself. People can open it and
 * change it in any editor (VS Code, Obsidian, the Notepad); the app reads it
 * back.
 *
 *   ---
 *   id: nt-k3f9
 *   tipo: onde-fica
 *   sistema: portal
 *   repositorios: [portal-api]
 *   caminhos: [src/Reports]
 *   fonte: correcao
 *   tarefa: t-4533
 *   confianca: alta
 *   estado: ativa
 *   criada: 2026-11-25T13:40:00.000Z
 *   atualizada: 2026-11-25T13:40:00.000Z
 *   ---
 *
 *   Todo PDF do Portal é gerado no portal-api, na pasta Reports.
 *
 * The header is a small part of YAML: `chave: valor`, lists as `[a, b]` or as
 * lines that start with "-", and text in quotes when it needs them. Its words
 * are Portuguese, for the person who opens the file, and are understood typed
 * any way ("Confiança: Média" too). What the app does not know is written
 * back as it was. The counts that change all the time (uses, the last check)
 * are not in the file: they live with the app's data.
 */

const KIND_WORDS: Readonly<Record<NoteKind, string>> = {
  where: 'onde-fica',
  'how-it-works': 'como-funciona',
  'how-to': 'como-fazer',
  careful: 'cuidado',
  who: 'quem-e-quem',
  preference: 'preferencia',
};

const SOURCE_WORDS: Readonly<Record<NoteSourceKind, string>> = {
  taught: 'ensinada',
  correction: 'correcao',
  answer: 'resposta',
  edit: 'mudanca',
  file: 'arquivo',
  code: 'codigo',
  message: 'mensagem',
  conversation: 'conversa',
};

const TRUST_WORDS: Readonly<Record<NoteTrust, string>> = { high: 'alta', medium: 'media', low: 'baixa' };

const STATUS_WORDS: Readonly<Record<NoteStatus, string>> = {
  active: 'ativa',
  review: 'para-conferir',
  archived: 'arquivada',
  replaced: 'substituida',
};

const REVIEW_WORDS: Readonly<Record<NoteReview['why'], string>> = { conflict: 'conflito', 'missing-path': 'arquivo-sumiu' };

/** The header's words, in the order they are written. */
const KEY = {
  id: 'id',
  kind: 'tipo',
  system: 'sistema',
  repositories: 'repositorios',
  paths: 'caminhos',
  source: 'fonte',
  by: 'quem-disse',
  task: 'tarefa',
  finding: 'achado',
  said: 'a-ia-tinha-dito',
  trust: 'confianca',
  status: 'estado',
  review: 'conferir',
  reviewWith: 'conferir-com',
  reviewPath: 'conferir-caminho',
  reviewAi: 'conferir-ia',
  replacedBy: 'substituida-por',
  created: 'criada',
  updated: 'atualizada',
} as const;

const KNOWN_KEYS: ReadonlySet<string> = new Set(Object.values(KEY));

/** A word as the app compares it: lower case, without accents, words joined by "-". */
const plain = (text: string): string => plainWords(text).join('-');

/** The other way round: from a word in the file to what it means. The app's own names are understood too. */
function reader<T extends string>(words: Readonly<Record<T, string>>): (value: string | undefined) => T | undefined {
  const known = new Map<string, T>();
  for (const [meaning, word] of Object.entries(words) as Array<[T, string]>) {
    known.set(word, meaning);
    known.set(plain(meaning), meaning);
  }
  return (value) => (value === undefined ? undefined : known.get(plain(value)));
}

const readKind = reader(KIND_WORDS);
const readSource = reader(SOURCE_WORDS);
const readTrust = reader(TRUST_WORDS);
const readStatus = reader(STATUS_WORDS);
const readReview = reader(REVIEW_WORDS);

/* ----------------------------------------------------------------- writing */

/** A value as the header writes it: as it is when it can be, in quotes when it must. */
function scalar(value: string, inList = false): string {
  const risky =
    value === '' ||
    value !== value.trim() ||
    /[\n\r\t]/.test(value) ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
    value.includes(': ') ||
    value.includes(' #') ||
    value.endsWith(':') ||
    (inList && /[,[\]{}]/.test(value));
  return risky ? JSON.stringify(value) : value;
}

/** What goes in the note's file: the header, then the note. */
export function noteToFile(note: BrainNoteFile): string {
  const lines = ['---'];
  const put = (key: string, value: string | undefined): void => {
    if (value) lines.push(`${key}: ${scalar(value)}`);
  };
  const putList = (key: string, values: readonly string[]): void => {
    if (values.length > 0) lines.push(`${key}: [${values.map((value) => scalar(value, true)).join(', ')}]`);
  };
  put(KEY.id, note.id);
  put(KEY.kind, KIND_WORDS[note.kind]);
  put(KEY.system, note.systemId);
  putList(KEY.repositories, note.repositoryIds);
  putList(KEY.paths, note.paths);
  put(KEY.source, SOURCE_WORDS[note.source.kind]);
  put(KEY.by, note.source.by);
  put(KEY.task, note.source.taskId);
  put(KEY.finding, note.source.findingId);
  put(KEY.said, note.source.said);
  put(KEY.trust, TRUST_WORDS[note.trust]);
  put(KEY.status, STATUS_WORDS[note.status]);
  if (note.review) {
    put(KEY.review, REVIEW_WORDS[note.review.why]);
    put(KEY.reviewWith, note.review.why === 'conflict' ? note.review.with : undefined);
    put(KEY.reviewPath, note.review.why === 'missing-path' ? note.review.path : undefined);
    put(KEY.reviewAi, note.review.why === 'conflict' ? note.review.ai : undefined);
  }
  put(KEY.replacedBy, note.replacedBy);
  put(KEY.created, note.createdAt);
  put(KEY.updated, note.updatedAt);
  for (const [key, raw] of Object.entries(note.extra ?? {})) lines.push(raw.startsWith('\n') ? `${key}:${raw}` : `${key}: ${raw}`);
  lines.push('---', '', note.text.trim(), '');
  return lines.join('\n');
}

/** The file's name: the note's id, then its first words, so the folder reads in the order the notes came. */
export function fileNameOf(note: Pick<BrainNote, 'id' | 'text'>): string {
  const id = note.id.replace(/[^A-Za-z0-9_-]+/g, '-');
  const words = slugify(note.text);
  return words ? `${id}-${words}.md` : `${id}.md`;
}

/** What of a note goes in its file. */
export function fileOf(note: BrainNote): BrainNoteFile {
  const { uses: _uses, lastUsedAt: _lastUsedAt, checkedAt: _checkedAt, goodUses: _goodUses, apart: _apart, ...file } = note;
  return file;
}

/* ----------------------------------------------------------------- reading */

/** Why a file could not be read: its header is broken, or it has no note at all. */
export type NoteFileProblem = 'header' | 'empty';

export type ReadNoteFile = { note: BrainNoteFile } | { problem: NoteFileProblem };

/** One value of the header, read: in quotes or not, as a list or not. */
function value(raw: string): string {
  const text = raw.trim();
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    try {
      const read: unknown = JSON.parse(text);
      if (typeof read === 'string') return read;
    } catch {
      // Not quite JSON: what is between the quotes is close enough.
    }
    return text.slice(1, -1);
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) return text.slice(1, -1).replaceAll("''", "'");
  const comment = text.indexOf(' #');
  return (comment >= 0 ? text.slice(0, comment) : text).trim();
}

/** The items of `[a, "b, c"]`, minding the quotes. */
function inlineList(raw: string): string[] {
  const inside = raw.trim().slice(1, -1);
  const items: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let index = 0; index < inside.length; index++) {
    const char = inside[index]!;
    if (quote) {
      current += char;
      if (char === '\\' && quote === '"' && index + 1 < inside.length) current += inside[++index];
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ',') {
      items.push(current);
      current = '';
    } else current += char;
  }
  items.push(current);
  return items.map(value).filter(Boolean);
}

interface Header {
  values: Map<string, string | string[]>;
  /** What the app does not use, as it was written. */
  extra: Record<string, string>;
}

/** The header's lines, read; `null` when one of them is not a header line at all. */
function header(lines: readonly string[]): Header | null {
  const values = new Map<string, string | string[]>();
  const extra: Record<string, string> = {};
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const match = /^([^\s:#-][^:]*?)\s*:(?:\s+(.*)|\s*)$/.exec(line);
    if (!match) return null;
    const written = match[1]!;
    const raw = match[2] ?? '';
    const key = plain(written);
    if (!raw.trim()) {
      // A list written one item per line.
      const items: string[] = [];
      let rawLines = '';
      while (index + 1 < lines.length && /^\s*-(\s|$)/.test(lines[index + 1]!)) {
        const item = lines[++index]!;
        rawLines += `\n${item}`;
        const read = value(item.replace(/^\s*-\s?/, ''));
        if (read) items.push(read);
      }
      if (KNOWN_KEYS.has(key)) values.set(key, items);
      else extra[written] = rawLines;
      continue;
    }
    if (KNOWN_KEYS.has(key)) values.set(key, raw.trim().startsWith('[') && raw.trim().endsWith(']') ? inlineList(raw) : value(raw));
    else extra[written] = raw.trim();
  }
  return { values, extra };
}

/** A date the header gave, in the app's form; `undefined` when it is not a date. */
function date(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const time = new Date(text);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString();
}

/**
 * A note from its file. A file without a header is a note too: the person
 * wrote it, so it is trusted, and its name gives it an id. A broken header,
 * or a file with no words, is not read: the app keeps what it had, and never
 * writes over such a file.
 */
export function noteFromFile(contents: string, fileName: string, fileTime: string): ReadNoteFile {
  const text = contents.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  let read: Header = { values: new Map(), extra: {} };
  let body = text;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
    if (end < 0) return { problem: 'header' };
    const parsed = header(lines.slice(1, end));
    if (!parsed) return { problem: 'header' };
    read = parsed;
    body = lines.slice(end + 1).join('\n');
  }
  const words = body.trim();
  if (!words) return { problem: 'empty' };

  const one = (key: string): string | undefined => {
    const found = read.values.get(key);
    return Array.isArray(found) ? found[0] : found || undefined;
  };
  const many = (key: string): string[] => {
    const found = read.values.get(key);
    return Array.isArray(found) ? found : found ? [found] : [];
  };

  const stem = fileName.replace(/\.md$/i, '');
  const sourceKind = readSource(one(KEY.source)) ?? 'file';
  const source: NoteSource = { kind: sourceKind };
  const by = one(KEY.by);
  const taskId = one(KEY.task);
  const findingId = one(KEY.finding);
  const said = one(KEY.said);
  if (by) source.by = by;
  if (taskId) source.taskId = taskId;
  if (findingId) source.findingId = findingId;
  if (said) source.said = said;

  let status = readStatus(one(KEY.status)) ?? 'active';
  let review: NoteReview | undefined;
  if (status === 'review') {
    const why = readReview(one(KEY.review));
    const other = one(KEY.reviewWith);
    const path = one(KEY.reviewPath);
    const ai = one(KEY.reviewAi);
    review = why === 'conflict' && other ? { why, with: other, ...(ai ? { ai } : {}) } : why === 'missing-path' && path ? { why, path } : undefined;
    // Waiting for the person needs a reason; without one, the note is simply in use.
    if (!review) status = 'active';
  }

  const createdAt = date(one(KEY.created)) ?? fileTime;
  const note: BrainNoteFile = {
    // A file the app wrote starts with the note's id; a file the person made gets one from its name.
    id: one(KEY.id) ?? /^(nt-[a-z0-9]+)(?:-|$)/i.exec(stem)?.[1] ?? `nt-${slugify(stem) || 'sem-nome'}`,
    text: words,
    kind: readKind(one(KEY.kind)) ?? 'how-it-works',
    repositoryIds: many(KEY.repositories),
    paths: many(KEY.paths),
    source,
    trust: readTrust(one(KEY.trust)) ?? TRUST_OF_SOURCE[sourceKind],
    status,
    createdAt,
    updatedAt: date(one(KEY.updated)) ?? createdAt,
  };
  const systemId = one(KEY.system);
  const replacedBy = one(KEY.replacedBy);
  if (systemId) note.systemId = systemId;
  if (review) note.review = review;
  if (replacedBy) note.replacedBy = replacedBy;
  if (Object.keys(read.extra).length > 0) note.extra = read.extra;
  return { note };
}
