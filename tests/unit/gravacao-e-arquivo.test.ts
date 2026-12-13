import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEngine } from '@shared/application/engine';
import { toPersisted } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { ARCHIVED_HISTORY, archivable, archiveOld, bringBack } from '@shared/domain/tasks/archive';
import type { Task } from '@shared/domain/model';
import { createJsonStore, stateText } from '../../src/main/persistence/jsonStore';
import type { SaveMeasure } from '../../src/main/persistence/jsonStore';

/**
 * Gravar mais leve (ideia 15): o mesmo texto não toca o disco, o progresso de
 * um agente rodando não vai para o arquivo, as gravações seguidas vão juntas,
 * e as tarefas concluídas há muito tempo deixam os resultados dos agentes num
 * arquivo à parte, que "Trazer de volta" devolve.
 */

const NOW = new Date('2026-12-13T12:00:00Z');
const DAY = 86_400_000;
const folders: string[] = [];
async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'maestro-gravacao-'));
  folders.push(dir);
  return dir;
}
afterEach(async () => {
  for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true });
});

const sample = buildSampleSnapshot(NOW);
const long = Array.from({ length: 45 }, (_, index) => ({ at: new Date(NOW.getTime() - (200 + index) * DAY).toISOString(), text: `linha ${index}` }));
/** Uma tarefa concluída há 200 dias, com a pré-validação feita. */
const old: Task = { ...sample.tasks.find((task) => task.prevalidation)!, id: 't-velha', stage: 'done', lastActivityAt: new Date(NOW.getTime() - 200 * DAY).toISOString(), history: long };
const recent: Task = { ...old, id: 't-recente', lastActivityAt: new Date(NOW.getTime() - 10 * DAY).toISOString() };

describe('o arquivo das tarefas concluídas', () => {
  it('só vai para o arquivo o que foi concluído há mais de 90 dias e tem resultado de agente', () => {
    expect(archivable(old, NOW)).toBe(true);
    expect(archivable(recent, NOW)).toBe(false);
    expect(archivable({ ...old, stage: 'doing' }, NOW)).toBe(false);
    expect(archivable({ ...old, broughtBackAt: new Date(NOW.getTime() - 5 * DAY).toISOString() }, NOW)).toBe(false);
  });

  it('tira os resultados e o histórico antigo, e "Trazer de volta" devolve tudo', () => {
    const { tasks, entries } = archiveOld([old, recent], NOW);
    expect(entries.map((entry) => entry.taskId)).toEqual(['t-velha']);
    const slim = tasks.find((task) => task.id === 't-velha')!;
    expect(slim.prevalidation).toBeUndefined();
    expect(slim.archivedAt).toBe(NOW.toISOString());
    expect(slim.history).toHaveLength(ARCHIVED_HISTORY);
    expect(slim.title).toBe(old.title);
    expect(tasks.find((task) => task.id === 't-recente')).toBe(recent);
    const back = bringBack(slim, entries[0]!.fields, NOW);
    expect(back.prevalidation).toEqual(old.prevalidation);
    expect(back.history).toEqual(old.history);
    expect(back.archivedAt).toBeUndefined();
    expect(back.broughtBackAt).toBe(NOW.toISOString());
  });
});

describe('gravar o arquivo de dados', () => {
  it('não grava o progresso de um agente rodando, e o mesmo texto não toca o disco', async () => {
    const state = toPersisted(sample, NOW);
    const running = { ...state, tasks: state.tasks.map((task, index) => (index === 0 ? { ...task, fix: { status: 'running', progress: 'lendo boletos.ts' } as unknown as Task['fix'] } : task)) };
    expect(stateText(running)).not.toContain('lendo boletos.ts');

    const dir = await folder();
    const measures: SaveMeasure[] = [];
    const store = createJsonStore({ dir, onSaved: (measure) => measures.push(measure) });
    await store.save(running);
    // Só o progresso mudou: nada a gravar.
    await store.save({ ...running, tasks: running.tasks.map((task, index) => (index === 0 ? { ...task, fix: { status: 'running', progress: 'lendo pix.ts' } as unknown as Task['fix'] } : task)) });
    expect(measures.map((measure) => measure.skipped)).toEqual([false, true]);
    expect(measures[0]!.bytes).toBeGreaterThan(1000);
    // O arquivo de antes vira o .bak só trocando de nome.
    await store.save({ ...running, inbox: [] });
    expect((await readdir(dir)).sort()).toEqual(['state.json', 'state.json.bak']);
  });

  it('com intervalo, mudanças seguidas vão juntas; fechar o app grava na hora', async () => {
    const dir = await folder();
    const measures: SaveMeasure[] = [];
    const engine = await createEngine({ store: createJsonStore({ dir, onSaved: (measure) => measures.push(measure) }), now: () => NOW, saveEveryMs: 60_000 });
    await engine.flush();
    const before = measures.filter((measure) => !measure.skipped).length;
    for (const text of ['um', 'dois', 'três', 'quatro', 'cinco']) await engine.addInboxItem({ text: `Pedido ${text}`, source: 'other' });
    const started = Date.now();
    await engine.flush();
    // Cinco mudanças, uma gravação (mais uma se algo mudou durante ela), e o flush não esperou o minuto.
    expect(measures.filter((measure) => !measure.skipped).length - before).toBeLessThanOrEqual(2);
    expect(Date.now() - started).toBeLessThan(5_000);
    const saved = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as PersistedState;
    expect(saved.inbox.map((item) => item.text)).toEqual(expect.arrayContaining(['Pedido um', 'Pedido cinco']));
  });

  it('ao abrir, arquiva as velhas (arquivo no disco antes) e "Trazer de volta" lê de lá', async () => {
    const dir = await folder();
    const state = toPersisted({ ...sample, tasks: [...sample.tasks, old, recent] }, NOW);
    await createJsonStore({ dir }).save(state);

    const engine = await createEngine({ store: createJsonStore({ dir }), now: () => NOW });
    await engine.flush();
    expect(await readdir(join(dir, 'archive'))).toEqual(['tarefas-2026.json']);
    const slim = engine.getSnapshot().tasks.find((task) => task.id === 't-velha')!;
    expect(slim.archivedAt).toBeDefined();
    expect(slim.prevalidation).toBeUndefined();
    const onDisk = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as PersistedState;
    expect(onDisk.tasks.find((task) => task.id === 't-velha')?.prevalidation).toBeUndefined();
    expect(onDisk.tasks.find((task) => task.id === 't-recente')?.prevalidation).toBeDefined();

    await engine.bringBackArchived('t-velha');
    const back = engine.getSnapshot().tasks.find((task) => task.id === 't-velha')!;
    expect(back.archivedAt).toBeUndefined();
    expect(back.prevalidation).toEqual(engine.getSnapshot().tasks.find((task) => task.id === 't-recente')!.prevalidation);
    expect(back.history.length).toBe(45);
    await engine.flush();

    // Trazida de volta, ela não vai de novo logo ao abrir.
    const again = await createEngine({ store: createJsonStore({ dir }), now: () => NOW });
    expect(again.getSnapshot().tasks.find((task) => task.id === 't-velha')?.prevalidation).toBeDefined();
  });
});
