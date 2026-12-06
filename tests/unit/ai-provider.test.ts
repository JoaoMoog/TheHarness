import { describe, expect, it } from 'vitest';
import type { Connection, Variable } from '@shared/domain/model';
import { activeAi, aiTarget, modelFor } from '@shared/domain/ai/ai-provider';
import { featuresOf } from '@shared/domain/connections/features';

const on = (id: Connection['id']): Pick<Connection, 'id' | 'status'> => ({ id, status: 'connected' });
const off = (id: Connection['id']): Pick<Connection, 'id' | 'status'> => ({ id, status: 'disconnected' });
const chosen = (value: string): Variable[] => [{ name: 'IA_PROVEDOR', value, set: true, source: 'you' }];

describe('qual IA o app usa', () => {
  it('só o Bedrock conectado: é ele', () => {
    expect(activeAi({ connections: [off('copilot'), on('bedrock')], variables: [] })).toBe('bedrock');
  });

  it('as duas conectadas: o Copilot, a não ser que a pessoa escolha o Bedrock', () => {
    const connections = [on('copilot'), on('bedrock')];
    expect(activeAi({ connections, variables: [] })).toBe('copilot');
    expect(activeAi({ connections, variables: chosen('bedrock') })).toBe('bedrock');
  });

  it('a escolhida desconectada não impede a outra de trabalhar', () => {
    expect(activeAi({ connections: [on('copilot'), off('bedrock')], variables: chosen('bedrock') })).toBe('copilot');
  });

  it('sem nenhuma conectada, nenhuma; o pedido vai para a escolhida', () => {
    expect(activeAi({ connections: [off('copilot'), off('bedrock')], variables: [] })).toBeNull();
    expect(aiTarget({ connections: [], variables: chosen('bedrock') })).toBe('bedrock');
    expect(aiTarget({ connections: [], variables: [] })).toBe('copilot');
  });

  it('cada IA usa o modelo dela', () => {
    expect(modelFor({ connections: [on('copilot')], variables: [] })).toBe('auto');
    expect(modelFor({ connections: [on('bedrock')], variables: [] })).toBe('anthropic.claude-opus-5-5');
  });

  it('os recursos de IA ligam com qualquer uma das duas', () => {
    const features = featuresOf([on('bedrock'), on('folders')]);
    expect(features.ai).toBe(true);
    expect(features.organize).toBe(true);
    expect(features.prevalidate).toBe(true);
    expect(featuresOf([off('bedrock'), off('copilot')]).ai).toBe(false);
  });
});
