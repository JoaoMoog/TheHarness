import type { EnvironmentId, RepositoryDef, Task } from '../model';

/** Nomes que o app dá às coisas que cria, sempre do mesmo jeito. */

const MAX_SLUG = 40;

/** Palavras que não dizem nada num nome: "Limite do PIX por horário" vira "limite-pix-horario". */
export const SMALL_WORDS: ReadonlySet<string> = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas',
  'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'por', 'para', 'pra', 'ao', 'aos', 'com', 'e',
]);

/** Minúsculas, sem acentos, separadas em palavras de letras e dígitos. */
export function plainWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * "Erro ao gerar a 2ª via" → "erro-gerar-2a-via": minúsculas, sem acentos, sem
 * palavras pequenas, unidas por hífens, e nunca cortado no meio de uma palavra.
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
 * Como uma tarefa é escrita num endereço: o número do card quando ela tem um,
 * o próprio id enquanto ela só existe neste computador.
 */
export function taskRef(task: Pick<Task, 'id' | 'cardId'>): string {
  return task.cardId !== undefined ? String(task.cardId) : task.id;
}

/** A tarefa para onde um endereço aponta. As duas formas valem, para um link sobreviver à tarefa ganhar um card. */
export function findTask<T extends Pick<Task, 'id' | 'cardId'>>(tasks: readonly T[], ref: string): T | undefined {
  return tasks.find((task) => task.id === ref || (task.cardId !== undefined && String(task.cardId) === ref));
}

/**
 * "5133-filtro-centro-custo": o número do card o torna único, as palavras o
 * tornam legível. Sem card ainda, as palavras ficam sozinhas.
 */
export function taskSlug(cardId: number | undefined, title: string): string {
  const slug = slugify(title);
  if (cardId === undefined) return slug || 'tarefa';
  return slug ? `${cardId}-${slug}` : String(cardId);
}

/** A branch que o app sugere para uma tarefa, por exemplo `feature/4521-limite-pix-horario`. */
export function taskBranchName(cardId: number | undefined, title: string): string {
  return `feature/${taskSlug(cardId, title)}`;
}

/**
 * Se o git aceita isto como nome de branch. A pessoa pode digitar o nome que
 * quiser, então o app confere antes de tentar criar. Segue `git check-ref-format`.
 */
export function isValidBranchName(name: string): boolean {
  if (!name || name === '@') return false;
  // Espaços, caracteres de controle e os caracteres que o git reserva.
  if (/[\s\u0000-\u001f\u007f~^:?*[\\]/.test(name)) return false;
  if (name.includes('..') || name.includes('@{') || name.includes('//')) return false;
  if (name.startsWith('/') || name.endsWith('/') || name.endsWith('.')) return false;
  return name.split('/').every((part) => !part.startsWith('.') && !part.endsWith('.lock'));
}

const LINKING_WORDS = new Set(['da', 'das', 'de', 'do', 'dos', 'e']);

/**
 * Duas letras que representam uma pessoa ou um grupo: "Marina Duarte" → "MD",
 * "Equipe de conciliação" → "EC". O que vem entre parênteses é uma observação,
 * não parte do nome.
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

/**
 * De onde uma branch parte, escolhido na hora: a de um ambiente (resolvida em
 * cada repositório pelo nome que ele usa) ou uma branch qualquer, com o mesmo
 * nome em todos.
 */
export type BranchFrom = { environment: EnvironmentId } | { branch: string };

/** Feature nova e correção de bug quase sempre partem do que está em produção. */
export const DEFAULT_START_FROM: BranchFrom = { environment: 'prod' };

/**
 * A branch de onde a tarefa nasce num repositório. Produção é a branch de
 * produção descoberta sozinha, ou a padrão do repositório no Azure; um
 * ambiente que o repositório não tem cai em produção.
 */
export function startBaseOf(repository: Pick<RepositoryDef, 'environmentBranches' | 'baseBranch'>, from: BranchFrom = DEFAULT_START_FROM): string {
  if ('branch' in from) return from.branch.trim();
  const prod = repository.environmentBranches.prod || repository.baseBranch;
  return from.environment === 'prod' ? prod : repository.environmentBranches[from.environment] || prod;
}
