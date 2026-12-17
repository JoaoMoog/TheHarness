import { describe, expect, it } from 'vitest';
import { createSampleApi } from '@shared/adapters/sample/api';
import {
  NOT_WORK,
  branchKey,
  buildTrail,
  commitsWithoutCard,
  decideLink,
  looseLinks,
  ownedRuns,
  pickState,
  readStepRef,
  readTrailLinks,
  runKey,
  suggestedTaskForRun,
  trailGaps,
  withCardRef,
} from '@shared/domain/tasks/trail';

const NOW = new Date(2026, 11, 17, 10, 0);
const sample = () => createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
const PIX = 't-4521';

describe('caminho do card: regras', () => {
  it('põe o número do card no começo do commit, sem repetir', () => {
    expect(withCardRef('Corrige o limite', 4521)).toBe('#4521 Corrige o limite');
    expect(withCardRef('#4521 Corrige o limite', 4521)).toBe('#4521 Corrige o limite');
    expect(withCardRef('AB#4521 Corrige', 4521)).toBe('AB#4521 Corrige');
    expect(withCardRef('Corrige\n\ncorpo', 4521)).toBe('#4521 Corrige\n\ncorpo');
    expect(withCardRef('Corrige', undefined)).toBe('Corrige');
  });

  it('conta os commits que não citam o card', () => {
    expect(commitsWithoutCard([{ subject: '#4521 a' }, { subject: 'b' }, { subject: 'AB#4521 c' }], 4521)).toBe(1);
    expect(commitsWithoutCard([{ subject: 'b' }], undefined)).toBe(0);
  });

  it('lê o número do pacote ou do chamado', () => {
    expect(readStepRef('#8812', 'x')).toMatchObject({ text: '#8812', cardId: 8812 });
    expect(readStepRef('https://dev.azure.com/e/p/_workitems/edit/9001', 'x')).toMatchObject({ cardId: 9001, url: 'https://dev.azure.com/e/p/_workitems/edit/9001' });
    expect(readStepRef('CHG-12', 'x')).toEqual({ text: 'CHG-12', at: 'x' });
    expect(readStepRef('   ', 'x')).toBeNull();
  });

  it('escolhe o estado do board que combina com o que aconteceu', () => {
    const moves = [
      { name: 'Active', category: 'in-progress' },
      { name: 'Code Review', category: 'in-progress' },
      { name: 'Em homologação', category: 'in-progress' },
      { name: 'Closed', category: 'completed' },
    ];
    expect(pickState('started', moves)).toBe('Active');
    expect(pickState('review', moves)).toBe('Code Review');
    expect(pickState('homolog', moves)).toBe('Em homologação');
  });

  it('guarda e tira uma decisão de elo', () => {
    const links = decideLink(undefined, runKey(7), PIX);
    expect(links).toEqual({ 'run:7': PIX });
    expect(decideLink(links, runKey(7), null)).toEqual({});
    expect(readTrailLinks({ 'run:7': PIX, x: 3 })).toEqual({ 'run:7': PIX });
  });
});

describe('caminho do card no exemplo', () => {
  it('liga a execução do Azure à tarefa pela branch e acha o trabalho sem card', async () => {
    const snapshot = await sample().getSnapshot();
    const runs = ownedRuns(snapshot);
    expect(runs.find((run) => run.azureRunId === 40101)).toMatchObject({ taskId: PIX, linkedBy: 'branch' });
    const loose = looseLinks(snapshot);
    expect(loose.some((item) => item.branch === 'fix/filtro-do-extrato')).toBe(true);
    const pipeline = snapshot.pipelines.find((each) => each.id === 'portal-api')!;
    const branch = snapshot.tasks.find((task) => task.id === PIX)!.repositories[0]!.branch!;
    expect(suggestedTaskForRun(snapshot, pipeline, branch)).toBe(PIX);
    expect(suggestedTaskForRun(snapshot, pipeline, 'main')).toBeUndefined();
  });

  it('monta o caminho com as nove etapas e o que falta ligar', async () => {
    const snapshot = await sample().getSnapshot();
    const task = snapshot.tasks.find((each) => each.id === PIX)!;
    const trail = buildTrail(task, snapshot, NOW);
    expect(trail.steps.map((step) => step.id)).toEqual(['card', 'code', 'pr', 'pipeline', 'homolog', 'release', 'prod', 'hours', 'closed']);
    expect(trail.steps.find((step) => step.id === 'card')!.state).toBe('done');
    expect(trail.steps.find((step) => step.id === 'pipeline')!.state).not.toBe('todo');
    expect(trailGaps(trail)).toBeGreaterThanOrEqual(0);
  });

  it('"Não é trabalho" tira o elo da lista; ligar a um card também', async () => {
    const api = sample();
    let snapshot = await api.getSnapshot();
    const item = looseLinks(snapshot).find((each) => each.branch === 'fix/filtro-do-extrato')!;
    await api.decideTrailLink(item.key, NOT_WORK);
    snapshot = await api.getSnapshot();
    expect(looseLinks(snapshot).some((each) => each.key === item.key)).toBe(false);
    await api.decideTrailLink(item.key, null);
    snapshot = await api.getSnapshot();
    expect(looseLinks(snapshot).some((each) => each.key === item.key)).toBe(true);
    await api.decideTrailLink(item.key, PIX);
    snapshot = await api.getSnapshot();
    expect(looseLinks(snapshot).some((each) => each.key === item.key)).toBe(false);
    expect(snapshot.settings.trailLinks?.[item.key]).toBe(PIX);
    expect(item.key).toBe(branchKey('portal-web', 'fix/filtro-do-extrato'));
  });

  it('"Mostrar no Azure" espera aprovação e, aprovado, liga no card', async () => {
    const api = sample();
    const first = await api.proposeCardLinks(PIX);
    expect(first.count).toBeGreaterThan(0);
    expect((await api.proposeCardLinks(PIX)).waiting).toBe(true);
    let snapshot = await api.getSnapshot();
    const request = snapshot.chatRequests!.find((each) => each.kind === 'card-links' && each.status === 'waiting')!;
    expect(request.origin).toBe('card-trail');
    await api.approveChatRequest(request.id);
    snapshot = await api.getSnapshot();
    expect(snapshot.chatRequests!.find((each) => each.id === request.id)!.status).toBe('done');
    expect(snapshot.tasks.find((each) => each.id === PIX)!.trailSent?.length).toBeGreaterThan(0);
    // Tudo ligado: nada novo para pedir.
    expect((await api.proposeCardLinks(PIX)).count).toBe(0);
  });

  it('"Fechar o card" manda tudo para aprovar, nada sai sozinho', async () => {
    const api = sample();
    const result = await api.proposeCloseCard(PIX, ['summary', 'done']);
    expect(result.count).toBe(2);
    const snapshot = await api.getSnapshot();
    const batch = snapshot.chatRequests!.filter((each) => each.batch?.id === result.batchId);
    expect(batch.map((each) => each.kind).sort()).toEqual(['card-comment', 'card-done']);
    expect(batch.every((each) => each.status === 'waiting')).toBe(true);
  });
});
