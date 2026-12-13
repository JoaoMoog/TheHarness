import { readFileSync } from 'node:fs';
import { GLOSSARY_ORDER, TOPIC_TERMS, type HelpTopicId } from '../src/shared/domain/help/help';
import { helpTexts } from '../src/shared/presentation/textos-help';
import { RELEASE_NOTES } from '../src/shared/presentation/textos-whats-new';

/**
 * O guia (docs/guia.html) e o README saem da ajuda do próprio app: os "?" de
 * cada bloco, o glossário e as Novidades da versão. Só o que fica entre as
 * marcas `<!-- gerado:NOME -->` e `<!-- /gerado:NOME -->` é escrito aqui; o
 * resto dos arquivos continua à mão. `npm run docs:gerar` reescreve; o teste
 * tests/unit/docs-gerados.test.ts falha quando alguém muda a ajuda e esquece.
 */

/** Quantas versões o guia mostra em "O que mudou". O README mostra todas. */
export const GUIDE_VERSIONS = 5;

export function appVersion(packageJson = readFileSync('package.json', 'utf8')): string {
  return (JSON.parse(packageJson) as { version: string }).version;
}

const TOPIC_ORDER = Object.keys(TOPIC_TERMS) as HelpTopicId[];
const SALA_BLOCKS = TOPIC_ORDER.slice(0, TOPIC_ORDER.indexOf('wiki'));

function topicsOf(ids: readonly HelpTopicId[]) {
  return ids.map((id) => helpTexts.topics[id]).filter((topic) => topic !== undefined);
}

const otherTopics = () => TOPIC_ORDER.filter((id) => !SALA_BLOCKS.includes(id));

function terms() {
  return GLOSSARY_ORDER.map((id) => helpTexts.glossary.terms[id]);
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Troca o que está entre as marcas de `name`. Sem as marcas, o arquivo está errado: falha. */
export function replaceBlock(text: string, name: string, content: string): string {
  const start = `<!-- gerado:${name} -->`;
  const end = `<!-- /gerado:${name} -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from < 0 || to < from) throw new Error(`Faltam as marcas ${start} … ${end}`);
  return `${text.slice(0, from + start.length)}\n${content}\n${text.slice(to)}`;
}

// ---- README -----------------------------------------------------------------

export function readmeVersions(version: string): string {
  const lines = [
    `> Gerado da ajuda do app (\`npm run docs:gerar\`). Versão atual: **${version}**.`,
    '',
    'O que cada versão trouxe, nas mesmas palavras da janela "Novidades da versão" do app.',
    'As versões até a 0.18.0 estão na tabela "Rodadas até a 0.18.0", logo abaixo.',
    '',
  ];
  for (const news of RELEASE_NOTES) {
    lines.push(`### ${news.version}`, '');
    for (const item of news.items) lines.push(`- **${item.title}.** ${item.text}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export function readmeHelp(): string {
  const lines = [
    '> Gerado da ajuda do app: é o mesmo texto do botão "?" de cada bloco.',
    '',
    '#### Na Sala de controle',
    '',
    '| Bloco | O que mostra | O que fazer |',
    '| --- | --- | --- |',
    ...topicsOf(SALA_BLOCKS).map((topic) => `| ${cell(topic.title)} | ${cell(topic.what)} | ${cell(topic.todo)} |`),
    '',
    '#### Nas outras telas',
    '',
    '| Onde | O que mostra | O que fazer |',
    '| --- | --- | --- |',
    ...topicsOf(otherTopics()).map((topic) => `| ${cell(topic.title)} | ${cell(topic.what)} | ${cell(topic.todo)} |`),
    '',
    '#### Glossário',
    '',
    ...terms().map((term) => `- **${term.term}**: ${term.meaning}`),
  ];
  return lines.join('\n');
}

export function generateReadme(text: string, version: string): string {
  return replaceBlock(replaceBlock(text, 'versoes', readmeVersions(version)), 'ajuda', readmeHelp());
}

// ---- Guia -------------------------------------------------------------------

function guideTable(ids: readonly HelpTopicId[], first: string): string {
  const rows = topicsOf(ids).map(
    (topic) => `<tr><td>${escapeHtml(topic.title)}</td><td>${escapeHtml(topic.what)}</td><td>${escapeHtml(topic.todo)}</td></tr>`,
  );
  return [
    '<div class="scroll"><table class="help">',
    `<thead><tr><th scope="col">${first}</th><th scope="col">O que mostra</th><th scope="col">O que fazer</th></tr></thead>`,
    '<tbody>',
    ...rows,
    '</tbody></table></div>',
  ].join('\n');
}

export function guideHelp(): string {
  return [
    '<p>O mesmo texto do botão <b>?</b> ao lado de cada bloco no app.</p>',
    '<h3>Na Sala de controle</h3>',
    guideTable(SALA_BLOCKS, 'Bloco'),
    '<h3 style="margin-top:1.4em">Nas outras telas</h3>',
    guideTable(otherTopics(), 'Onde'),
  ].join('\n');
}

export function guideGlossary(): string {
  return [
    `<p>${escapeHtml(helpTexts.glossary.intro)}</p>`,
    '<dl class="glossary">',
    ...terms().map((term) => `<dt>${escapeHtml(term.term)}</dt><dd>${escapeHtml(term.meaning)}</dd>`),
    '</dl>',
  ].join('\n');
}

export function guideNews(): string {
  const parts = ['<p>As últimas versões, nas palavras da janela "Novidades da versão" do app.</p>'];
  for (const news of RELEASE_NOTES.slice(0, GUIDE_VERSIONS)) {
    parts.push(`<h3>${escapeHtml(news.version)}</h3>`, '<ul class="news">');
    for (const item of news.items) parts.push(`<li><b>${escapeHtml(item.title)}.</b> ${escapeHtml(item.text)}</li>`);
    parts.push('</ul>');
  }
  return parts.join('\n');
}

export function guideFooter(version: string): string {
  return `Maestro ${escapeHtml(version)}. Este guia sai da ajuda do próprio app. Para quem desenvolve: o README do repositório explica cada versão, os comandos e como o código está organizado.`;
}

export function generateGuide(text: string, version: string): string {
  let out = replaceBlock(text, 'ajuda', guideHelp());
  out = replaceBlock(out, 'glossario', guideGlossary());
  out = replaceBlock(out, 'novidades', guideNews());
  out = replaceBlock(out, 'rodape', guideFooter(version));
  return out.replace(/<title>Guia do Maestro[^<]*<\/title>/, `<title>Guia do Maestro ${escapeHtml(version)}</title>`);
}
