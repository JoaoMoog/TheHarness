import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELEASE_NOTES } from '@shared/presentation/textos-whats-new';
import { helpTexts } from '@shared/presentation/textos-help';
import { appVersion, generateGuide, generateReadme, replaceBlock } from '../../scripts/docs';

/**
 * O guia e o README saem da ajuda do app (ideia 16). Com GERAR_DOCS=1
 * (`npm run docs:gerar`) o teste reescreve os dois; sem, ele só confere que
 * estão em dia, para ninguém mudar a ajuda e esquecer o guia.
 */
const write = process.env.GERAR_DOCS === '1';

function check(path: string, generate: (text: string, version: string) => string) {
  const before = readFileSync(path, 'utf8');
  const after = generate(before, appVersion());
  if (write && after !== before) writeFileSync(path, after);
  else expect(after, `${path} está atrasado: rode npm run docs:gerar`).toBe(before);
  return after;
}

describe('guia e README gerados da ajuda', () => {
  it('o README traz a versão atual, todas as Novidades e a ajuda de cada bloco', () => {
    const readme = check('README.md', generateReadme);
    expect(readme).toContain(`Versão atual: **${appVersion()}**`);
    for (const news of RELEASE_NOTES) expect(readme).toContain(`### ${news.version}`);
    expect(readme).toContain(`| ${helpTexts.topics.tasks.title} |`);
    expect(readme).toContain(`**${helpTexts.glossary.terms.subida.term}**`);
  });

  it('o guia diz a versão atual no rodapé e no título, com a ajuda, as novidades e o glossário', () => {
    const guide = check('docs/guia.html', generateGuide);
    expect(guide).toContain(`Maestro ${appVersion()}.`);
    expect(guide).toContain(`<title>Guia do Maestro ${appVersion()}</title>`);
    expect(guide).not.toContain('Maestro 0.11.0');
    expect(guide).toContain(`<h3>${RELEASE_NOTES[0]!.version}</h3>`);
    expect(guide).toContain('<dl class="glossary">');
  });

  it('a troca mexe só entre as marcas e falha sem elas', () => {
    const text = 'antes\n<!-- gerado:x -->\nvelho\n<!-- /gerado:x -->\ndepois';
    expect(replaceBlock(text, 'x', 'novo')).toBe('antes\n<!-- gerado:x -->\nnovo\n<!-- /gerado:x -->\ndepois');
    expect(() => replaceBlock('sem marcas', 'x', 'novo')).toThrow(/marcas/);
  });
});
