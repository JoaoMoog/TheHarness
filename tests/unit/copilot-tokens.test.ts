import { describe, expect, it } from 'vitest';
import { cacheShare, createMeter, dollarsPerMillion, estimateCredits, flexOption, meterNote, shouldWrapUp } from '../../src/main/adapters/ai/copilot-tokens';
import type { ModelBilling } from '../../src/main/adapters/ai/copilot-tokens';
import { billingOf, catalogOf } from '../../src/main/adapters/ai/copilot';
import { withTokens } from '../../src/shared/domain/costs/spend-log';
import { costDashboard } from '../../src/shared/domain/costs/dashboard';
import { buildSampleSnapshot } from '../../src/shared/adapters/sample/snapshot';
import { prevalidationKey } from '../../src/shared/domain/ai/prevalidation';

// 1 crédito = US$ 0,01. Um lote de 1 milhão de tokens a 300 créditos = US$ 3 por milhão.
const credits: ModelBilling = { unit: 'ai_credits', flex: true, prices: { inputPrice: 300, outputPrice: 1500, cacheReadPrice: 30, batchSize: 1_000_000 } };
const nano: ModelBilling = { unit: 'nano_aiu', flex: false, prices: { inputPrice: 300e9, outputPrice: 1500e9, batchSize: 1_000_000 } };

describe('gastar menos com o Copilot', () => {
  it('lê o preço por token que o Copilot publica, nas duas unidades', () => {
    expect(dollarsPerMillion(credits)).toEqual({ input: 3, output: 15 });
    expect(dollarsPerMillion(nano)).toEqual({ input: 3, output: 15 });
    expect(dollarsPerMillion({ unit: 'ai_credits', flex: false })).toBeUndefined();
  });

  it('a lista de modelos traz o preço e o flex de cada um', () => {
    const models = [{ id: 'gpt-5.5', billing: { multiplier: 1, tokenPrices: { inputPrice: 300, outputPrice: 1500, batchSize: 1_000_000 } }, supportedServiceTiers: ['default', 'flex'] }, { id: 'auto' }];
    const billing = billingOf(models, [{ modelId: 'gpt-5.5', unit: 'ai_credits' }]);
    expect(billing.get('gpt-5.5')).toMatchObject({ flex: true, unit: 'ai_credits' });
    expect(catalogOf(models, [], billing).find((model) => model.id === 'gpt-5.5')).toMatchObject({ dollars: { input: 3, output: 15 } });
  });

  it('a conta usa os créditos que o Copilot informa; sem eles, o preço publicado, e nunca conta "de graça"', () => {
    const meter = createMeter('gpt-5.5', () => credits);
    meter.add({ model: 'gpt-5.5', inputTokens: 1000, outputTokens: 100, copilotUsage: { totalNanoAiu: 2e9 } });
    expect(meter.credits).toBe(2);
    // 1.000 de entrada, dos quais 500 do cache, e 100 de saída, sem créditos informados.
    meter.add({ model: 'gpt-5.5', inputTokens: 1000, cacheReadTokens: 500, outputTokens: 100, aiCreditsStatus: 'unavailable' });
    const guess = estimateCredits({ input: 1000, cacheRead: 500, cacheWrite: 0, output: 100 }, credits);
    expect(guess).toBeCloseTo((500 * 300 + 500 * 30 + 100 * 1500) / 1_000_000);
    expect(meter.credits).toBeCloseTo(2 + guess);
    expect(meter.estimated).toBeCloseTo(guess);
    // Sem preço publicado: a resposta fica marcada como sem custo conhecido.
    const blind = createMeter('x');
    blind.add({ inputTokens: 10, outputTokens: 1, aiCreditsStatus: 'unavailable' });
    expect(blind.unknown).toBe(1);
    expect(meterNote(blind)).toMatchObject({ unpricedAnswers: 1 });
    expect(cacheShare(meter.tokens)).toBeCloseTo(0.25);
  });

  it('avisa o agente uma vez, a partir de 80% do teto', () => {
    expect(shouldWrapUp(39, 50, false)).toBe(false);
    expect(shouldWrapUp(40, 50, false)).toBe(true);
    expect(shouldWrapUp(45, 50, true)).toBe(false);
  });

  it('o flex só no que pode esperar, e só se o modelo aceitar', () => {
    expect(flexOption('write the briefing', credits)).toEqual({ serviceTier: { tier: 'flex' } });
    expect(flexOption('write the briefing', nano)).toEqual({});
    expect(flexOption('organize', credits)).toEqual({});
  });

  it('o painel de custos diz quanto do que a IA leu veio do cache', () => {
    const now = new Date('2026-12-13T15:00:00');
    const start = { ...buildSampleSnapshot(now), spendLog: [] };
    expect(costDashboard(start, 'month', now).cacheShare).toBeUndefined();
    const read = withTokens(withTokens(start, { input: 1000, output: 10, cacheRead: 700 }, now.toISOString()), { input: 1000, output: 10, cacheRead: 100 }, now.toISOString());
    expect(read.spendLog?.at(-1)?.tokens).toEqual({ input: 2000, output: 20, cacheRead: 800 });
    expect(costDashboard(read, 'month', now).cacheShare).toBeCloseTo(0.4);
  });

  it('o resumo da pré-validação muda quando o card, o código ou o modelo mudam', () => {
    const base = { text: 'Total no PDF', systemId: 's1', model: 'auto', code: ['abc'], noteIds: ['n2', 'n1'] };
    expect(prevalidationKey(base)).toBe(prevalidationKey({ ...base, noteIds: ['n1', 'n2'] }));
    expect(prevalidationKey(base)).not.toBe(prevalidationKey({ ...base, code: ['abd'] }));
    expect(prevalidationKey(base)).not.toBe(prevalidationKey({ ...base, text: 'Total no PDF.' }));
    expect(prevalidationKey(base)).not.toBe(prevalidationKey({ ...base, model: 'gpt-5.5' }));
  });
});
