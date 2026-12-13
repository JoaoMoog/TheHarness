import { describe, expect, it } from 'vitest';
import { GLOSSARY_ORDER, TOPIC_TERMS, fold, searchGlossary } from '../../src/shared/domain/help/help';
import { emptyCause } from '../../src/shared/domain/help/empty';
import { NEWS_WALK_MAX, catchUp, compareVersions, groupNews, newsWalk, shouldShowNews, unseenNews } from '../../src/shared/domain/help/whats-new';
import { helpTexts } from '../../src/shared/presentation/textos-help';
import { RELEASE_NOTES } from '../../src/shared/presentation/textos-whats-new';
import pkg from '../../package.json';

const entries = GLOSSARY_ORDER.map((id) => ({ id, ...helpTexts.glossary.terms[id] }));

describe('"O que é isso?" e o glossário', () => {
  it('cada bloco tem as duas frases (o que mostra e o que fazer) e só cita palavras do glossário', () => {
    for (const [topic, terms] of Object.entries(TOPIC_TERMS)) {
      const text = helpTexts.topics[topic as keyof typeof helpTexts.topics];
      expect(text.what.length, topic).toBeGreaterThan(20);
      expect(text.todo.length, topic).toBeGreaterThan(20);
      for (const term of terms) expect(GLOSSARY_ORDER).toContain(term);
    }
  });

  it('o glossário tem as palavras pedidas: Subida, Subir para homologação, Congelamento, Cérebro, Fluxo de agentes, Tarefa, Entrega', () => {
    const names = entries.map((entry) => entry.term);
    expect(names).toEqual(expect.arrayContaining(['Subida', 'Subir para homologação', 'Congelamento', 'Cérebro', 'Fluxo de agentes', 'Tarefa', 'Entrega']));
    expect(new Set(GLOSSARY_ORDER).size).toBe(GLOSSARY_ORDER.length);
  });

  it('a busca ignora acentos e acha pelos outros nomes', () => {
    expect(fold('  Promoção ')).toBe('promocao');
    expect(searchGlossary(entries, 'promocao')[0]?.id).toBe('promocao');
    expect(searchGlossary(entries, 'deploy').map((entry) => entry.id)).toEqual(['subida']);
    expect(searchGlossary(entries, 'freeze')[0]?.id).toBe('congelamento');
  });

  it('quem tem o nome que começa com a busca vem antes de quem só a cita', () => {
    const found = searchGlossary(entries, 'homolog').map((entry) => entry.id);
    expect(found[0]).toBe('homologacao');
    expect(found).toContain('promocao');
  });

  it('busca vazia mostra tudo, na ordem do glossário', () => {
    expect(searchGlossary(entries, '  ').map((entry) => entry.id)).toEqual([...GLOSSARY_ORDER]);
    expect(searchGlossary(entries, 'xyzw')).toEqual([]);
  });
});

describe('telas vazias que ensinam', () => {
  it('diz qual conexão falta, a mais importante primeiro', () => {
    expect(emptyCause(['azure', 'ai'], [])).toEqual({ kind: 'connect', need: 'azure' });
    expect(emptyCause(['azure', 'ai'], [{ id: 'azure', status: 'connected' }])).toEqual({ kind: 'connect', need: 'ai' });
  });

  it('a IA é o Copilot (a AWS não serve de IA), e uma conexão com problema conta como faltando', () => {
    expect(emptyCause(['ai'], [{ id: 'copilot', status: 'connected' }])).toEqual({ kind: 'quiet' });
    expect(emptyCause(['ai'], [{ id: 'bedrock', status: 'connected' }])).toEqual({ kind: 'connect', need: 'ai' });
    expect(emptyCause(['azure'], [{ id: 'azure', status: 'attention' }])).toEqual({ kind: 'connect', need: 'azure' });
  });

  it('sem nada faltando, é só que não há nada ainda', () => {
    expect(emptyCause([], [])).toEqual({ kind: 'quiet' });
  });
});

describe('novidades desta versão', () => {
  const notes = [
    { version: '0.17.0', items: ['a'] },
    { version: '0.18.0', items: ['b'] },
    { version: '0.18.1', items: [] },
    { version: '0.19.0', items: ['c'] },
    { version: '0.20.0', items: ['futuro'] },
  ];

  it('compara versões número por número, não como texto', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.19.0', '0.19.0')).toBe(0);
    expect(compareVersions('0.18.1', '0.19.0')).toBeLessThan(0);
  });

  it('mostra as versões depois da última vista, até a atual, da mais nova para a mais velha', () => {
    expect(unseenNews(notes, '0.19.0', '0.17.0').map((each) => each.version)).toEqual(['0.19.0', '0.18.0']);
  });

  it('quem nunca viu vê só as da versão atual; quem já viu a atual não vê nada', () => {
    expect(unseenNews(notes, '0.19.0', null).map((each) => each.version)).toEqual(['0.19.0']);
    expect(unseenNews(notes, '0.19.0', '0.19.0')).toEqual([]);
  });

  it('quem pulou versões recebe um resumo só, da mais nova para a mais velha, sem repetir título', () => {
    const skipped = [
      { version: '0.27.0', items: [{ title: 'A', place: 'x' }, { title: 'Repete', place: 'y' }] },
      { version: '0.29.0', items: [{ title: 'C', place: 'y' }, { title: 'repete ', place: 'x' }] },
      { version: '0.28.0', items: [] },
    ];
    const summary = catchUp(skipped, (item) => item.title);
    expect(summary.versions).toEqual(['0.29.0', '0.27.0']);
    expect(summary.items.map((item) => item.title)).toEqual(['C', 'repete ', 'A']);
    expect(groupNews(summary.items, (item) => item.place, ['x', 'y', 'z']).map((group) => [group.key, group.items.length])).toEqual([
      ['x', 2],
      ['y', 1],
    ]);
  });

  it('o passeio das novidades passa uma vez por lugar, pula o que não tem lugar e é curto', () => {
    const items = ['a', 'b', 'a', null, 'c', 'd', 'e', 'f', 'g', 'h'].map((place, index) => ({ place, index }));
    const walk = newsWalk(items, (item) => item.place);
    expect(walk).toHaveLength(NEWS_WALK_MAX);
    expect(walk[0]).toEqual({ key: 'a', items: [items[0], items[2]] });
    expect(walk.map((stop) => stop.key)).not.toContain(null);
  });

  it('as notas da versão atual existem, e a versão do app tem notas', () => {
    expect(RELEASE_NOTES.some((each) => each.version === '0.29.0' && each.items.length > 0)).toBe(true);
  });

  it('não abre sozinha para robôs nem sem nada novo', () => {
    expect(shouldShowNews({ unseen: 1, automated: false })).toBe(true);
    expect(shouldShowNews({ unseen: 1, automated: true })).toBe(false);
    expect(shouldShowNews({ unseen: 0, automated: false })).toBe(false);
  });

  it('a versão do app tem notas de versão, e nenhuma nota é de uma versão futura', () => {
    expect(RELEASE_NOTES.some((each) => each.version === pkg.version)).toBe(true);
    for (const each of RELEASE_NOTES) expect(compareVersions(each.version, pkg.version)).toBeLessThanOrEqual(0);
  });
});
