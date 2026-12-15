import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Services } from '@shared/application/ports';
import { habitsActions } from '@shared/application/habits/habits';
import { chatActions } from '@shared/application/chat/chat';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { withSampleDeliveries } from '@shared/adapters/sample/deliveries';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { RECIPE_MIN_TIMES, recipeDrafts, recipeFrom, recipeSuggestion, releaseForRecipe, withDidLog } from '@shared/domain/habits/recipes';
import { PINS_MAX, PIN_IDLE_DAYS, evaluatePin, livePins, pinByRules, pinTitle } from '@shared/domain/habits/pins';
import type { Pin } from '@shared/domain/habits/pins';
import { cardReleases, deliveryCard, deliveryCardText } from '@shared/domain/rituals/delivery-card';
import { dailySummaryText, teamDaily } from '@shared/domain/rituals/team-daily';
import { makeRetro, readRetroAnswer, retroText } from '@shared/domain/rituals/retro';
import { teamGroupOf } from '@shared/domain/rituals/team-group';
import { settledRequest, waitingInBatch } from '@shared/domain/chat/requests';
import { nowQueue } from '@shared/domain/control/now-queue';
import { forApproval } from '@shared/domain/control/room';

const NOW = new Date('2026-12-15T13:00:00Z');
const plain = buildSampleSnapshot(NOW);
const delivered = withSampleDeliveries(buildSampleSnapshot(NOW), NOW);

