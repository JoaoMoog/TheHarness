import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { BrainNote, Task } from '@shared/domain/model';
import { createEngine } from '@shared/application/engine';
import type { Engine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { emptyState, toPersisted, toSnapshot } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import type { AiService, PrevalidationInput, Services } from '@shared/application/ports';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { resolveReview, restoreNote } from '@shared/domain/brain/brain-state';

/**
 * O coletor: o Cérebro se preenchendo sozinho com o que acontece, com o
 * código que o app de verdade roda e uma IA de mentira. Quarta-feira,
 * 25 de novembro de 2026, 9:30.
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
  // As notas do exemplo, guardadas do jeito que o app as guarda antes de passá-las para arquivos próprios.
  state.oldBrain = buildSampleSnapshot(NOW).brain;
  // Sem o Azure: o Automático escreve a tarefa aqui (com o Azure, ela nasceria como card, com o clique da pessoa).
  state.connections = state.connections.map((connection) => (connection.id === 'azure' ? { ...connection, status: 'disconnected' } : connection)) as PersistedState['connections'];
  before?.(state);
  const fakes = createFakeServices({ delayMs: 0, projects: () => PROJECTS });
  const services: Services = { ...fakes, azure: undefined, ai: ai ? ai(fakes.ai!) : fakes.ai };
  let sequence = 0;
  // Nunca um dos ids do próprio exemplo (nt-1, nt-2…), como no app.
  return createEngine({ store: createMemoryStore(state), now: () => NOW, newId: (prefix) => `${prefix}-new-${++sequence}`, services });
}

const taskFrom = (engine: Engine, inboxId: string): Task | undefined => engine.getSnapshot().tasks.find((task) => task.origin?.request.id === inboxId);
const learned = (engine: Engine): BrainNote[] => engine.getSnapshot().brain.filter((note) => note.id.startsWith('nt-new-'));

describe('o coletor', () => {
  it('guarda um fato de trabalho que veio numa mensagem, dizendo quem disse, com pouca confiança', async () => {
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

  it('não guarda nada das mensagens quando a pessoa pede que não, e nada de nada quando o aprendizado está desligado', async () => {
    const quiet = await open({ before: (state) => (state.settings = { ...state.settings, learnFromMessages: false }) });
    const item = await quiet.addInboxItem(MESSAGE);
    await until(() => taskFrom(quiet, item.id)?.prevalidation?.status === 'done');
    expect(learned(quiet).filter((note) => note.source.kind === 'message')).toEqual([]);
    // O que o código ensinou continua guardado.
    expect(learned(quiet).filter((note) => note.source.kind === 'code')).toHaveLength(1);

    const off = await open({ before: (state) => (state.settings = { ...state.settings, learnAlone: false }) });
    const other = await off.addInboxItem(MESSAGE);
    await until(() => taskFrom(off, other.id)?.prevalidation?.status === 'done');
    expect(learned(off)).toEqual([]);
  });

  it('guarda o que a IA encontrou no código, com o repositório e o arquivo, e deixa de fora um arquivo que não existe', async () => {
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

  it('aprende de que sistema são pedidos como este quando a pessoa muda o sistema de uma tarefa que a IA rascunhou', async () => {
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
    // Uma mudança de título não ensina nada.
    const before = engine.getSnapshot().brain.length;
    await engine.editTask(task.id, { title: 'Aprovação travada' });
    expect(engine.getSnapshot().brain).toHaveLength(before);
  });

  it('conta um uso como bom até alguém dizer "Não é isso", e "Está certo" confirma as notas usadas', async () => {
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

describe('o bibliotecário, no app', () => {
  it('envia o resumo do sistema e as notas sobre o pedido, e segura uma nota cujo arquivo sumiu', async () => {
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
    // As mais confiáveis primeiro; a nota que outra pessoa disse, sem confirmação, nunca entra no resumo.
    expect(input.notes.filter((note) => note.summary).map((note) => note.id)).toEqual(['nt-2', 'nt-4', 'nt-6']);
    expect(input.notes.find((note) => note.id === 'nt-2')?.label).toBe('onde fica · você ensinou');
    expect(input.notes.map((note) => note.id)).not.toContain('nt-gone');
    expect(engine.getSnapshot().brain.find((note) => note.id === 'nt-gone')).toMatchObject({ status: 'review', review: { why: 'missing-path', path: 'src/apagado' } });
    expect(engine.getSnapshot().brainLog.find((event) => event.noteId === 'nt-gone')).toMatchObject({ action: 'review', by: 'librarian' });
  });
});

describe('o que espera pela pessoa', () => {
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

  it('resolve uma divergência do jeito que a pessoa diz', () => {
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

  it('guarda sem aquele arquivo uma nota cujo arquivo sumiu, ou a descarta', () => {
    const gone = picture([note('nt-1', { paths: ['src/a.ts', 'src/b.ts'], status: 'review', review: { why: 'missing-path', path: 'src/a.ts' } })]);
    expect(resolveReview(gone, 'nt-1', 'keep', context()).brain[0]).toMatchObject({ status: 'active', paths: ['src/b.ts'], checkedAt: at });
    expect(resolveReview(gone, 'nt-1', 'keep', context()).brain[0]).not.toHaveProperty('review');
    expect(resolveReview(gone, 'nt-1', 'drop', context()).brain).toEqual([]);
  });

  it('volta a usar uma nota arquivada ou substituída', () => {
    const resting = picture([note('nt-1', { status: 'archived' }), note('nt-2', { status: 'replaced', replacedBy: 'nt-3' })]);
    expect(restoreNote(resting, 'nt-1', context()).brain[0]).toMatchObject({ status: 'active', checkedAt: at });
    const back = restoreNote(resting, 'nt-2', context()).brain[1]!;
    expect(back.status).toBe('active');
    expect(back).not.toHaveProperty('replacedBy');
    expect(restoreNote(resting, 'nt-1', context()).brainLog[0]).toMatchObject({ action: 'restored', by: 'person' });
  });
});
