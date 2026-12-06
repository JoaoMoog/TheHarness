import { describe, expect, it, vi } from 'vitest';
import type { BrainNoteFile } from '@shared/domain/model';
import { createMemoryBrainStore } from '@shared/application/brain/brain-store';
import type { BrainOutside, BrainStore } from '@shared/application/brain/brain-store';
import { createEngine } from '@shared/application/engine';
import type { Store } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { STATE_VERSION, emptyState, migrate } from '@shared/application/persisted';

const NOW = new Date(2026, 10, 25, 9, 0);
const AT = NOW.toISOString();
let sequence = 0;
const newId = (prefix: string): string => `${prefix}-${++sequence}`;

/** Um arquivo de dados da 0.8.x, com duas notas dentro. */
function fromBefore() {
  return migrate({
    version: 4,
    tasks: [],
    brain: [
      { id: 'nt-1', text: 'Todo PDF do Portal é gerado no portal-api.', systemId: 'portal', repositoryIds: [], paths: ['src/Reports'], createdAt: AT, updatedAt: AT, uses: 3, lastUsedAt: AT },
      { id: 'nt-2', text: 'Marina é a dona do produto.', repositoryIds: [], paths: [], createdAt: AT, updatedAt: AT, uses: 0 },
    ],
  });
}

const file = (id: string, text: string): BrainNoteFile => ({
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
});

describe('o Cérebro, guardado pelo motor', () => {
  it('passa as notas guardadas antes da 0.9.0 para arquivos próprios, uma vez só, e o arquivo de dados as solta', async () => {
    const store = createMemoryStore(fromBefore());
    const brain = createMemoryBrainStore();
    const engine = await createEngine({ store, brain, now: () => NOW, newId });
    expect(engine.getSnapshot().brain.map((note) => [note.id, note.uses])).toEqual([
      ['nt-1', 3],
      ['nt-2', 0],
    ]);
    expect([...brain.notes.keys()]).toEqual(['nt-1', 'nt-2']);
    expect(brain.notes.get('nt-1')).not.toHaveProperty('uses');
    expect(brain.pages.get('LEIA-ME.md')).toContain('Todo PDF do Portal é gerado no portal-api. `nt-1`');
    await engine.flush();
    expect(store.state.version).toBe(STATE_VERSION);
    expect(store.state).not.toHaveProperty('oldBrain');
    expect(JSON.stringify(store.state)).not.toContain('Todo PDF');
    expect(store.state.brainStats).toEqual({ 'nt-1': { uses: 3, lastUsedAt: AT } });

    // Aberto de novo: as notas vêm dos arquivos delas, com as contagens vindas do arquivo de dados.
    const again = await createEngine({ store, brain, now: () => NOW, newId });
    expect(again.getSnapshot().brain.find((note) => note.id === 'nt-1')).toMatchObject({ uses: 3, lastUsedAt: AT, kind: 'how-it-works' });
    expect(brain.saves).toBe(1);
  });

  it('mantém as notas no arquivo de dados enquanto elas não podem ir para arquivos próprios', async () => {
    const store = createMemoryStore(fromBefore());
    const failing: BrainStore = { load: async () => ({ notes: [], journal: [], unreadable: [] }), save: async () => Promise.reject(new Error('disco cheio')) };
    const onSaveFailed = vi.fn();
    const engine = await createEngine({ store, brain: failing, now: () => NOW, newId, onSaveFailed });
    expect(engine.getSnapshot().brain).toHaveLength(2);
    await engine.saveSettings({ sound: true });
    await engine.flush();
    expect(onSaveFailed).toHaveBeenCalled();
    // Escritas de volta onde estavam, para que a próxima abertura possa passá-las.
    const next = migrate(JSON.parse(JSON.stringify({ ...store.state, ...store.state.extra })));
    expect(next.oldBrain?.map((note) => note.id)).toEqual(['nt-1', 'nt-2']);
  });

  it('escreve o que a pessoa ensina, e esquece de verdade o que ela remove', async () => {
    const brain = createMemoryBrainStore();
    const engine = await createEngine({ store: createMemoryStore(), brain, now: () => NOW, newId });
    const taught = await engine.saveNote({ text: 'A homologação cai às 22h.', kind: 'how-it-works' });
    await engine.flush();
    expect(brain.notes.get(taught.id)).toMatchObject({ text: 'A homologação cai às 22h.', source: { kind: 'taught' }, trust: 'high' });
    expect(brain.journal).toEqual([expect.objectContaining({ action: 'added', by: 'person', noteId: taught.id, after: expect.objectContaining({ text: 'A homologação cai às 22h.' }) })]);
    expect(engine.getSnapshot().brainLog.map((event) => event.action)).toEqual(['added']);

    await engine.removeNote(taught.id);
    await engine.flush();
    expect(brain.notes.has(taught.id)).toBe(false);
    expect(JSON.stringify(brain.journal)).not.toContain('22h');
    expect(JSON.stringify(engine.getSnapshot().brainLog)).not.toContain('22h');
    expect(brain.journal.map((event) => event.action)).toEqual(['added', 'removed']);
  });

  it('incorpora o que a pessoa mudou na pasta, e diz quais arquivos não consegue ler', async () => {
    const memory = createMemoryBrainStore({ notes: [file('nt-1', 'Versão do app.'), file('nt-2', 'Vai ser apagada.')] });
    let hear: ((outside: BrainOutside) => void) | undefined;
    const brain: BrainStore = { load: memory.load, save: memory.save, watch: (listener) => ((hear = listener), () => (hear = undefined)) };
    const engine = await createEngine({ store: createMemoryStore(), brain, now: () => NOW, newId });

    hear!({ notes: [file('nt-1', 'Versão do editor.'), file('nt-3', 'Nova, feita no editor.')], removed: ['nt-2'], unreadable: ['quebrada.md'] });
    const picture = engine.getSnapshot();
    expect(picture.brain.map((note) => [note.id, note.text])).toEqual([
      ['nt-3', 'Nova, feita no editor.'],
      ['nt-1', 'Versão do editor.'],
    ]);
    expect(picture.brainLog.map((event) => [event.action, event.by, event.noteId])).toEqual(
      expect.arrayContaining([
        ['edited', 'person', 'nt-1'],
        ['added', 'person', 'nt-3'],
        ['removed', 'person', 'nt-2'],
      ]),
    );
    expect(picture.problems).toEqual([{ kind: 'brain-unreadable', files: ['quebrada.md'] }]);
    // O mesmo arquivo ouvido de novo não muda nada; depois de consertado, o aviso some.
    hear!({ notes: [file('nt-1', 'Versão do editor.')], removed: [], unreadable: [] });
    expect(engine.getSnapshot().brainLog).toHaveLength(3);
    expect(engine.getSnapshot().problems).toEqual([]);
    engine.dispose();
    expect(hear).toBeUndefined();
  });

  it('não escreve nada no Cérebro com um arquivo de dados de versão mais nova', async () => {
    const store: Store = { load: async () => ({ state: emptyState(), problems: [{ kind: 'data-newer' }], readOnly: true }), save: async () => undefined };
    const brain = createMemoryBrainStore();
    const engine = await createEngine({ store, brain, now: () => NOW, newId });
    await engine.saveNote({ text: 'Não vai para o disco.' });
    await engine.flush();
    expect(brain.saves).toBe(0);
  });
});
