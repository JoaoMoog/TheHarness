import { describe, expect, it } from 'vitest';
import type { BrainNote, BrainNoteFile } from '@shared/domain/model';
import { migrate } from '@shared/application/persisted';
import { fileNameOf, fileOf, noteFromFile, noteToFile } from '@shared/domain/brain/brain-file';

const AT = '2026-11-25T13:40:00.000Z';
const FILE_TIME = '2026-11-20T10:00:00.000Z';

function note(extra: Partial<BrainNote> = {}): BrainNote {
  return {
    id: 'nt-mif3ab12',
    text: 'O limite do PIX à noite fica em `src/limites/noturno.ts`, não em `limites.ts`.',
    kind: 'where',
    systemId: 'pix',
    repositoryIds: ['pix-api'],
    paths: ['src/limites/noturno.ts'],
    source: { kind: 'correction', taskId: 't-101', findingId: 'pv-1-2', said: 'O limite fica em src/limites.ts: é só mudar ali.' },
    trust: 'high',
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    uses: 3,
    lastUsedAt: AT,
    checkedAt: AT,
    goodUses: 2,
    ...extra,
  };
}

const read = (contents: string, name = 'nt-mif3ab12-limite.md'): BrainNoteFile => {
  const result = noteFromFile(contents, name, FILE_TIME);
  if (!('note' in result)) throw new Error(`Could not read the file: ${result.problem}`);
  return result.note;
};

describe('uma nota como arquivo Markdown', () => {
  it('escreve um cabeçalho que uma pessoa consegue ler, e lê de volta a mesma nota, sem as contagens', () => {
    const written = noteToFile(fileOf(note()));
    expect(written).toBe(
      [
        '---',
        'id: nt-mif3ab12',
        'tipo: onde-fica',
        'sistema: pix',
        'repositorios: [pix-api]',
        'caminhos: [src/limites/noturno.ts]',
        'fonte: correcao',
        'tarefa: t-101',
        'achado: pv-1-2',
        'a-ia-tinha-dito: "O limite fica em src/limites.ts: é só mudar ali."',
        'confianca: alta',
        'estado: ativa',
        `criada: ${AT}`,
        `atualizada: ${AT}`,
        '---',
        '',
        'O limite do PIX à noite fica em `src/limites/noturno.ts`, não em `limites.ts`.',
        '',
      ].join('\n'),
    );
    expect(read(written)).toEqual(fileOf(note()));
  });

  it('guarda o que precisa de aspas, uma nota à espera da pessoa e o que o app não conhece', () => {
    const odd = fileOf(
      note({
        kind: 'how-it-works',
        repositoryIds: ['portal api', 'x,y'],
        paths: ['src/Pasta com espaço/a.ts', '#raro'],
        source: { kind: 'message', by: 'Marina Duarte' },
        trust: 'low',
        status: 'review',
        review: { why: 'conflict', with: 'nt-other' },
        replacedBy: undefined,
        extra: { tags: '[pix, limite]', links: '\n  - https://wiki/pix\n  - https://wiki/limite' },
      }),
    );
    const written = noteToFile(odd);
    expect(written).toContain('repositorios: [portal api, "x,y"]');
    expect(written).toContain('caminhos: [src/Pasta com espaço/a.ts, "#raro"]');
    expect(written).toContain('quem-disse: Marina Duarte');
    expect(written).toContain('estado: para-conferir\nconferir: conflito\nconferir-com: nt-other');
    expect(written).toContain('tags: [pix, limite]\nlinks:\n  - https://wiki/pix\n  - https://wiki/limite\n---');
    expect(read(written)).toEqual(odd);

    const gone = fileOf(note({ status: 'review', review: { why: 'missing-path', path: 'src/velho.ts' } }));
    expect(read(noteToFile(gone))).toEqual(gone);
    const replaced = fileOf(note({ status: 'replaced', replacedBy: 'nt-new' }));
    expect(read(noteToFile(replaced))).toEqual(replaced);
  });

  it('lê um cabeçalho digitado por uma pessoa: acentos, maiúsculas, listas uma por linha, comentários, fins de linha do Windows', () => {
    const typed = [
      '﻿---',
      'Tipo: Como fazer',
      'Sistema: portal',
      'Repositórios:',
      '  - portal-api',
      '  - "portal-web"',
      'Caminhos: src/Reports  # a pasta dos PDFs',
      '# uma linha de comentário',
      'Confiança: Média',
      'Estado: Ativa',
      'Criada: 2026-11-24',
      '---',
      '',
      'Para gerar um PDF de teste, rode o job "Reports" com a data de ontem.',
      '',
    ].join('\r\n');
    expect(read(typed, 'nt-abc123-pdf-teste.md')).toEqual({
      id: 'nt-abc123',
      text: 'Para gerar um PDF de teste, rode o job "Reports" com a data de ontem.',
      kind: 'how-to',
      systemId: 'portal',
      repositoryIds: ['portal-api', 'portal-web'],
      paths: ['src/Reports'],
      source: { kind: 'file' },
      trust: 'medium',
      status: 'active',
      createdAt: '2026-11-24T00:00:00.000Z',
      updatedAt: '2026-11-24T00:00:00.000Z',
    });
  });

  it('trata um arquivo sem cabeçalho como uma nota que a pessoa escreveu, com o nome do arquivo', () => {
    expect(read('A homologação do Portal cai às 22h para backup.\n', 'Homologação à noite.md')).toEqual({
      id: 'nt-homologacao-noite',
      text: 'A homologação do Portal cai às 22h para backup.',
      kind: 'how-it-works',
      repositoryIds: [],
      paths: [],
      source: { kind: 'file' },
      trust: 'high',
      status: 'active',
      createdAt: FILE_TIME,
      updatedAt: FILE_TIME,
    });
  });

  it('não lê um cabeçalho quebrado nem um arquivo sem palavras, para que o app nunca escreva por cima deles', () => {
    expect(noteFromFile('---\ntipo: cuidado\nSem fim do cabeçalho\n', 'x.md', FILE_TIME)).toEqual({ problem: 'header' });
    expect(noteFromFile('---\ntipo: cuidado\n---\n', 'x.md', FILE_TIME)).toEqual({ problem: 'empty' });
    expect(noteFromFile('---\ntipo cuidado sem dois pontos\n---\nTexto.', 'x.md', FILE_TIME)).toEqual({ problem: 'header' });
    expect(noteFromFile('   \n', 'x.md', FILE_TIME)).toEqual({ problem: 'empty' });
  });

  it('resolve uma nota à espera sem motivo, e as palavras que não conhece', () => {
    const settled = read('---\nid: nt-1\nestado: para conferir\ntipo: algo novo\nconfianca: altíssima\nfonte: mensagem\n---\nTexto.\n');
    expect(settled).toMatchObject({ status: 'active', kind: 'how-it-works', trust: 'low', source: { kind: 'message' } });
    expect(settled).not.toHaveProperty('review');
  });

  it('dá ao arquivo o nome do id e das primeiras palavras da nota', () => {
    expect(fileNameOf(note())).toBe('nt-mif3ab12-limite-pix-noite-fica-src-limites.md');
    expect(fileNameOf({ id: 'nt-a/b', text: '!!!' })).toBe('nt-a-b.md');
  });
});

