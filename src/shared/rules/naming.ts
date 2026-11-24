import type { Task } from '../domain';

/** Names the app gives to things it creates, always the same way. */

const MAX_SLUG = 40;

/** Words that say nothing in a name: "Limite do PIX por horário" is "limite-pix-horario". */
export const SMALL_WORDS: ReadonlySet<string> = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas',
  'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'por', 'para', 'pra', 'ao', 'aos', 'com', 'e',
]);

/** Lower case, without accents, split into words of letters and digits. */
export function plainWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * "Erro ao gerar a 2ª via" → "erro-gerar-2a-via": lower case, no accents, no
 * small words, joined by hyphens, and never cut in the middle of a word.
 */
export function slugify(text: string): string {
  const all = plainWords(text);
  const meaningful = all.filter((word) => !SMALL_WORDS.has(word));
  const kept = meaningful.length > 0 ? meaningful : all;

  let slug = '';
  for (const word of kept) {
    const longer = slug ? `${slug}-${word}` : word;
    if (longer.length > MAX_SLUG) break;
    slug = longer;
  }
  return slug || (kept[0]?.slice(0, MAX_SLUG) ?? '');
}

/**
 * How a task is written in an address: its card number when it has one, its
 * own id while it only exists on this computer.
 */
export function taskRef(task: Pick<Task, 'id' | 'cardId'>): string {
  return task.cardId !== undefined ? String(task.cardId) : task.id;
}

/** The task an address points to. Both forms are accepted, so a link survives the task gaining a card. */
export function findTask<T extends Pick<Task, 'id' | 'cardId'>>(tasks: readonly T[], ref: string): T | undefined {
  return tasks.find((task) => task.id === ref || (task.cardId !== undefined && String(task.cardId) === ref));
}

/**
 * "5133-filtro-centro-custo": the card number makes it unique, the words make
 * it readable. Without a card yet, the words stand alone.
 */
export function taskSlug(cardId: number | undefined, title: string): string {
  const slug = slugify(title);
  if (cardId === undefined) return slug || 'tarefa';
  return slug ? `${cardId}-${slug}` : String(cardId);
}

/** The branch the app suggests for a task, e.g. `feature/4521-limite-pix-horario`. */
export function taskBranchName(cardId: number | undefined, title: string): string {
  return `feature/${taskSlug(cardId, title)}`;
}

/** Where a task's folder goes, written the way the person's own folder is written. */
export function taskFolderPath(tasksFolder: string, cardId: number | undefined, title: string): string {
  const separator = tasksFolder.includes('\\') ? '\\' : '/';
  const base = tasksFolder.replace(/[\\/]+$/, '');
  return `${base}${separator}${taskSlug(cardId, title)}`;
}

/**
 * Whether git accepts this as a branch name. The person may type their own,
 * so the app checks before trying to create it. Follows `git check-ref-format`.
 */
export function isValidBranchName(name: string): boolean {
  if (!name || name === '@') return false;
  // Spaces, control characters and the characters git reserves.
  if (/[\s\u0000-\u001f\u007f~^:?*[\\]/.test(name)) return false;
  if (name.includes('..') || name.includes('@{') || name.includes('//')) return false;
  if (name.startsWith('/') || name.endsWith('/') || name.endsWith('.')) return false;
  return name.split('/').every((part) => !part.startsWith('.') && !part.endsWith('.lock'));
}

const LINKING_WORDS = new Set(['da', 'das', 'de', 'do', 'dos', 'e']);

/**
 * Two letters that stand for a person or a group: "Marina Duarte" → "MD",
 * "Equipe de conciliação" → "EC". What comes between brackets is a note, not
 * part of the name.
 */
export function initials(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !LINKING_WORDS.has(word.toLowerCase()));
  const first = words[0];
  if (!first) return '?';
  const last = words.length > 1 ? words.at(-1) : undefined;
  return (first.charAt(0) + (last ? last.charAt(0) : '')).toUpperCase();
}
