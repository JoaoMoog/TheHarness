/**
 * Pequenas ferramentas para ler o que a IA respondeu: a resposta vem como texto
 * e nunca é aceita do jeito que vem. Usadas pelo organizador e pela pré-validação.
 */

export type Loose = Record<string, unknown>;

export const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Tira as chaves cujo valor é `undefined`. */
export function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** O JSON de uma resposta, mesmo com palavras em volta. `null` quando não há nenhum. */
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

/** Texto para a pessoa ler: sem caracteres de controle nem espaço nas pontas, no máximo `max`, cortado numa palavra. */
export function cleanText(value: unknown, max: number, { oneLine = false }: { oneLine?: boolean } = {}): string {
  if (typeof value !== 'string') return '';
  // Caracteres de controle saem; as quebras de linha ficam onde várias linhas fazem sentido.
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

/** Um caminho dentro de um repositório, com barras (/). O que puder apontar para fora dele é descartado. */
export function plainRepositoryPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const path = value
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\.\//, '');
  if (!path || path.length > MAX_PATH) return undefined;
  // Absoluto, com letra de unidade ou subindo uma pasta: não é um caminho dentro do repositório.
  if (path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..')) return undefined;
  if (/[\u0000-\u001f]/.test(path)) return undefined;
  return path;
}
