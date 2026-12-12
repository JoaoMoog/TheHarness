import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GLOSSARY_ORDER, fold } from '../../src/shared/domain/help/help';
import { helpTexts } from '../../src/shared/presentation/textos-help';

/**
 * Um vocabulário só (0.29.0): cada coisa tem um nome no app, e o glossário é a
 * regra. As palavras em `avoid` de cada palavra do glossário não podem aparecer
 * nos textos que a pessoa lê (`src/shared/presentation`). Os outros nomes que a
 * busca do glossário aceita (`aliases`) e os exemplos do que a pessoa digita
 * ficam de fora, porque são justamente o jeito de achar o nome certo.
 */

const DIR = join(__dirname, '../../src/shared/presentation');
const FILES = [...readdirSync(DIR).filter((name) => name.endsWith('.ts')).map((name) => join(DIR, name)), ...readdirSync(join(DIR, 'format')).map((name) => join(DIR, 'format', name))];

/** Linhas que são o próprio glossário, ou o que a pessoa digita na busca: podem ter as palavras evitadas. */
const ALLOWED_LINE = /^\s*(aliases|avoid):|^\s*import |Dá para mandar:/;

const avoided = GLOSSARY_ORDER.flatMap((id) => (helpTexts.glossary.terms[id] as { avoid?: readonly string[] }).avoid?.map((word) => ({ id, word })) ?? []);

/** O texto de dentro das aspas de uma linha: '...', "..." e `...` (sem as partes ${...}). */
function literals(line: string): string[] {
  const found: string[] = [];
  const pattern = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  // Nomes de variável (PRONTO_ANTES_HML) são nomes técnicos, não texto corrido.
  for (const match of line.matchAll(pattern)) found.push((match[1] ?? match[2] ?? match[3] ?? '').replace(/\$\{[^}]*\}/g, ' ').replace(/\b[A-Z0-9]+(?:_[A-Z0-9]+)+\b/g, ' '));
  return found;
}

function hits(word: string): string[] {
  const wanted = new RegExp(`(^|[^\\p{L}])${fold(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u');
  const out: string[] = [];
  for (const file of FILES) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (ALLOWED_LINE.test(line)) return;
        if (literals(line).some((text) => wanted.test(fold(text)))) out.push(`${file.slice(DIR.length + 1)}:${index + 1}: ${line.trim().slice(0, 120)}`);
      });
  }
  return out;
}

describe('um vocabulário só', () => {
  it('o glossário diz o que não se usa, e as palavras evitadas não são nomes de outra palavra', () => {
    expect(avoided.length).toBeGreaterThan(5);
    const terms = GLOSSARY_ORDER.map((id) => fold(helpTexts.glossary.terms[id].term));
    for (const { word } of avoided) expect(terms).not.toContain(fold(word));
  });

  it.each(avoided.map(({ id, word }) => [word, helpTexts.glossary.terms[id].term]))('os textos não dizem "%s" (o nome é "%s")', (word) => {
    expect(hits(word)).toEqual([]);
  });
});
