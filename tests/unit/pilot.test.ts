import { describe, expect, it } from 'vitest';
import { createSampleApi } from '@shared/adapters/sample/api';
import type { Task } from '@shared/domain/model';
import type { SpokenCard } from '@shared/domain/tasks/spoken-cards';
import {
  SELF_CHAT_ID,
  approvalDigest,
  briefingOf,
  dependencyOf,
  digestCode,
  learnHabits,
  newAcceptance,
  pickOf,
  pilotOf,
  readApprovalReply,
  readDraftHabits,
  readTaskPilot,
  readTeamsApprovals,
  replyVerdict,
  samePerson,
  taskToldTo,
  withHabits,
} from '@shared/domain/tasks/pilot';
import { migrate, readSettings, toPersisted } from '@shared/application/persisted';

const NOW = new Date(2026, 11, 18, 10, 0);
const sample = () => createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });

const card = (title: string, type: string, parentId?: number): SpokenCard => ({
  id: title,
  title,
  summary: '',
  acceptance: [],
  type,
  ...(parentId !== undefined ? { parent: { kind: 'card' as const, id: parentId } } : {}),
});

describe('o piloto do card: a próxima etapa', () => {
  it('cada tarefa aberta do exemplo tem uma etapa ou nada, nunca quebra', () => {
    const snapshot = sample().getSnapshot();
    const views = snapshot.tasks.map((task) => pilotOf(task, snapshot, NOW));
    expect(views.some((view) => view !== null)).toBe(true);
    for (const view of views) if (view) expect(view.ready.length).toBeLessThanOrEqual(6);
  });

  it('homologação reprovada vira "corrigir", com o plano pronto quando existe', () => {
    const snapshot = sample().getSnapshot();
    const task: Task = {
      ...snapshot.tasks.find((each) => each.stage !== 'done' && !each.archivedAt)!,
      clientValidation: 'rejected',
      pilot: { homologFix: { at: NOW.toISOString(), status: 'ready', why: 'o filtro não salva', plan: ['Salvar o filtro', 'Teste do filtro'] } },
    } as Task;
    const view = pilotOf(task, snapshot, NOW);
    expect(view?.move).toBe('fix-test');
    expect(view?.ready).toContain('Salvar o filtro');
  });

  it('a resposta de quem pediu decide: deu certo fecha, não deu volta', () => {
    const snapshot = sample().getSnapshot();
    const base = snapshot.tasks.find((each) => each.stage !== 'done' && !each.archivedAt)!;
    const ok = pilotOf({ ...base, pilot: { reply: { from: 'Marina', text: 'ficou ótimo, obrigada', at: NOW.toISOString(), verdict: 'ok' } } }, snapshot, NOW);
    const notOk = pilotOf({ ...base, pilot: { reply: { from: 'Marina', text: 'ainda dá erro', at: NOW.toISOString(), verdict: 'not-ok' } } }, snapshot, NOW);
    expect(ok?.move).toBe('confirmed');
    expect(notOk?.move).toBe('redo');
    expect(notOk?.who).toBe('Marina');
  });

  it('lê a resposta pelas palavras: ok, não ok ou dúvida', () => {
    expect(replyVerdict('Ficou ótimo, obrigada!')).toBe('ok');
    expect(replyVerdict('👍')).toBe('ok');
    expect(replyVerdict('Ainda está dando erro no boleto')).toBe('not-ok');
    expect(replyVerdict('vou ver amanhã')).toBe('unclear');
  });

  it('a mesma pessoa com e sem acento e sobrenome', () => {
    expect(samePerson('Marina Souza', 'marina souza')).toBe(true);
    expect(samePerson('Marina', 'Rafael')).toBe(false);
  });

  it('acha o card que avisou a pessoa nos últimos dias', () => {
    const snapshot = sample().getSnapshot();
    const base = snapshot.tasks[0]!;
    const told = { ...base, id: 'x', requestedBy: 'Marina Souza', requesterTold: { at: '2026-12-17T10:00:00.000Z', how: 'told' } } as unknown as Task;
    expect(taskToldTo([told], 'Marina Souza', NOW)?.id).toBe('x');
    expect(taskToldTo([told], 'Marina Souza', new Date(2027, 0, 30))).toBeUndefined();
  });

  it('critério novo só entra se ainda não está no card', () => {
    expect(newAcceptance(['Filtrar por data'], ['filtrar por data', 'Exportar em CSV'])).toEqual(['Exportar em CSV']);
  });

  it('o resumo para o VS Code tem o card e o que fazer', () => {
    const snapshot = sample().getSnapshot();
    const task = snapshot.tasks.find((each) => each.cardId !== undefined)!;
    const text = briefingOf(task, snapshot);
    expect(text).toContain(String(task.cardId));
    expect(text).toContain(task.title);
  });

  it('o card que cita outro sistema de outro time vira dependência; "não depende" some', () => {
    const snapshot = sample().getSnapshot();
    const mine = snapshot.systems[0]!;
    const other = snapshot.systems.find((system) => system.cards.azureProject !== mine.cards.azureProject);
    if (!other) return;
    const task = { ...snapshot.tasks.find((each) => each.stage !== 'done')!, systemId: mine.id, waitingOn: undefined, summary: `Precisa do ${other.name}` } as Task;
    expect(dependencyOf(task, snapshot.systems)?.systemId).toBe(other.id);
    expect(dependencyOf({ ...task, pilot: { notDependsOn: [other.id] } }, snapshot.systems)).toBeUndefined();
  });
});

