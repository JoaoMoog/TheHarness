import { describe, expect, it } from 'vitest';
import type { Connection, Variable } from '@shared/domain/model';
import { activeAi, aiTarget, modelFor } from '@shared/domain/ai/ai-provider';
import { featuresOf } from '@shared/domain/connections/features';
import { variableDef } from '@shared/domain/connections/variables';

const on = (id: Connection['id']): Pick<Connection, 'id' | 'status'> => ({ id, status: 'connected' });
const off = (id: Connection['id']): Pick<Connection, 'id' | 'status'> => ({ id, status: 'disconnected' });
const model = (value: string): Variable[] => [{ name: 'COPILOT_MODELO', value, set: true, source: 'you' }];

// Decisão de 13/12/2026: toda a IA do app é o GitHub Copilot do usuário; a AWS (a conexão de id `bedrock`) só serve a voz, a produção e os custos.
describe('qual IA o app usa', () => {
  it('é sempre o Copilot: a AWS conectada não vira IA', () => {
    expect(activeAi({ connections: [off('copilot'), on('bedrock')], variables: [] })).toBeNull();
    expect(activeAi({ connections: [on('copilot'), on('bedrock')], variables: [] })).toBe('copilot');
    expect(aiTarget({ connections: [on('bedrock')], variables: [] })).toBe('copilot');
  });

  it('sem o Copilot conectado, nenhuma; o pedido vai para o Copilot, que diz o que falta', () => {
    expect(activeAi({ connections: [off('copilot')], variables: [] })).toBeNull();
    expect(aiTarget({ connections: [], variables: [] })).toBe('copilot');
  });

  it('o modelo é o do Copilot: "auto" ou o de Administração', () => {
    expect(modelFor({ connections: [on('copilot')], variables: [] })).toBe('auto');
    expect(modelFor({ connections: [on('copilot'), on('bedrock')], variables: model('gpt-5.5') })).toBe('gpt-5.5');
  });

  it('os recursos de IA só ligam com o Copilot', () => {
    expect(featuresOf([on('bedrock'), on('folders')]).ai).toBe(false);
    const features = featuresOf([on('copilot'), on('folders')]);
    expect(features.ai).toBe(true);
    expect(features.organize).toBe(true);
    expect(features.prevalidate).toBe(true);
  });

  it('não há mais escolha de provedor nem modelo do Bedrock em Administração', () => {
    expect(variableDef('IA_PROVEDOR')).toBeUndefined();
    expect(variableDef('BEDROCK_MODELO')).toBeUndefined();
    expect(variableDef('AWS_BEARER_TOKEN_BEDROCK')).toBeUndefined();
    // A voz do Polly também saiu (0.66.0).
    expect(variableDef('POLLY_VOZ')).toBeUndefined();
    expect(variableDef('POLLY_REGIAO')).toBeUndefined();
  });
});
