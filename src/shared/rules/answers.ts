/**
 * Small tools for reading what the AI answered: the answer comes as text and
 * is never trusted as it comes. Shared by the organizer and the pre-validation.
 */

export type Loose = Record<string, unknown>;

export const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Drops the keys whose value is `undefined`. */
export function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** The JSON in an answer, even with words around it. `null` when there is none. */
export function jsonIn(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

/** Text the person will read: no control characters, no surrounding space, never longer than `max`, cut at a word. */
export function cleanText(value: unknown, max: number, { oneLine = false }: { oneLine?: boolean } = {}): string {
  if (typeof value !== 'string') return '';
  // Control characters out; line breaks stay where several lines make sense.
  const kept = Array.from(value)
    .map((char) => {
      const code = char.charCodeAt(0);
      if (char === '\n' && !oneLine) return char;
      if (code < 32 || code === 127) return ' ';
      return char;
    })
    .join('');
  const text = (oneLine ? kept.replace(/\s+/g, ' ') : kept.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n')).trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).trim();
}

const MAX_PATH = 300;

/** A path inside a repository, with forward slashes. Anything that could point outside it is dropped. */
export function plainRepositoryPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const path = value
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\.\//, '');
  if (!path || path.length > MAX_PATH) return undefined;
  // Absolute, with a drive letter, or going up a folder: not a path inside the repository.
  if (path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..')) return undefined;
  if (/[\u0000-\u001f]/.test(path)) return undefined;
  return path;
}
