import type { BrainNote, BrainNoteFile, NoteKind, NoteReview, NoteSource, NoteSourceKind, NoteStatus, NoteTrust } from '../model';
import { TRUST_OF_SOURCE } from './brain';
import { plainWords, slugify } from '../tasks/naming';

/**
 * Uma nota do Cérebro como arquivo Markdown: um cabeçalho com o que o app
 * precisa saber sobre a nota, e depois a própria nota. As pessoas podem abri-lo
 * e mudá-lo em qualquer editor (VS Code, Obsidian, o Bloco de Notas); o app o
 * lê de volta.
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
 * O cabeçalho é um pedaço pequeno de YAML: `chave: valor`, listas como `[a, b]`
 * ou como linhas que começam com "-", e texto entre aspas quando precisa. As
 * palavras dele são em português, para a pessoa que abre o arquivo, e são
 * entendidas escritas de qualquer jeito ("Confiança: Média" também). O que o
 * app não conhece é escrito de volta como estava. As contagens que mudam o
 * tempo todo (usos, a última conferência) não ficam no arquivo: ficam com os
 * dados do app.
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
  study: 'leitura-do-projeto',
};

const TRUST_WORDS: Readonly<Record<NoteTrust, string>> = { high: 'alta', medium: 'media', low: 'baixa' };

const STATUS_WORDS: Readonly<Record<NoteStatus, string>> = {
  active: 'ativa',
  review: 'para-conferir',
  archived: 'arquivada',
  replaced: 'substituida',
};

const REVIEW_WORDS: Readonly<Record<NoteReview['why'], string>> = { conflict: 'conflito', 'missing-path': 'arquivo-sumiu', suggested: 'sugerida-por-agente' };

/** As palavras do cabeçalho, na ordem em que são escritas. */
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
  readByAi: 'lida-pela-ia',
  trust: 'confianca',
  status: 'estado',
  review: 'conferir',
  reviewWith: 'conferir-com',
  reviewPath: 'conferir-caminho',
  reviewAi: 'conferir-ia',
  reviewAgent: 'sugerida-por',
  replacedBy: 'substituida-por',
  created: 'criada',
  updated: 'atualizada',
} as const;

const KNOWN_KEYS: ReadonlySet<string> = new Set(Object.values(KEY));

/** Uma palavra do jeito que o app compara: minúscula, sem acentos, palavras unidas por "-". */
const plain = (text: string): string => plainWords(text).join('-');

/** O inverso: de uma palavra no arquivo para o que ela significa. Os nomes do próprio app também são entendidos. */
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

/* ----------------------------------------------------------------- escrita */

/** Um valor do jeito que o cabeçalho o escreve: como está quando dá, entre aspas quando precisa. */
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

/** O que vai no arquivo da nota: o cabeçalho, e depois a nota. */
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
  put(KEY.readByAi, note.source.ai ? 'sim' : undefined);
  put(KEY.trust, TRUST_WORDS[note.trust]);
  put(KEY.status, STATUS_WORDS[note.status]);
  if (note.review) {
    put(KEY.review, REVIEW_WORDS[note.review.why]);
    put(KEY.reviewWith, note.review.why === 'conflict' ? note.review.with : undefined);
    put(KEY.reviewPath, note.review.why === 'missing-path' ? note.review.path : undefined);
    put(KEY.reviewAi, note.review.why === 'conflict' ? note.review.ai : undefined);
    put(KEY.reviewAgent, note.review.why === 'suggested' ? note.review.agent : undefined);
  }
  put(KEY.replacedBy, note.replacedBy);
  put(KEY.created, note.createdAt);
  put(KEY.updated, note.updatedAt);
  for (const [key, raw] of Object.entries(note.extra ?? {})) lines.push(raw.startsWith('\n') ? `${key}:${raw}` : `${key}: ${raw}`);
  lines.push('---', '', note.text.trim(), '');
  return lines.join('\n');
}

/** O nome do arquivo: o id da nota e suas primeiras palavras, para a pasta ficar na ordem de chegada das notas. */
export function fileNameOf(note: Pick<BrainNote, 'id' | 'text'>): string {
  const id = note.id.replace(/[^A-Za-z0-9_-]+/g, '-');
  const words = slugify(note.text);
  return words ? `${id}-${words}.md` : `${id}.md`;
}

/** O que de uma nota vai no arquivo dela. */
export function fileOf(note: BrainNote): BrainNoteFile {
  const { uses: _uses, lastUsedAt: _lastUsedAt, checkedAt: _checkedAt, goodUses: _goodUses, apart: _apart, ...file } = note;
  return file;
}

/* ----------------------------------------------------------------- leitura */

/** Por que um arquivo não pôde ser lido: o cabeçalho está quebrado, ou não há nota nenhuma. */
export type NoteFileProblem = 'header' | 'empty';

export type ReadNoteFile = { note: BrainNoteFile } | { problem: NoteFileProblem };

/** Um valor do cabeçalho, lido: entre aspas ou não, como lista ou não. */
function value(raw: string): string {
  const text = raw.trim();
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    try {
      const read: unknown = JSON.parse(text);
      if (typeof read === 'string') return read;
    } catch {
      // Não é bem JSON: o que está entre as aspas já serve.
    }
    return text.slice(1, -1);
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) return text.slice(1, -1).replaceAll("''", "'");
  const comment = text.indexOf(' #');
  return (comment >= 0 ? text.slice(0, comment) : text).trim();
}

/** Os itens de `[a, "b, c"]`, respeitando as aspas. */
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
  /** O que o app não usa, como foi escrito. */
  extra: Record<string, string>;
}

/** As linhas do cabeçalho, lidas; `null` quando uma delas nem é uma linha de cabeçalho. */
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
      // Uma lista escrita com um item por linha.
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

/** Uma data que veio no cabeçalho, no formato do app; `undefined` quando não é uma data. */
function date(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const time = new Date(text);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString();
}

/**
 * Uma nota a partir do arquivo dela. Um arquivo sem cabeçalho também é uma
 * nota: foi a pessoa que escreveu, então é confiável, e o nome do arquivo dá a
 * ela um id. Um cabeçalho quebrado, ou um arquivo sem palavras, não é lido: o
 * app fica com o que tinha, e nunca escreve por cima de um arquivo assim.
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
  if (sourceKind === 'study' && one(KEY.readByAi)) source.ai = true;

  let status = readStatus(one(KEY.status)) ?? 'active';
  let review: NoteReview | undefined;
  if (status === 'review') {
    const why = readReview(one(KEY.review));
    const other = one(KEY.reviewWith);
    const path = one(KEY.reviewPath);
    const ai = one(KEY.reviewAi);
    const agent = one(KEY.reviewAgent);
    review =
      why === 'conflict' && other
        ? { why, with: other, ...(ai ? { ai } : {}) }
        : why === 'missing-path' && path
          ? { why, path }
          : why === 'suggested'
            ? { why, ...(agent ? { agent } : {}) }
            : undefined;
    // Esperar pela pessoa precisa de um motivo; sem motivo, a nota simplesmente está em uso.
    if (!review) status = 'active';
  }

  const createdAt = date(one(KEY.created)) ?? fileTime;
  const note: BrainNoteFile = {
    // Um arquivo que o app escreveu começa com o id da nota; um arquivo que a pessoa criou ganha um id pelo nome.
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
