import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEngine } from '@shared/application/engine';
import { STATE_VERSION, emptyState } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { createJsonStore } from '../../src/main/persistence/jsonStore';

const folders: string[] = [];

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-store-'));
  folders.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true });
});

const withRequest = (text: string): PersistedState => ({
  ...emptyState(),
  inbox: [{ id: `in-${text}`, text, source: 'other', receivedAt: '2026-11-25T12:00:00.000Z' }],
});

const texts = (state: PersistedState): string[] => state.inbox.map((item) => item.text);

describe('o arquivo em que o app guarda os dados', () => {
  it('começa vazio, sem nada errado, onde nunca houve arquivo', async () => {
    const dir = join(await folder(), 'not', 'there', 'yet');
    const loaded = await createJsonStore({ dir }).load();
    expect(loaded).toEqual({ state: emptyState(), problems: [] });
  });

  it('devolve o que foi guardado, e mantém a versão de antes da última mudança', async () => {
    const dir = await folder();
    const store = createJsonStore({ dir });
    await store.save(withRequest('um'));
    await store.save(withRequest('dois'));

    expect(texts((await createJsonStore({ dir }).load()).state)).toEqual(['dois']);
    expect(JSON.parse(await readFile(join(dir, 'state.json.bak'), 'utf8')).inbox[0].text).toBe('um');
    // Nada temporário fica para trás, e o que é escrito pode ser lido por uma pessoa.
    expect((await readdir(dir)).sort()).toEqual(['backups', 'state.json', 'state.json.bak']);
    expect(await readFile(join(dir, 'state.json'), 'utf8')).toContain(`\n  "version": ${STATE_VERSION},\n`);
  });

  it('deixa de lado, intacto, um arquivo que não consegue ler, e continua a partir da versão anterior', async () => {
    const dir = await folder();
    const store = createJsonStore({ dir, now: () => new Date(2026, 10, 25, 9, 30, 5) });
    await store.save(withRequest('um'));
    await store.save(withRequest('dois'));
    await writeFile(join(dir, 'state.json'), '{"version": 1, "inbox": [{"id": "in-x", "te');

    const loaded = await store.load();
    expect(loaded.problems).toEqual([{ kind: 'data-restored' }]);
    expect(texts(loaded.state)).toEqual(['um']);
    expect(await readFile(join(dir, 'state.unreadable-2026-11-25_09-30-05.json'), 'utf8')).toBe('{"version": 1, "inbox": [{"id": "in-x", "te');

    // A próxima mudança é escrita como sempre, e o arquivo ruim continua lá, como estava.
    await store.save(withRequest('três'));
    expect(texts((await store.load()).state)).toEqual(['três']);
    expect((await readdir(dir)).filter((name) => name.startsWith('state.unreadable'))).toHaveLength(1);
  });

  it('abre os dados de uma versão mais nova do app só para ler, e deixa o arquivo como estava', async () => {
    const dir = await folder();
    const newer = JSON.stringify({
      version: STATE_VERSION + 1,
      inbox: [{ id: 'in-1', text: 'De uma versão mais nova.', source: 'teams', receivedAt: '2026-11-25T09:00:00.000Z' }],
      somethingNew: { kept: true },
    });
    await writeFile(join(dir, 'state.json'), newer);

    const loaded = await createJsonStore({ dir }).load();
    // O que dá para ler é mostrado, a pessoa é avisada, e nada é deixado de lado como quebrado.
    expect(loaded.readOnly).toBe(true);
    expect(loaded.problems).toEqual([{ kind: 'data-newer' }]);
    expect(texts(loaded.state)).toEqual(['De uma versão mais nova.']);
    expect(await readFile(join(dir, 'state.json'), 'utf8')).toBe(newer);
    expect((await readdir(dir)).filter((name) => name.startsWith('state.unreadable'))).toEqual([]);
  });

  it('escreve de volta o que uma versão mais nova do app acrescentou, onde estava', async () => {
    const dir = await folder();
    const store = createJsonStore({ dir });
    await store.save({ ...withRequest('um'), extra: { somethingNew: { kept: true } } });
    const file = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as Record<string, unknown>;
    expect(file['somethingNew']).toEqual({ kept: true });
    expect(file['extra']).toBeUndefined();
    expect((await store.load()).state.extra).toEqual({ somethingNew: { kept: true } });
  });

  it('guarda como cada dia começou, recorre a isso, e descarta os dias antigos', async () => {
    const dir = await folder();
    let today = new Date(2026, 10, 1, 9, 0);
    const store = createJsonStore({ dir, now: () => today });
    await store.save(withRequest('dia 1'));
    for (let day = 1; day <= 20; day++) {
      today = new Date(2026, 10, day, 9, 0);
      await store.load();
      await store.save(withRequest(`dia ${day}`));
    }
    const days = (await readdir(join(dir, 'backups'))).sort();
    expect(days).toHaveLength(14);
    expect(days[0]).toBe('state-2026-11-07.json');
    expect(days.at(-1)).toBe('state-2026-11-20.json');

    // O arquivo e a versão anterior sumiram: o que sobra é o começo do dia mais recente.
    await rm(join(dir, 'state.json'));
    await rm(join(dir, 'state.json.bak'));
    const loaded = await store.load();
    expect(loaded.problems).toEqual([{ kind: 'data-restored' }]);
    expect(texts(loaded.state)).toEqual(['dia 19']);
  });

  it('pula as cópias que também não prestam', async () => {
    const dir = await folder();
    await mkdir(join(dir, 'backups'));
    await writeFile(join(dir, 'state.json'), 'isto não é JSON');
    await writeFile(join(dir, 'state.json.bak'), '[]');
    await writeFile(join(dir, 'backups', 'state-2026-11-24.json'), '{"version": "x"}');
    await writeFile(join(dir, 'backups', 'state-2026-11-23.json'), JSON.stringify(withRequest('de anteontem')));

    const loaded = await createJsonStore({ dir }).load();
    expect(loaded.problems).toEqual([{ kind: 'data-restored' }]);
    expect(texts(loaded.state)).toEqual(['de anteontem']);
  });

  it('é onde o app de verdade guarda os pedidos, de uma abertura para a outra', async () => {
    const dir = await folder();
    const first = await createEngine({ store: createJsonStore({ dir }) });
    await first.addInboxItem({ text: 'Trocar o texto do botão.', from: 'Paula Reis', source: 'teams' });
    await first.flush();

    const second = await createEngine({ store: createJsonStore({ dir }) });
    expect(second.getSnapshot().inbox).toMatchObject([{ text: 'Trocar o texto do botão.', from: 'Paula Reis' }]);
    expect(second.getSnapshot().problems).toEqual([]);
  });
});
