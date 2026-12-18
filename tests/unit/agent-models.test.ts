import { describe, expect, it } from 'vitest';
import type { AiModelCatalog, AiModelInfo } from '@shared/domain/model';
import { AGENT_WEIGHT, agentModelOf, defaultLevel, effortFor, modelSpec, readAgentLevels, readAgentModels, readModelCatalogs, readModelSpec, suggestedModel, withAgentLevel, withAgentModel } from '@shared/domain/ai/agent-models';
import { modelFor } from '@shared/domain/ai/ai-provider';
import { migrate } from '@shared/application/persisted';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createSampleApi } from '@shared/adapters/sample/api';
import { SAMPLE_COPILOT_MODELS } from '@shared/adapters/sample/fake-services';

const NOW = new Date('2026-12-11T15:00:00.000Z');
const catalog = (models: AiModelInfo[]): AiModelCatalog => ({ fetchedAt: NOW.toISOString(), models });

describe('o modelo de cada agente', () => {
  it('cada agente tem o peso do trabalho dele: corrigir e revisar código é pesado; ler o Teams e escrever, leve', () => {
    expect(AGENT_WEIGHT.fixer).toBe('heavy');
    expect(AGENT_WEIGHT['code-reviewer']).toBe('heavy');
    expect(AGENT_WEIGHT.prevalidator).toBe('medium');
    expect(AGENT_WEIGHT.organizer).toBe('light');
    expect(AGENT_WEIGHT.writer).toBe('light');
  });

  it('no Copilot com Fusion: código pesado na Fusion High; médio no equilibrado com raciocínio médio; leve no mais barato com raciocínio baixo', () => {
    const copilot = catalog(SAMPLE_COPILOT_MODELS);
    expect(suggestedModel(copilot, 'heavy')).toEqual({ model: 'fusion', tier: 'high' });
    expect(suggestedModel(copilot, 'medium')).toEqual({ model: 'claude-sonnet-4.6', effort: 'medium' });
    expect(suggestedModel(copilot, 'light')).toEqual({ model: 'gpt-5.4-mini', effort: 'low' });
  });

  it('sem a Fusion: o mais forte que aceita raciocínio, no alto', () => {
    const plain = catalog(SAMPLE_COPILOT_MODELS.filter((model) => model.id !== 'fusion'));
    expect(suggestedModel(plain, 'heavy')).toEqual({ model: 'claude-opus-5.5', effort: 'high' });
  });

  it('o Copilot Free (só o Automático): todo agente fica no Automático; sem lista, nenhuma sugestão', () => {
    const free = catalog([{ id: 'auto', name: 'Automático', router: true, strength: 'balanced' }]);
    expect(suggestedModel(free, 'heavy')).toEqual({ model: 'auto' });
    expect(suggestedModel(free, 'light')).toEqual({ model: 'auto' });
    expect(suggestedModel(undefined, 'heavy')).toBeUndefined();
    // Um modelo que a empresa não liberou nunca é sugerido.
    expect(suggestedModel(catalog([{ id: 'x', name: 'X', strength: 'strong', disabled: true }]), 'heavy')).toBeUndefined();
  });

  it('o raciocínio fica no nível mais perto que o modelo aceita', () => {
    expect(effortFor({ efforts: ['low', 'medium', 'high'] }, 'high')).toBe('high');
    expect(effortFor({ efforts: ['low', 'medium'] }, 'high')).toBe('medium');
    expect(effortFor({ efforts: ['medium', 'high'] }, 'low')).toBe('medium');
    expect(effortFor({ efforts: [] }, 'high')).toBeUndefined();
  });

  it('o modelo vai num texto só, e volta igual', () => {
    expect(modelSpec({ model: 'fusion', tier: 'high', effort: 'high' })).toBe('fusion#tier=high&effort=high');
    expect(readModelSpec('fusion#tier=high&effort=high')).toEqual({ model: 'fusion', tier: 'high', effort: 'high' });
    expect(readModelSpec('anthropic.claude-opus-5-5')).toEqual({ model: 'anthropic.claude-opus-5-5' });
    expect(modelSpec({ model: 'auto' })).toBe('auto');
  });

  it('cada pedido à IA leva o modelo do agente que faz o trabalho; sem agente, o de Administração', () => {
    const sample = buildSampleSnapshot(NOW);
    expect(modelFor(sample, 'fixer')).toBe('fusion#tier=high');
    // Os dois modelos (18/12): quem não escreve código usa o Haiku 5.5 da lista.
    expect(modelFor(sample, 'prevalidator')).toBe('claude-haiku-5.5#effort=low');
    expect(modelFor(sample, 'organizer')).toBe('claude-haiku-5.5#effort=low');
    // O do especialista em teste a pessoa trocou.
    expect(modelFor(sample, 'tester')).toBe('claude-sonnet-4.6#effort=high');
    expect(modelFor(sample)).toBe('auto');
    // Sem a lista: o de Administração, como antes.
    expect(modelFor({ ...sample, settings: { ...sample.settings, modelCatalogs: undefined, agentModels: undefined } }, 'fixer')).toBe('auto');
  });

  it('a escolha da pessoa vale enquanto a conta tem o modelo; se ele some, volta o sugerido e o app avisa', () => {
    const settings = { modelCatalogs: { copilot: catalog(SAMPLE_COPILOT_MODELS) }, agentModels: { copilot: { fixer: { model: 'claude-opus-5.5', effort: 'max' } } } };
    expect(agentModelOf(settings, 'copilot', 'fixer')).toEqual({ choice: { model: 'claude-opus-5.5', effort: 'max' }, source: 'mine', level: 'premium' });
    const gone = { ...settings, modelCatalogs: { copilot: catalog(SAMPLE_COPILOT_MODELS.filter((model) => model.id !== 'claude-opus-5.5')) } };
    expect(agentModelOf(gone, 'copilot', 'fixer')).toEqual({ choice: { model: 'fusion', tier: 'high' }, source: 'suggested', level: 'premium', gone: { model: 'claude-opus-5.5', effort: 'max' } });
    expect(agentModelOf(settings, 'copilot', 'writer')).toEqual({ choice: { model: 'claude-haiku-5.5', effort: 'low' }, source: 'suggested', level: 'economy' });
  });

  it('três níveis (0.36.0): o nível escolhe o modelo da lista, e continua valendo quando a lista muda', () => {
    const models = { copilot: catalog(SAMPLE_COPILOT_MODELS) };
    // De fábrica, cada agente tem o nível do tamanho do trabalho dele.
    expect(defaultLevel('writer')).toBe('economy');
    expect(defaultLevel('prevalidator')).toBe('balanced');
    expect(defaultLevel('fixer')).toBe('premium');
    // O escritor no Caprichado usa o mesmo modelo que o corretor usa de fábrica.
    const levels = withAgentLevel(undefined, 'writer', 'premium');
    expect(levels).toEqual({ writer: 'premium' });
    const premium = agentModelOf({ modelCatalogs: models, agentLevels: levels }, 'copilot', 'writer');
    expect(premium).toMatchObject({ source: 'suggested', level: 'premium' });
    expect(premium?.choice.model).toBe(agentModelOf({ modelCatalogs: models }, 'copilot', 'fixer')?.choice.model);
    // Voltar ao nível de fábrica não guarda nada.
    expect(withAgentLevel(levels, 'writer', 'economy')).toEqual({});
    // Um modelo fixado passa na frente do nível; tirar o fixado devolve o nível.
    const pinned = { modelCatalogs: models, agentLevels: levels, agentModels: { copilot: { writer: { model: 'gpt-5.4' } } } };
    expect(agentModelOf(pinned, 'copilot', 'writer')).toMatchObject({ source: 'mine', level: 'premium', choice: { model: 'gpt-5.4' } });
    expect(withAgentModel(pinned, 'copilot', 'writer', null)).toEqual({});
    // A lista mudou (o mais forte saiu): o nível escolhe outro, sem a pessoa mexer.
    const smaller = { copilot: catalog(SAMPLE_COPILOT_MODELS.filter((model) => model.id !== premium?.choice.model)) };
    const after = agentModelOf({ modelCatalogs: smaller, agentLevels: levels }, 'copilot', 'writer');
    expect(after?.level).toBe('premium');
    expect(after?.choice.model).not.toBe(premium?.choice.model);
    // O arquivo guarda só agentes e níveis conhecidos.
    expect(readAgentLevels({ writer: 'premium', fixer: 'turbo', ninguem: 'economy' })).toEqual({ writer: 'premium' });
  });

  it('escolher o mesmo que o sugerido (ou "sugerido") não guarda nada', () => {
    const settings = { modelCatalogs: { copilot: catalog(SAMPLE_COPILOT_MODELS) } };
    expect(withAgentModel(settings, 'copilot', 'fixer', { model: 'fusion', tier: 'high' })).toEqual({});
    const mine = withAgentModel(settings, 'copilot', 'fixer', { model: 'claude-opus-5.5', effort: 'high' });
    expect(mine).toEqual({ copilot: { fixer: { model: 'claude-opus-5.5', effort: 'high' } } });
    expect(withAgentModel({ ...settings, agentModels: mine }, 'copilot', 'fixer', null)).toEqual({});
  });

  it('o arquivo de dados guarda as escolhas e as listas; o que não é de um agente ou provedor conhecido fica de fora', () => {
    expect(readAgentModels({ copilot: { fixer: { model: 'gpt-5.4', effort: 'high' }, ninguem: { model: 'x' } }, openai: { fixer: { model: 'y' } } })).toEqual({ copilot: { fixer: { model: 'gpt-5.4', effort: 'high' } } });
    expect(readAgentModels({ copilot: { fixer: { model: 3 } } })).toBeUndefined();
    expect(readModelCatalogs({ copilot: { fetchedAt: NOW.toISOString(), models: [{ id: 'a', name: 'A', strength: 'strong' }, { id: 'b', strength: 'enorme' }] } })).toEqual({
      copilot: { fetchedAt: NOW.toISOString(), models: [{ id: 'a', name: 'A', strength: 'strong' }] },
    });
    const state = migrate({ version: 5, settings: { agentModels: { copilot: { writer: { model: 'gpt-5.4-mini' } } }, modelCatalogs: { copilot: { fetchedAt: NOW.toISOString(), models: SAMPLE_COPILOT_MODELS } } } });
    expect(state.settings.agentModels).toEqual({ copilot: { writer: { model: 'gpt-5.4-mini' } } });
    expect(state.settings.modelCatalogs?.copilot?.models).toHaveLength(SAMPLE_COPILOT_MODELS.length);
    // Desde a 0.34 a IA é só o Copilot: as escolhas e as listas do Bedrock de antes ficam de fora ao abrir.
    const old = migrate({ version: 5, settings: { agentModels: { bedrock: { writer: { model: 'anthropic.claude-haiku-5-5' } } }, modelCatalogs: { bedrock: { fetchedAt: NOW.toISOString(), models: [{ id: 'a', name: 'A', strength: 'strong' }] } } } });
    expect(old.settings).not.toHaveProperty('agentModels');
    expect(old.settings).not.toHaveProperty('modelCatalogs');
    expect(migrate({ version: 5, settings: {} }).settings).not.toHaveProperty('agentModels');
  });

  it('"Atualizar lista" pede de novo ao provedor e guarda a lista com a hora', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0 });
    const before = api.getSnapshot();
    await api.saveSettings({ modelCatalogs: undefined });
    await api.refreshAiModels('copilot');
    const after = api.getSnapshot().settings.modelCatalogs?.copilot;
    expect(after?.fetchedAt).toBe(NOW.toISOString());
    expect(after?.models.map((model) => model.name)).toContain('Copilot Fusion High');
    expect(before.settings.modelCatalogs?.copilot).toBeDefined();
  });
});
