import { open, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readGuard } from './read-guard';

/**
 * As três ferramentas de leitura que a IA do Bedrock usa para pré-validar uma
 * tarefa, as mesmas que o Copilot tem: ver um arquivo (ou listar uma pasta),
 * buscar um texto nos arquivos e listar arquivos pelo nome. Nenhuma grava ou
 * roda nada, e todo caminho passa pelo mesmo guarda do Copilot
 * (`read-guard`): só dentro dos repositórios da tarefa, julgado por onde ele
 * de fato leva.
 */

/** As ferramentas, do jeito que a API de mensagens as recebe. */
export const CODE_TOOLS = [
  {
    name: 'view',
    description:
      'Mostra um arquivo com o número de cada linha, ou lista o que há numa pasta. Caminhos relativos começam na primeira pasta de repositório.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'O arquivo ou a pasta.' },
        start_line: { type: 'integer', description: 'A primeira linha a mostrar (começa em 1).' },
        end_line: { type: 'integer', description: 'A última linha a mostrar.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'grep',
    description: 'Procura um padrão (expressão regular, sem diferenciar maiúsculas) nos arquivos de uma pasta e mostra arquivo:linha: texto.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: { type: 'string', description: 'Onde procurar; sem isto, em todos os repositórios.' },
        glob: { type: 'string', description: 'Só arquivos com este nome, como *.cs ou src/**/*.ts.' },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
  },
  {
    name: 'glob',
    description: 'Lista arquivos pelo nome, como **/*Pedido*.cs.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: { type: 'string', description: 'Onde procurar; sem isto, em todos os repositórios.' },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
  },
] as const;

export type CodeToolName = (typeof CODE_TOOLS)[number]['name'];

/** Pastas que nunca valem a leitura: dependências, saídas de build, o próprio git. */
const SKIPPED = new Set(['.git', 'node_modules', 'bin', 'obj', 'dist', 'out', 'build', '.vs', '.idea', 'packages', 'target', '.next', 'coverage']);
const MAX_FILE_BYTES = 256 * 1024;
const MAX_LINES = 400;
const MAX_MATCHES = 80;
const MAX_LISTED = 200;
const MAX_WALKED = 20_000;

/** "**\/*.cs" vira uma expressão regular sobre o caminho com barras normais. */
export function globToRegExp(pattern: string): RegExp {
  let out = '';
  const given = pattern.replace(/\\/g, '/');
  for (let index = 0; index < given.length; index++) {
    const char = given[index]!;
    if (char === '*') {
      if (given[index + 1] === '*') {
        index++;
        if (given[index + 1] === '/') index++;
        out += '(?:.*/)?' + (given[index + 1] === undefined ? '.*' : '');
      } else out += '[^/]*';
    } else if (char === '?') out += '[^/]';
    else out += /[.+^${}()|[\]]/.test(char) ? `\\${char}` : char;
  }
  // Um padrão sem barra vale para o nome do arquivo em qualquer pasta.
  return new RegExp(given.includes('/') ? `^${out}$` : `(?:^|/)${out}$`, 'i');
}

export interface CodeTools {
  /** Roda uma ferramenta e devolve o texto que a IA vai ler; um pedido fora do lugar volta como erro, nunca como exceção. */
  run(name: string, input: unknown): Promise<{ text: string; isError: boolean; path?: string }>;
}

export async function createCodeTools(roots: readonly string[], options: { signal?: AbortSignal } = {}): Promise<CodeTools> {
  const guard = await readGuard(roots);
  const first = roots[0] ?? '';
  const where = (given: unknown): string => (typeof given === 'string' && given ? (isAbsolute(given) ? given : resolve(first, given)) : '');
  const shown = (path: string): string => {
    for (const root of roots) {
      const inside = relative(root, path);
      if (!inside.startsWith('..') && !isAbsolute(inside)) return join(root, inside).split(sep).join('/');
    }
    return path.split(sep).join('/');
  };
  const allowed = async (path: string): Promise<string | null> => {
    const decision = await guard({ kind: 'read', path });
    return decision.kind === 'approve-once' ? null : decision.feedback;
  };

  /** Os arquivos de uma pasta, sem as que não valem a leitura, até um limite. */
  async function* walk(dir: string): AsyncGenerator<string> {
    let walked = 0;
    const queue = [dir];
    while (queue.length > 0) {
      if (options.signal?.aborted) return;
      const current = queue.shift()!;
      const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (++walked > MAX_WALKED) return;
        const full = join(current, entry.name);
        // Um link pode levar para fora: nunca é seguido.
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (!SKIPPED.has(entry.name.toLowerCase())) queue.push(full);
        } else if (entry.isFile()) yield full;
      }
    }
  }

  async function readText(path: string): Promise<string | null> {
    const handle = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(MAX_FILE_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, MAX_FILE_BYTES, 0);
      const bytes = buffer.subarray(0, bytesRead);
      // Um arquivo com bytes nulos é binário: não é texto para ler.
      if (bytes.includes(0)) return null;
      return bytes.toString('utf8');
    } finally {
      await handle.close();
    }
  }

  const bases = (given: unknown): string[] => (typeof given === 'string' && given ? [where(given)] : [...roots]);

  return {
    async run(name, input) {
      const args = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
      try {
        if (name === 'view') {
          const path = where(args['path']);
          if (!path) return { text: 'Diga o caminho.', isError: true };
          const refused = await allowed(path);
          if (refused) return { text: refused, isError: true };
          const info = await stat(path).catch(() => null);
          if (!info) return { text: 'Esse caminho não existe.', isError: true, path: shown(path) };
          if (info.isDirectory()) {
            const entries = await readdir(path, { withFileTypes: true });
            const lines = entries
              .filter((entry) => !SKIPPED.has(entry.name.toLowerCase()))
              .slice(0, MAX_LISTED)
              .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
            return { text: lines.join('\n') || '(pasta vazia)', isError: false, path: shown(path) };
          }
          const text = await readText(path);
          if (text === null) return { text: 'Arquivo binário: não dá para ler como texto.', isError: true, path: shown(path) };
          const all = text.split(/\r?\n/);
          const start = Math.max(1, Number(args['start_line']) || 1);
          const end = Math.min(all.length, Number(args['end_line']) || start + MAX_LINES - 1, start + MAX_LINES - 1);
          const body = all
            .slice(start - 1, end)
            .map((line, index) => `${start + index}\t${line}`)
            .join('\n');
          const more = end < all.length ? `\n(… o arquivo tem ${all.length} linhas; peça start_line=${end + 1} para continuar)` : '';
          return { text: body + more, isError: false, path: shown(path) };
        }

        if (name === 'grep' || name === 'glob') {
          const pattern = typeof args['pattern'] === 'string' ? args['pattern'] : '';
          if (!pattern) return { text: 'Diga o padrão.', isError: true };
          let search: RegExp;
          try {
            search = name === 'grep' ? new RegExp(pattern, 'i') : globToRegExp(pattern);
          } catch {
            return { text: 'Esse padrão não é uma expressão regular válida.', isError: true };
          }
          const only = name === 'grep' && typeof args['glob'] === 'string' && args['glob'] ? globToRegExp(args['glob']) : null;
          const found: string[] = [];
          for (const base of bases(args['path'])) {
            const refused = await allowed(base);
            if (refused) return { text: refused, isError: true };
            for await (const file of walk(base)) {
              if (found.length >= (name === 'grep' ? MAX_MATCHES : MAX_LISTED)) break;
              const inside = relative(base, file).split(sep).join('/');
              if (name === 'glob') {
                if (search.test(inside)) found.push(shown(file));
                continue;
              }
              if (only && !only.test(inside)) continue;
              const text = await readText(file).catch(() => null);
              if (text === null) continue;
              const lines = text.split(/\r?\n/);
              for (let index = 0; index < lines.length && found.length < MAX_MATCHES; index++) {
                if (search.test(lines[index]!)) found.push(`${shown(file)}:${index + 1}: ${lines[index]!.trim().slice(0, 240)}`);
              }
            }
          }
          return { text: found.length > 0 ? found.join('\n') : 'Nada encontrado.', isError: false };
        }

        return { text: `A ferramenta "${name}" não existe. Use view, grep ou glob.`, isError: true };
      } catch (error) {
        return { text: `Não deu para ler: ${String((error as Error)?.message ?? error).slice(0, 200)}`, isError: true };
      }
    },
  };
}
