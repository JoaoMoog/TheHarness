/**
 * O pacote de banco: os scripts de uma entrega num arquivo só, na ordem em
 * que rodam, para quem abre a H (homologação) ou a N (produção). Em dev o
 * desenvolvedor roda direto; nos outros ambientes o banco muda por pacote.
 * O Maestro só monta o arquivo: os agentes nunca rodam nada no banco. A volta
 * de cada script vai junto, comentada, para ninguém rodar sem querer. Puro:
 * quem lê o Git é `application/delivery/db-package`.
 */

export type DbPackageEnvironment = 'hml' | 'prod';

export interface DbPackageScript {
  repository: string;
  path: string;
  text: string;
  /** O texto veio cortado (o Git deste computador lê até um limite). */
  cut?: boolean;
  /** O script que desfaz: o texto, ou só o caminho do arquivo de volta no repositório. */
  revert?: { text?: string; path?: string };
}

export interface DbPackage {
  environment: DbPackageEnvironment;
  /** "H" ou "N". */
  letter: string;
  fileName: string;
  text: string;
  scripts: Array<{ repository: string; path: string; cut: boolean; revert: boolean }>;
}

export interface DbPackageWords {
  letter: Record<DbPackageEnvironment, string>;
  file: {
    header: (letter: string, where: string, name: string) => string;
    cards: string;
    made: (when: string) => string;
    order: string;
    script: (index: number, total: number, where: string) => string;
    cut: string;
    revert: string;
    noRevert: string;
    where: Record<DbPackageEnvironment, string>;
  };
}

/** A ordem de rodar: por repositório, e dentro dele pelo nome (as migrações começam pela data ou pelo número). */
export function packageOrder(scripts: readonly DbPackageScript[], repositories: readonly string[]): DbPackageScript[] {
  const rank = (repository: string): number => {
    const index = repositories.indexOf(repository);
    return index < 0 ? repositories.length : index;
  };
  return [...scripts].sort((a, b) => rank(a.repository) - rank(b.repository) || a.path.localeCompare(b.path, 'en', { numeric: true }));
}

const comment = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => `-- ${line}`)
    .join('\n');

/** O nome do arquivo: "N-release-2026-12-15-1100.sql", sem nada que o Windows recuse. */
export const packageFileName = (letter: string, name: string): string => `${letter}-${name.replace(/^release\//, 'release-').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')}.sql`;

export function buildDbPackage(input: {
  environment: DbPackageEnvironment;
  name: string;
  at: string;
  when: (iso: string) => string;
  cards: Array<{ cardId?: number; title: string }>;
  scripts: readonly DbPackageScript[];
  repositories: readonly string[];
  words: DbPackageWords;
}): DbPackage {
  const { environment, words } = input;
  const letter = words.letter[environment];
  const f = words.file;
  const ordered = packageOrder(input.scripts, input.repositories);
  const lines: string[] = [
    `-- ${f.header(letter, f.where[environment], input.name)}`,
    `-- ${f.made(input.when(input.at))}`,
    `-- ${f.cards}: ${input.cards.map((card) => `${card.cardId !== undefined ? `#${card.cardId} ` : ''}${card.title}`).join('; ')}`,
    '--',
    `-- ${f.order}:`,
    ...ordered.map((script, index) => `--   ${index + 1}. ${script.repository}: ${script.path}`),
    '',
  ];
  for (const [index, script] of ordered.entries()) {
    lines.push(`-- ==== ${f.script(index + 1, ordered.length, `${script.repository}: ${script.path}`)} ====`);
    if (script.cut) lines.push(`-- ${f.cut}`);
    lines.push(script.text.trimEnd(), '');
  }
  const reverts = [...ordered].reverse();
  if (reverts.length > 0) {
    lines.push(`-- ==== ${f.revert} ====`);
    for (const script of reverts) {
      lines.push(`-- ${script.repository}: ${script.path}`);
      if (script.revert?.text) lines.push(comment(script.revert.text.trimEnd()));
      else if (script.revert?.path) lines.push(`-- -> ${script.revert.path}`);
      else lines.push(`-- ${f.noRevert}`);
      lines.push('');
    }
  }
  return {
    environment,
    letter,
    fileName: packageFileName(letter, input.name),
    text: lines.join('\n'),
    scripts: ordered.map((script) => ({ repository: script.repository, path: script.path, cut: Boolean(script.cut), revert: Boolean(script.revert?.text || script.revert?.path) })),
  };
}
