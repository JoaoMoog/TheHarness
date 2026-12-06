import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BrainEvent, BrainNoteFile } from '@shared/domain/model';
import type { BrainOutside, BrainStore } from '@shared/application/brain/brain-store';
import { noteToFile } from '@shared/domain/brain/brain-file';
import { createBrainFolder } from '../../src/main/persistence/brain-store';

const AT = '2026-11-25T13:40:00.000Z';

function note(id: string, text: string, extra: Partial<BrainNoteFile> = {}): BrainNoteFile {
  return {
    id,
    text,
    kind: 'how-it-works',
    repositoryIds: [],
    paths: [],
    source: { kind: 'taught' },
    trust: 'high',
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    ...extra,
  };
}

const event = (id: string, at: string, noteId: string, extra: Partial<BrainEvent> = {}): BrainEvent => ({
  id,
  at,
  action: 'added',
  by: 'person',
  why: 'Você ensinou.',
  noteId,
  after: note(noteId, `Texto de ${noteId}`),
  ...extra,
});

async function folder(now = new Date(2026, 10, 25, 9, 0)) {
  const base = await mkdtemp(join(tmpdir(), 'cerebro-'));
  const dir = join(base, 'cerebro');
  const backups = join(base, 'backups');
  const make = (): BrainStore => createBrainFolder({ dir, backups, now: () => now, settleMs: 20, lookAgainMs: 60_000 });
  return { dir, backups, notes: join(dir, 'notas'), make };
}

/** Espera a próxima coisa que a pasta ouvir. */
function heard(store: BrainStore): { next: () => Promise<BrainOutside>; stop: () => void } {
  const queue: BrainOutside[] = [];
  let wake: (() => void) | null = null;
  const stop = store.watch!((outside) => {
    queue.push(outside);
    wake?.();
  });
  return {
    stop,
    next: async () => {
      const deadline = Date.now() + 5000;
      while (queue.length === 0) {
        if (Date.now() > deadline) throw new Error('Nothing was heard.');
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, 50);
        });
      }
      return queue.shift()!;
    },
  };
}