describe('o rascunho aprende com as correções (ideia 8)', () => {
  const parents = [{ id: 7112, title: 'RTB Pagamentos', type: 'Epic' }] as never;

  it('a troca de tipo e de card de cima vira costume e volta no próximo rascunho', () => {
    const before = [card('Boleto vencido no pagamento', 'User Story')];
    const after = [card('Boleto vencido no pagamento', 'Bug', 7112)];
    const habits = learnHabits({ systemId: 'pagamentos', parents, picked: pickOf(before) }, after, [], NOW.toISOString(), () => 'h1');
    expect(habits).toHaveLength(1);
    expect(habits[0]!.type).toBe('Bug');
    const next = withHabits([card('Pagamento de boleto vencido duplicado', 'User Story')], habits, { systemId: 'pagamentos', parents, types: ['User Story', 'Bug'] });
    expect(next[0]!.type).toBe('Bug');
    expect(next[0]!.parent).toEqual({ kind: 'card', id: 7112 });
    expect(next[0]!.learned?.habitId).toBe('h1');
  });

  it('sem correção, nada se aprende; outro sistema não usa o costume', () => {
    const same = [card('Boleto vencido no pagamento', 'User Story')];
    expect(learnHabits({ systemId: 'pagamentos', parents, picked: pickOf(same) }, same, [], NOW.toISOString(), () => 'h1')).toEqual([]);
    const habits = [{ id: 'h1', systemId: 'pagamentos', words: ['pagamento', 'vencido', 'boleto'], type: 'Bug', at: NOW.toISOString(), times: 1 }];
    const other = withHabits([card('Boleto vencido no pagamento', 'User Story')], habits, { systemId: 'portal', parents, types: ['Bug'] });
    expect(other[0]!.learned).toBeUndefined();
  });
});

describe('aprovar pelo Teams (ideia 10)', () => {
  it('o resumo é numerado e traz o código', () => {
    const code = digestCode('2026-12-18T13:05:00.000Z');
    const text = approvalDigest([{ id: 'a' }, { id: 'b' }], (id) => `Pedido ${id}`, code);
    expect(text).toContain(code);
    expect(text).toContain('1. Pedido a');
    expect(text).toContain('2. Pedido b');
  });

  it('lê "aprovar", "aprovar 1 3", "recusar 2" e "não pode"', () => {
    expect(readApprovalReply('aprovar', 3)).toEqual({ approve: [1, 2, 3], refuse: [] });
    expect(readApprovalReply('aprovar 1 3', 3)).toEqual({ approve: [1, 3], refuse: [] });
    expect(readApprovalReply('recusar 2', 3)).toEqual({ approve: [], refuse: [2] });
    expect(readApprovalReply('aprovar 1, recusar 2', 3)).toEqual({ approve: [1], refuse: [2] });
    expect(readApprovalReply('não pode', 2)?.approve).toEqual([]);
    expect(readApprovalReply('bom dia', 2)).toBeNull();
  });
});

describe('o que fica guardado', () => {
  it('os leitores jogam fora o que não presta', () => {
    expect(readTaskPilot('x')).toBeUndefined();
    expect(readTaskPilot({ followUps: ['m1'], nudged: ['a'] })).toMatchObject({ followUps: ['m1'], nudged: ['a'] });
    expect(readDraftHabits([{ id: 'h', words: ['boleto'], type: 'Bug', at: '2026-12-18', times: 1 }, { nada: 1 }])).toHaveLength(1);
    expect(readTeamsApprovals({ chatId: SELF_CHAT_ID, chatName: 'Eu' })?.chatId).toBe(SELF_CHAT_ID);
    expect(readTeamsApprovals({ chatId: 3 })).toBeUndefined();
  });

  it('o piloto e os costumes sobrevivem ao reabrir', () => {
    const snapshot = sample().getSnapshot();
    const task = { ...snapshot.tasks[0]!, pilot: { followUps: ['m1'] } };
    const kept = toPersisted({ ...snapshot, tasks: [task] }, NOW);
    const read = migrate(JSON.parse(JSON.stringify(kept)));
    expect(read.tasks[0]?.pilot?.followUps).toEqual(['m1']);
    const settings = readSettings(
      JSON.parse(JSON.stringify({ ...snapshot.settings, teamsApprovals: { chatId: SELF_CHAT_ID, chatName: 'Eu' }, draftHabits: [{ id: 'h', words: ['boleto'], type: 'Bug', at: '2026-12-18', times: 2 }] })),
    );
    expect(settings.teamsApprovals?.chatId).toBe(SELF_CHAT_ID);
    expect(settings.draftHabits).toHaveLength(1);
  });
});

describe('a API do piloto no exemplo', () => {
  it('ligar e desligar o aprovar pelo Teams', async () => {
    const api = sample();
    await api.setTeamsApprovals({ chatId: SELF_CHAT_ID, chatName: 'Eu' });
    expect(api.getSnapshot().settings.teamsApprovals?.chatName).toBe('Eu');
    await api.setTeamsApprovals(null);
    expect(api.getSnapshot().settings.teamsApprovals).toBeUndefined();
  });

  it('o resumo para o VS Code sai pela API', async () => {
    const api = sample();
    const task = api.getSnapshot().tasks.find((each) => each.cardId !== undefined)!;
    const result = await api.pilotBriefing(task.id);
    expect(result.text).toContain(task.title);
  });
});
