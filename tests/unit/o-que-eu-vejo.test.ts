import { describe, expect, it } from 'vitest';
import { shouldAskRole } from '@shared/domain/control/roles';
import { LISTED_FUNCTIONS, blockOnlyFunction, screenFunctionOfBlock } from '@shared/domain/settings/functions';

describe('"O que eu vejo" e a pergunta do papel (ideia 10)', () => {
  it('pergunta o papel uma vez, a uma pessoa (o robô dos testes só quando pede)', () => {
    expect(shouldAskRole({ role: undefined, dismissed: false, automated: false })).toBe(true);
    expect(shouldAskRole({ role: 'qa', dismissed: false, automated: false })).toBe(false);
    expect(shouldAskRole({ role: undefined, dismissed: true, automated: false })).toBe(false);
    expect(shouldAskRole({ role: undefined, dismissed: false, automated: true })).toBe(false);
    expect(shouldAskRole({ role: undefined, dismissed: false, automated: true, forced: true })).toBe(true);
  });

  it('um bloco que é a função inteira tem uma chave só; a lista de funções fica com as telas e a voz', () => {
    expect(blockOnlyFunction('team')).toBe('team');
    expect(blockOnlyFunction('feed')).toBe('feed');
    expect(blockOnlyFunction('awsCost')).toBeUndefined();
    expect(screenFunctionOfBlock('awsCost')).toBe('costs');
    expect(screenFunctionOfBlock('checkin')).toBe('checkin');
    expect(LISTED_FUNCTIONS.map((fn) => fn.id)).toEqual(['plan', 'brain', 'firstDay', 'costs', 'quality', 'environments', 'checkin', 'voice']);
  });
});
