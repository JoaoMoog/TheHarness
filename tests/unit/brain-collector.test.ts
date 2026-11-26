import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { BrainNote, Task } from '@shared/domain';
import { createEngine } from '@shared/engine/engine';
import type { Engine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { emptyState, toPersisted, toSnapshot } from '@shared/engine/persisted';
import type { PersistedState } from '@shared/engine/persisted';
import type { AiService, PrevalidationInput, Services } from '@shared/engine/services';
import { createFakeServices } from '@shared/sample/fake-services';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import { resolveReview, restoreNote } from '@shared/state/brain';

/**
 * The collector: the second brain filling itself from what happens, with the
 * code the real app runs and a pretend AI. Wednesday, 25 November 2026, 9:30.
 */

const NOW = new Date(2026, 10, 25, 9, 30);
const PROJECTS = buildSampleSnapshot(NOW).azureProjects;
const MESSAGE = {
  text: 'O relatório de pagamentos do mês está saindo sem os estornos. Lembrando que a homologação cai às 22h para o backup.',
  from: 'Marina Duarte',
  source: 'teams',
  systemId: 'portal',
} as const;

const until = async (check: () => boolean, ms = 3000): Promise<void> => {
  const giveUpAt = Date.now() + ms;
  while (!check()) {
    if (Date.now() > giveUpAt) throw new Error('waited too long');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

async function open({ before, ai }: { before?: (state: PersistedState) => void; ai?: (ai: AiService) => AiService } = {}): Promise<Engine> {
  const state = toPersisted(buildSampleSnapshot(NOW), NOW);
  state.settings = { ...state.settings, automatic: true };
  // The sample's notes, kept the way the app keeps them before it moves them to their own files.
  state.oldBrain = buildSampleSnapshot(NOW).brain;
  before?.(state);
  const fakes = createFakeServices({ delayMs: 0, projects: () => PROJECTS });
  const services: Services = { ...fakes, ai: ai ? ai(fakes.ai!) : fakes.ai };
  let sequence = 0;
  // Never one of the sample's own ids (nt-1, nt-2…), as in the app.
  return createEngine({ store: createMemoryStore(state), now: () => NOW, newId: (prefix) => `${prefix}-new-${++sequence}`, services });
}

const taskFrom = (engine: Engine, inboxId: string): Task | undefined => engine.getSnapshot().tasks.find((task) => task.origin?.request.id === inboxId);
const learned = (engine: Engine): BrainNote[] => engine.getSnapshot().brain.filter((note) => note.id.startsWith('nt-new-'));

describe('the collector', () => {
  it('keeps a work fact a message gave, saying who said it, trusted little', async () => {
    const engine = await open();
    const item = await engine.addInboxItem(MESSAGE);
    await until(() => taskFrom(engine, item.id)?.prevalidation?.status === 'done');
    const fact = learned(engine).find((note) => note.source.kind === 'message');
    expect(fact).toMatchObject({
      text: 'Lembrando que a homologação cai às 22h para o backup.',
      kind: 'how-it-works',
      systemId: 'portal',
      source: { kind: 'message', by: 'Marina Duarte', taskId: taskFrom(engine, item.id)!.id },
      trust: 'low',
      status: 'active',
    });
    expect(engine.getSnapshot().brainLog.find((event) => event.noteId === fact!.id)).toMatchObject({
      action: 'added',
      by: 'judge',
      why: 'Aprendi com a mensagem de Marina Duarte.',
    });
  });

  it('keeps nothing from messages when the person says not to, and nothing at all when learning is off', async () => {
    const quiet = await open({ before: (state) => (state.settings = { ...state.settings, learnFromMessages: false }) });
    const item = await quiet.addInboxItem(MESSAGE);
    await until(() => taskFrom(quiet, item.id)?.prevalidation?.status === 'done');
    expect(learned(quiet).filter((note) => note.source.kind === 'message')).toEqual([]);
    // What the code taught is still kept.
    expect(learned(quiet).filter((note) => note.source.kind === 'code')).toHaveLength(1);

    const off = await open({ before: (state) => (state.settings = { ...state.settings, learnAlone: false }) });
    const other = await off.addInboxItem(MESSAGE);
    await until(() => taskFrom(off, other.id)?.prevalidation?.status === 'done');
    expect(learned(off)).toEqual([]);
  });

  it('keeps what the AI found in the code, with its repository and file, and leaves out a file that is not there', async () => {
    const engine = await open({
      ai: (ai) => ({
        ...ai,
        async prevalidate(input, progress, signal) {
          const answer = await ai.prevalidate(input, progress, signal);
          return {
            ...answer,
            remember: [
              { kind: 'careful', text: 'O total do relatório é calculado de novo no portal-web, além do portal-api.', repository: 'portal-api', path: 'src/Relatorios' },
              { kind: 'where', text: 'Os estornos ficam numa pasta que foi apagada do portal-api.', repository: 'portal-api', path: 'src/apagado' },
            ],
          };
        },
      }),
    });
    const item = await engine.addInboxItem({ ...MESSAGE, text: 'O relatório de pagamentos do mês está saindo sem os estornos.' });
    await until(() => taskFrom(engine, item.id)?.prevalidation?.status === 'done');
    await until(() => learned(engine).some((note) => note.source.kind === 'code'));
    expect(learned(engine).filter((note) => note.source.kind === 'code')).toEqual([
      expect.objectContaining({ kind: 'careful', repositoryIds: ['portal-api'], paths: ['src/Relatorios'], trust: 'medium', systemId: 'portal' }),
    ]);
    expect(engine.getSnapshot().brainLog.find((event) => event.action === 'discarded')).toMatchObject({
      why: 'Não guardei: o arquivo que ela cita não existe no repositório.',
      text: 'Os estornos ficam numa pasta que foi apagada do portal-api.',
    });
  });

  it('learns which system requests like this one are, when the person moves a task the AI drafted', async () => {
    const engine = await open();
    const item = await engine.addInboxItem({ ...MESSAGE, text: 'Aprovação de compras acima de 10 mil travou.', systemId: undefined });
    await until(() => taskFrom(engine, item.id)?.origin?.draftBy === 'ai');
    const task = taskFrom(engine, item.id)!;
    const other = engine.getSnapshot().systems.find((system) => system.id !== task.systemId)!;
    await engine.editTask(task.id, { systemId: other.id });
    expect(learned(engine).find((note) => note.source.kind === 'edit')).toMatchObject({
      kind: 'who',
      text: `Pedidos de Marina Duarte como “${task.title}” são do ${other.name}.`,
      systemId: other.id,
      trust: 'high',
    });
    // A title change teaches nothing.
    const before = engine.getSnapshot().brain.length;
    await engine.editTask(task.id, { title: 'Aprovação travada' });
    expect(engine.getSnapshot().brain).toHaveLength(before);
  });

  it('counts a use as good until someone says "Não é isso", and "Está certo" checks the notes used', async () => {
    const engine = await open({
      before: (state) => {
        state.oldBrain = [
          ...buildSampleSnapshot(NOW).brain,
          {
            id: 'nt-said',
            text: 'Pagamentos agendados recusados avisam o cliente por e-mail no dia seguinte.',
            kind: 'how-it-works',
            systemId: 'portal',
            repositoryIds: [],
            paths: [],
            source: { kind: 'message', by: 'Marina' },
            trust: 'low',
            status: 'active',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            uses: 0,
          },
        ];
      },
    });
    await engine.prevalidateTask('t-4533');
    await until(() => engine.getSnapshot().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');
    const run = engine.getSnapshot().tasks.find((task) => task.id === 't-4533')!.prevalidation!;
    expect(run.usedNoteIds).toContain('nt-said');
    expect(engine.getSnapshot().brain.find((note) => note.id === 'nt-said')).toMatchObject({ uses: 1, goodUses: 1 });

    const [first, second] = run.findings;
    await engine.judgeFinding('t-4533', first!.id, { kind: 'right' });
    expect(engine.getSnapshot().brain.find((note) => note.id === 'nt-said')?.checkedAt).toBe(NOW.toISOString());
    await engine.judgeFinding('t-4533', second!.id, { kind: 'wrong', correction: 'O aviso sai pelo app, não por e-mail.' });
    expect(engine.getSnapshot().brain.find((note) => note.id === 'nt-said')?.goodUses).toBe(0);
  });
});

describe('the librarian, in the app', () => {
  it('sends the system summary and the notes about the request, and holds back a note whose file is gone', async () => {
    const sent: PrevalidationInput[] = [];
    const engine = await open({
      before: (state) => {
        state.oldBrain = [
          ...buildSampleSnapshot(NOW).brain,
          {
            id: 'nt-gone',
            text: 'O aviso de pagamento recusado era montado numa pasta que foi apagada.',
            kind: 'where',
            systemId: 'portal',
            repositoryIds: ['portal-api'],
            paths: ['src/apagado'],
            source: { kind: 'taught' },
            trust: 'high',
            status: 'active',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            uses: 0,
          },
        ];
      },
      ai: (ai) => ({
        ...ai,
        async prevalidate(input, progress, signal) {
          sent.push(input);
          return ai.prevalidate(input, progress, signal);
        },
      }),
    });
    await engine.prevalidateTask('t-4533');
    await until(() => engine.getSnapshot().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');
    const input = sent[0]!;
    // The most trusted first; the note someone else said, not confirmed, never goes in the summary.
    expect(input.notes.filter((note) => note.summary).map((note) => note.id)).toEqual(['nt-2', 'nt-4', 'nt-6']);
    expect(input.notes.find((note) => note.id === 'nt-2')?.label).toBe('onde fica · você ensinou');
    expect(input.notes.map((note) => note.id)).not.toContain('nt-gone');
    expect(engine.getSnapshot().brain.find((note) => note.id === 'nt-gone')).toMatchObject({ status: 'review', review: { why: 'missing-path', path: 'src/apagado' } });
    expect(engine.getSnapshot().brainLog.find((event) => event.noteId === 'nt-gone')).toMatchObject({ action: 'review', by: 'librarian' });
  });
});

describe('what waits for the person', () => {
  const at = NOW.toISOString();
  const context = () => ({ now: at, newId: (prefix: string) => `${prefix}-x` });
  const note = (id: string, extra: Partial<BrainNote> = {}): BrainNote => ({
    id,
    text: `Nota ${id}`,
    kind: 'how-it-works',
    repositoryIds: [],
    paths: [],
    source: { kind: 'taught' },
    trust: 'high',
    status: 'active',
    createdAt: at,
    updatedAt: at,
    uses: 0,
    ...extra,
  });
  const picture = (brain: BrainNote[]): Snapshot => ({ ...toSnapshot(emptyState()), brain });
  const conflict = () =>
    picture([note('nt-new', { status: 'review', review: { why: 'conflict', with: 'nt-old' }, trust: 'low', source: { kind: 'message', by: 'Marina' } }), note('nt-old')]);
  const statusOf = (snapshot: Snapshot): Array<[string, string, string]> => snapshot.brain.map((each) => [each.id, each.status, each.trust]);

  it('settles a disagreement the way the person says', () => {
    expect(statusOf(resolveReview(conflict(), 'nt-new', 'keep', context()))).toEqual([
      ['nt-new', 'active', 'high'],
      ['nt-old', 'replaced', 'high'],
    ]);
    expect(statusOf(resolveReview(conflict(), 'nt-new', 'drop', context()))).toEqual([['nt-old', 'active', 'high']]);
    expect(statusOf(resolveReview(conflict(), 'nt-new', 'both', context()))).toEqual([
      ['nt-new', 'active', 'high'],
      ['nt-old', 'active', 'high'],
    ]);
  });

  it('keeps a note whose file is gone without that file, or lets it go', () => {
    const gone = picture([note('nt-1', { paths: ['src/a.ts', 'src/b.ts'], status: 'review', review: { why: 'missing-path', path: 'src/a.ts' } })]);
    expect(resolveReview(gone, 'nt-1', 'keep', context()).brain[0]).toMatchObject({ status: 'active', paths: ['src/b.ts'], checkedAt: at });
    expect(resolveReview(gone, 'nt-1', 'keep', context()).brain[0]).not.toHaveProperty('review');
    expect(resolveReview(gone, 'nt-1', 'drop', context()).brain).toEqual([]);
  });

  it('brings an archived or replaced note back into use', () => {
    const resting = picture([note('nt-1', { status: 'archived' }), note('nt-2', { status: 'replaced', replacedBy: 'nt-3' })]);
    expect(restoreNote(resting, 'nt-1', context()).brain[0]).toMatchObject({ status: 'active', checkedAt: at });
    const back = restoreNote(resting, 'nt-2', context()).brain[1]!;
    expect(back.status).toBe('active');
    expect(back).not.toHaveProperty('replacedBy');
    expect(restoreNote(resting, 'nt-1', context()).brainLog[0]).toMatchObject({ action: 'restored', by: 'person' });
  });
});