describe('notas de antes da 0.9.0', () => {
  it('descobrem o que são pelo achado de onde vieram', () => {
    const finding = (id: string, section: string, verdict: unknown) => ({ id, section, text: 'A IA disse.', verdict });
    const state = migrate({
      version: 4,
      tasks: [
        {
          id: 't-1',
          title: 'Tarefa',
          prevalidation: {
            runId: 'pv-1',
            status: 'done',
            startedAt: AT,
            findings: [finding('pv-1-1', 'where', { kind: 'wrong', correction: 'No portal-api.' }), finding('pv-1-2', 'questions', { kind: 'answered', answer: 'Só agendados.' }), finding('pv-1-3', 'risks', { kind: 'wrong', correction: 'Cuidado com o lote.' })],
            usedNoteIds: [],
            codeRead: [],
          },
        },
      ],
      brain: [
        { id: 'nt-1', text: 'No portal-api.', systemId: 'portal', repositoryIds: ['portal-api'], paths: ['src'], from: { taskId: 't-1', findingId: 'pv-1-1', said: 'A IA disse.' }, createdAt: AT, updatedAt: AT, uses: 2 },
        { id: 'nt-2', text: 'Só agendados.', repositoryIds: [], paths: [], from: { taskId: 't-1', findingId: 'pv-1-2' }, createdAt: AT, updatedAt: AT, uses: 0 },
        { id: 'nt-3', text: 'Cuidado com o lote.', repositoryIds: [], paths: [], from: { taskId: 't-1', findingId: 'pv-1-3' }, createdAt: AT, updatedAt: AT, uses: 0 },
        { id: 'nt-4', text: 'Da tarefa que sumiu.', repositoryIds: [], paths: [], from: { taskId: 't-9' }, createdAt: AT, updatedAt: AT, uses: 0 },
        { id: 'nt-5', text: 'Escrita à mão.', repositoryIds: [], paths: [], createdAt: AT, updatedAt: AT, uses: 1, lastUsedAt: AT },
      ],
    });
    expect(state.oldBrain!.map(({ id, kind, source, trust, status }) => ({ id, kind, source: source.kind, trust, status }))).toEqual([
      { id: 'nt-1', kind: 'where', source: 'correction', trust: 'high', status: 'active' },
      { id: 'nt-2', kind: 'how-it-works', source: 'answer', trust: 'high', status: 'active' },
      { id: 'nt-3', kind: 'careful', source: 'correction', trust: 'high', status: 'active' },
      { id: 'nt-4', kind: 'how-it-works', source: 'correction', trust: 'high', status: 'active' },
      { id: 'nt-5', kind: 'how-it-works', source: 'taught', trust: 'high', status: 'active' },
    ]);
    expect(state.oldBrain![0]).toMatchObject({ source: { taskId: 't-1', findingId: 'pv-1-1', said: 'A IA disse.' }, uses: 2 });
    expect(state.oldBrain![0]).not.toHaveProperty('from');
  });
});