describe('o Cérebro numa pasta', () => {
  it('escreve um arquivo Markdown por nota, o diário por mês e o índice, e lê tudo de volta', async () => {
    const { dir, notes, make } = await folder();
    const store = make();
    expect(await store.load('2026-11-18T00:00:00.000Z')).toEqual({ notes: [], journal: [], unreadable: [] });

    const pdf = note('nt-a1', 'Todo PDF do Portal é gerado no portal-api, na pasta Reports.', { kind: 'where', systemId: 'portal' });
    await store.save({
      notes: [pdf, note('nt-b2', 'Marina é a dona do produto.', { kind: 'who' })],
      removed: [],
      events: [event('be-1', '2026-10-30T10:00:00.000Z', 'nt-a1'), event('be-2', AT, 'nt-b2')],
      pages: [{ path: 'LEIA-ME.md', text: '# Cérebro do Harness\n' }],
    });
    expect((await readdir(notes)).sort()).toEqual(['nt-a1-todo-pdf-portal-gerado-portal-api-pasta.md', 'nt-b2-marina-dona-produto.md']);
    expect(await readFile(join(notes, 'nt-a1-todo-pdf-portal-gerado-portal-api-pasta.md'), 'utf8')).toBe(noteToFile(pdf));
    expect((await readdir(join(dir, 'diario'))).sort()).toEqual(['2026-10.jsonl', '2026-11.jsonl']);
    expect(await readFile(join(dir, 'LEIA-ME.md'), 'utf8')).toBe('# Cérebro do Harness\n');

    const again = await make().load('2026-11-18T00:00:00.000Z');
    expect(again.notes.map((each) => each.id).sort()).toEqual(['nt-a1', 'nt-b2']);
    expect(again.notes.find((each) => each.id === 'nt-a1')).toEqual(pdf);
    // Só o que é recente o bastante para mostrar; uma linha cortada no meio é pulada.
    await writeFile(join(dir, 'diario', '2026-11.jsonl'), `${await readFile(join(dir, 'diario', '2026-11.jsonl'), 'utf8')}{"id":"be-3","at":"2026-11-2`);
    expect((await make().load('2026-11-18T00:00:00.000Z')).journal.map((each) => each.id)).toEqual(['be-2']);
    expect((await make().load('2026-10-01T00:00:00.000Z')).journal.map((each) => each.id)).toEqual(['be-2', 'be-1']);
  });

  it('não escreve uma nota de novo quando só as contagens mudaram, nem arruma um arquivo que a pessoa escreveu', async () => {
    const { notes, make } = await folder();
    const store = make();
    await store.load(AT);
    const pdf = note('nt-a1', 'Todo PDF é gerado no portal-api.');
    await store.save({ notes: [pdf], removed: [], events: [] });
    const name = (await readdir(notes))[0]!;
    // A pessoa reescreve o cabeçalho do jeito dela: mesma nota, outras palavras.
    const theirs = '---\nId: nt-a1\nTipo: Como funciona\nConfiança: Alta\nFonte: Ensinada\nEstado: Ativa\nCriada: 2026-11-25T13:40:00.000Z\n---\nTodo PDF é gerado no portal-api.\n';
    const listening = heard(store);
    await writeFile(join(notes, name), theirs);
    const outside = await listening.next();
    listening.stop();
    expect(outside.notes).toEqual([pdf]);
    await store.save({ notes: [pdf], removed: [], events: [] });
    expect(await readFile(join(notes, name), 'utf8')).toBe(theirs);
  });

  it('ouve notas mudadas, adicionadas, copiadas, renomeadas e removidas fora do app', async () => {
    const { notes, make } = await folder();
    const store = make();
    await store.load(AT);
    await store.save({ notes: [note('nt-a1', 'Primeira versão.'), note('nt-b2', 'Outra nota.')], removed: [], events: [] });
    const [first, second] = (await readdir(notes)).sort();
    const listening = heard(store);

    await writeFile(join(notes, first!), noteToFile(note('nt-a1', 'Segunda versão, feita no editor.')));
    expect((await listening.next()).notes).toEqual([note('nt-a1', 'Segunda versão, feita no editor.')]);

    await writeFile(join(notes, 'ideia solta.md'), 'A homologação cai às 22h.\n');
    const added = (await listening.next()).notes;
    expect(added).toMatchObject([{ id: 'nt-ideia-solta', text: 'A homologação cai às 22h.', source: { kind: 'file' } }]);

    // Uma cópia de uma nota mantém no cabeçalho o id da original: ela vira uma nota própria.
    await writeFile(join(notes, 'copia.md'), await readFile(join(notes, second!), 'utf8'));
    expect((await listening.next()).notes.map((each) => each.id)).toEqual(['nt-b2-2']);

    // Uma nota que mudou de nome é a mesma nota.
    await rename(join(notes, first!), join(notes, 'renomeada.md'));
    const moved = await listening.next();
    expect(moved.removed).toEqual([]);
    expect(moved.notes.map((each) => each.id)).toEqual(['nt-a1']);

    await rm(join(notes, 'renomeada.md'));
    expect(await listening.next()).toEqual({ notes: [], removed: ['nt-a1'], unreadable: [] });
    listening.stop();
  });

  it('não mexe num arquivo que não consegue ler, e o retoma depois que ele é consertado', async () => {
    const { notes, make } = await folder();
    const store = make();
    await store.load(AT);
    await store.save({ notes: [note('nt-a1', 'Uma nota.')], removed: [], events: [] });
    const name = (await readdir(notes))[0]!;
    const listening = heard(store);

    const broken = '---\ntipo: cuidado\nsem fechar o cabeçalho\n';
    await writeFile(join(notes, name), broken);
    expect(await listening.next()).toEqual({ notes: [], removed: [], unreadable: [name] });
    // O app muda a nota nesse meio-tempo: o arquivo que ele não consegue ler não é sobrescrito.
    await store.save({ notes: [note('nt-a1', 'Uma nota mudada no app.')], removed: [], events: [] });
    expect(await readFile(join(notes, name), 'utf8')).toBe(broken);

    await writeFile(join(notes, name), noteToFile(note('nt-a1', 'Consertada.')));
    expect(await listening.next()).toEqual({ notes: [note('nt-a1', 'Consertada.')], removed: [], unreadable: [] });
    listening.stop();
    expect((await make().load(AT)).unreadable).toEqual([]);
  });

  it('remove uma nota de verdade: o arquivo vai embora, e as palavras dela saem do diário', async () => {
    const { dir, notes, make } = await folder();
    const store = make();
    await store.load(AT);
    await store.save({ notes: [note('nt-a1', 'Segredo de negócio.'), note('nt-b2', 'Fica.')], removed: [], events: [event('be-1', AT, 'nt-a1'), event('be-2', AT, 'nt-b2')] });
    await store.save({ notes: [], removed: ['nt-a1'], events: [event('be-3', AT, 'nt-a1', { action: 'removed', after: undefined, before: note('nt-a1', 'Segredo de negócio.') })] });
    expect(await readdir(notes)).toEqual(['nt-b2-fica.md']);
    const journal = await readFile(join(dir, 'diario', '2026-11.jsonl'), 'utf8');
    expect(journal).not.toContain('Segredo de negócio');
    expect(journal).toContain('Texto de nt-b2');
    expect(journal.trim().split('\n').map((line) => (JSON.parse(line) as BrainEvent).id)).toEqual(['be-1', 'be-2', 'be-3']);
  });

  it('guarda uma cópia de todas as notas como estavam no começo de cada dia, nos últimos 14 dias', async () => {
    const { backups, make } = await folder(new Date(2026, 10, 25, 9, 0));
    const store = make();
    await store.load(AT);
    // Um Cérebro vazio não tem nada para copiar.
    expect(await readdir(backups).catch(() => [])).toEqual([]);
    await store.save({ notes: [note('nt-a1', 'Uma nota.')], removed: [], events: [] });
    expect(await readdir(backups)).toEqual(['cerebro-2026-11-25.jsonl']);
    expect(JSON.parse((await readFile(join(backups, 'cerebro-2026-11-25.jsonl'), 'utf8')).trim())).toEqual(note('nt-a1', 'Uma nota.'));

    for (let day = 1; day <= 20; day++) await writeFile(join(backups, `cerebro-2026-10-${String(day).padStart(2, '0')}.jsonl`), '{}\n');
    await writeFile(join(backups, 'state-2026-10-01.json'), '{}');
    await createBrainFolder({ dir: join(backups, '..', 'cerebro'), backups, now: () => new Date(2026, 10, 26, 9, 0) }).load(AT);
    const kept = (await readdir(backups)).filter((name) => name.startsWith('cerebro-')).sort();
    expect(kept).toHaveLength(14);
    expect(kept.at(-1)).toBe('cerebro-2026-11-26.jsonl');
    // Não cabe ao Cérebro descartar as cópias do próprio arquivo de dados.
    expect(await readdir(backups)).toContain('state-2026-10-01.json');
  });
});