function host(start: Snapshot, services: Services = createFakeServices({ delayMs: 0, projects: () => start.azureProjects })) {
  let current = start;
  let id = 0;
  const base = {
    read: () => current,
    write: (next: Snapshot) => {
      current = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++id}` }),
    services,
  };
  const concludeTask = vi.fn(async (_taskId: string): Promise<void> => undefined);
  const tellRequester = vi.fn(async (_taskId: string): Promise<void> => undefined);
  const chat = chatActions({ ...base, commentOnCard: vi.fn(async () => undefined), makeIncidentCard: vi.fn(async () => undefined), concludeTask, tellRequester } as never);
  return { habits: habitsActions(base), chat, concludeTask, tellRequester, now: () => current };
}

describe('receitas', () => {
  it('sugere o que a pessoa repetiu depois de 3 Subidas', () => {
    const suggestion = recipeSuggestion(delivered, NOW);
    expect(suggestion).not.toBeNull();
    expect(suggestion!.times).toBeGreaterThanOrEqual(RECIPE_MIN_TIMES);
    expect(suggestion!.steps).toEqual(['cards-done', 'notes-teams', 'tell-requesters']);
  });

  it('não sugere sem histórico, nem o que a pessoa já guardou ou recusou', () => {
    expect(recipeSuggestion(plain, NOW)).toBeNull();
    const key = recipeSuggestion(delivered, NOW)!.key;
    expect(recipeSuggestion({ ...delivered, settings: { ...delivered.settings, recipeNever: [key] } }, NOW)).toBeNull();
    const later = { key, until: new Date(NOW.getTime() + 86_400_000).toISOString() };
    expect(recipeSuggestion({ ...delivered, settings: { ...delivered.settings, recipeLater: later } }, NOW)).toBeNull();
  });

  it('monta os pedidos da Subida mais nova: concluir cards, notas no grupo e avisar quem pediu', () => {
    const recipe = recipeFrom(recipeSuggestion(delivered, NOW)!, { id: 'r1', at: NOW.toISOString() });
    const release = releaseForRecipe(delivered, recipe, NOW)!;
    expect(release.id).toBe('rel-5');
    const { drafts, skipped } = recipeDrafts(delivered, recipe, release);
    expect(skipped).toEqual([]);
    expect(drafts.map((each) => each.draft.kind)).toEqual(['card-done', 'card-done', 'teams-post', 'teams-message', 'teams-message']);
    const post = drafts.find((each) => each.draft.kind === 'teams-post')!.draft;
    expect(post).toMatchObject({ chatId: '19:time-pagamentos@thread.v2', to: 'Time Pagamentos' });
  });

  it('sem grupo do time, o post das notas fica de fora e diz por quê', () => {
    const recipe = recipeFrom(recipeSuggestion(delivered, NOW)!, { id: 'r1', at: NOW.toISOString() });
    const noGroup = { ...delivered, variables: delivered.variables.filter((each) => !each.name.startsWith('TEAMS_TIME')) };
    expect(teamGroupOf(noGroup.variables)).toBeNull();
    const { skipped } = recipeDrafts(noGroup, recipe, releaseForRecipe(noGroup, recipe, NOW)!);
    expect(skipped).toContainEqual({ step: 'notes-teams', why: 'no-group' });
  });

  it('rodar põe tudo em "Para aprovar" como um lote, e nada sai antes', async () => {
    const { habits, now } = host(delivered);
    const saved = await habits.saveRecipe({ name: 'Fechar Subida', steps: ['cards-done', 'notes-teams', 'tell-requesters'] });
    const result = await habits.runRecipe(saved.id, { releaseId: 'rel-5' });
    expect(result.created).toBe(5);
    const waiting = waitingInBatch(now().chatRequests ?? [], result.batchId!);
    expect(waiting).toHaveLength(5);
    expect(waiting.every((each) => each.status === 'waiting' && each.batch?.name === 'Fechar Subida')).toBe(true);
    expect(forApproval(now(), NOW, null).filter((item) => item.kind === 'chat-request')).toHaveLength(5);
    // Rodou para esta Subida: o "Agora" não oferece de novo.
    expect(releaseForRecipe(now(), now().settings.recipes![0]!, NOW)).toBeUndefined();
  });

  it('aprovar o "concluir card" conclui no Azure, e o aviso a quem pediu marca a tarefa', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => delivered.azureProjects });
    const postToChat = vi.fn(async () => ({ id: 'm-1' }));
    const teamsOn = { ...delivered, connections: delivered.connections.map((each) => (each.id === 'teams' ? { ...each, status: 'connected' as const } : each)) };
    const { habits, chat, concludeTask, tellRequester, now } = host(teamsOn, { ...services, teams: { ...services.teams, postToChat } } as unknown as Services);
    const saved = await habits.saveRecipe({ name: 'Fechar Subida', steps: ['cards-done', 'tell-requesters'] });
    await habits.runRecipe(saved.id, { releaseId: 'rel-5' });
    const requests = now().chatRequests!;
    const card = requests.find((each) => each.kind === 'card-done')!;
    await chat.approveChatRequest(card.id);
    expect(concludeTask).toHaveBeenCalledWith(card.kind === 'card-done' ? card.taskId : '');
    const tell = requests.find((each) => each.tellsTaskId)!;
    await chat.approveChatRequest(tell.id);
    expect(postToChat).toHaveBeenCalledWith(expect.objectContaining({ chatId: '19:marina' }));
    expect(tellRequester).toHaveBeenCalledWith(tell.tellsTaskId);
  });

  it('registra o que a pessoa fez depois da Subida', () => {
    const before = { ...delivered, didLog: [] };
    const next = { ...before, tasks: before.tasks.map((task) => (task.id === 't-5142' ? { ...task, stage: 'done' as const } : task)) };
    const marked = withDidLog(before, next, NOW.toISOString());
    expect(marked.didLog).toContainEqual(expect.objectContaining({ step: 'cards-done', releaseId: 'rel-5' }));
  });
});

describe('blocos fixados da conversa', () => {
  it('entende pela regra, sem IA, as perguntas comuns', () => {
    expect(pinByRules('quais PRs do Portal esperam revisão há mais de 2 dias?', delivered)).toMatchObject({ source: 'reviews', olderThanDays: 2 });
    expect(pinByRules('pipelines que falharam hoje', delivered)).toMatchObject({ source: 'runs', failedOnly: true });
    expect(pinByRules('qual a previsão do tempo?', delivered)).toBeNull();
  });

  it('o bloco se atualiza com o estado do app', () => {
    const query = pinByRules('pipelines que falharam', delivered)!;
    const items = evaluatePin(delivered, query, NOW);
    expect(items.length).toBeGreaterThan(0);
    expect(pinTitle('quais pipelines falharam hoje?').length).toBeLessThanOrEqual(60);
  });

  it('cabem 3 e somem depois de 14 dias sem uso', async () => {
    const { habits, now } = host(delivered);
    for (const question of ['PRs para revisar', 'pipelines que falharam', 'tarefas paradas há mais de 3 dias']) expect((await habits.pinQuestion(question)).ok).toBe(true);
    expect(now().settings.pins).toHaveLength(PINS_MAX);
    expect(await habits.pinQuestion('erros em produção')).toEqual({ ok: false, why: 'full' });
    const old = now().settings.pins!.map((pin): Pin => ({ ...pin, usedAt: new Date(NOW.getTime() - (PIN_IDLE_DAYS + 1) * 86_400_000).toISOString() }));
    expect(livePins(old, NOW)).toEqual([]);
  });

  it('a pergunta que a regra não entende vai uma vez ao Copilot', async () => {
    const assist = vi.fn(async () => ({ answer: JSON.stringify({ source: 'incidents' }), credits: 1 }));
    const services = createFakeServices({ delayMs: 0, projects: () => delivered.azureProjects });
    const ai = { ...services, ai: { ...services.ai, assist } } as unknown as Services;
    const { habits, now } = host({ ...delivered, features: { ...delivered.features, ai: true } }, ai);
    const result = await habits.pinQuestion('o que está ruim?');
    if (result.ok) expect(now().settings.pins![0]!.by).toBe('ai');
  });
});

describe('modo daily', () => {
  it('uma pessoa por vez, com o último dia, agora e o que travou; quem usa o app por último', () => {
    const people = teamDaily(delivered, NOW, 'João');
    expect(people.length).toBeGreaterThan(1);
    expect(people.at(-1)!.mine).toBe(true);
    expect(people.some((person) => person.stuck.length > 0)).toBe(true);
    const text = dailySummaryText(people, NOW);
    expect(text).toContain('Para tratar depois da daily');
  });
});

describe('retrospectiva', () => {
  it('números da sprint e 3 perguntas, e o texto para copiar', () => {
    const retro = makeRetro(delivered, NOW, 14);
    expect(retro.questions).toHaveLength(3);
    expect(retroText(retro)).toContain('Para conversar:');
  });

  it('lê só uma resposta da IA com perguntas de verdade', () => {
    expect(readRetroAnswer({ questions: ['Por que esperou?', 'O que ajudou?', 'O que mudar?'] })).toHaveLength(3);
    expect(readRetroAnswer({ questions: [] })).toBeNull();
    expect(readRetroAnswer('nada')).toBeNull();
  });

  it('o combinado volta na próxima retro com o antes e o depois', async () => {
    const { habits, now } = host(delivered);
    await habits.makeRetro(14);
    await habits.saveRetroAgreement({ text: 'PR pequeno', metric: 'reworks' });
    expect(now().retro?.agreement).toMatchObject({ text: 'PR pequeno', metric: 'reworks' });
    const next = makeRetro(now(), new Date(NOW.getTime() + 14 * 86_400_000), 14);
    expect(next.previous?.agreement.text).toBe('PR pequeno');
  });
});

describe('cartão de entrega', () => {
  it('só para Subida que terminou bem nos últimos 7 dias', () => {
    expect(cardReleases(plain, NOW)).toEqual([]);
    expect(cardReleases(delivered, NOW).map((release) => release.id)[0]).toBe('rel-5');
  });

  it('diz o que entrou e quem pediu', () => {
    const release = delivered.releases!.find((each) => each.id === 'rel-5')!;
    const card = deliveryCard(delivered, release);
    expect(card.changes).toBe(2);
    expect(card.askers).toEqual(['Marina Duarte']);
    expect(deliveryCardText(delivered, release)).toContain('Obrigado, Marina Duarte!');
  });

  it('o post com a imagem espera o "Aprovar"; decidido, a imagem não fica guardada', async () => {
    const { habits, now } = host(delivered);
    await habits.postToTeam({ origin: 'delivery', text: 'Entregue', image: 'iVBORw0KGgo=', releaseId: 'rel-5' });
    const request = now().chatRequests![0]!;
    expect(request).toMatchObject({ kind: 'teams-post', status: 'waiting', origin: 'delivery', releaseId: 'rel-5' });
    const settled = settledRequest({ ...request, status: 'done' });
    expect('image' in settled && settled.image).toBeFalsy();
  });

  it('sem grupo do time, postar avisa em vez de inventar destino', async () => {
    const noGroup = { ...delivered, variables: delivered.variables.filter((each) => !each.name.startsWith('TEAMS_TIME')) };
    const { habits } = host(noGroup);
    await expect(habits.postToTeam({ origin: 'retro', text: 'Retro' })).rejects.toThrow('no-team-group');
  });
});

describe('"Agora" e o que fica guardado', () => {
  it('oferece rodar a receita e o cartão da Subida que foi ao ar', () => {
    const recipe = { ...recipeFrom(recipeSuggestion(delivered, NOW)!, { id: 'r1', at: NOW.toISOString() }) };
    const withRecipe = { ...delivered, settings: { ...delivered.settings, recipes: [recipe] } };
    const kinds = nowQueue(withRecipe, { needs: [], now: NOW }).map((item) => item.kind);
    expect(kinds).toContain('recipe-run');
    expect(kinds).toContain('delivered');
    expect(nowQueue(delivered, { needs: [], now: NOW }).map((item) => item.kind)).toContain('recipe-suggest');
    expect(nowQueue(plain, { needs: [], now: NOW }).some((item) => ['recipe-run', 'recipe-suggest', 'delivered'].includes(item.kind))).toBe(false);
  });

  it('receitas, blocos, registro do que fez e o combinado sobrevivem a fechar o app', async () => {
    const { habits, now } = host(delivered);
    await habits.saveRecipe({ name: 'Fechar Subida', steps: ['cards-done'] });
    await habits.pinQuestion('PRs para revisar');
    await habits.makeRetro(14);
    await habits.saveRetroAgreement({ text: 'PR pequeno', metric: 'reworks' });
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(now(), NOW)))), [], new Set(), NOW);
    expect(back.settings.recipes?.[0]?.name).toBe('Fechar Subida');
    expect(back.settings.pins).toHaveLength(1);
    expect(back.didLog?.length).toBeGreaterThan(0);
    expect(back.retro?.agreement?.text).toBe('PR pequeno');
  });
});
