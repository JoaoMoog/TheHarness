import { describe, expect, it } from 'vitest';
import { PLACES, hashFor, isSameTab, parseHash, placeOf } from '../../src/shared/contracts/routes';
import type { Route } from '../../src/shared/contracts/routes';
import { APP_FUNCTIONS, isBlockHidden, isScreenHidden, normalizeHidden, shownBlocks, toggleFunction } from '../../src/shared/domain/settings/functions';
import { ROOM_BLOCKS } from '../../src/shared/domain/control/layout';
import { t } from '../../src/shared/presentation/textos';

const tabsOf = (id: string): string[] =>
  (PLACES.find((place) => place.id === id)?.tabs ?? []).map((tab) => (tab.screen === 'settings' && tab.part ? `settings:${tab.part}` : tab.screen));

describe('o menu revisto (0.29.0)', () => {
  it('Sala tem o Plano da semana; Entregas só o que sobe; Inteligência com 4 abas; Ajustes com Funções', () => {
    expect(tabsOf('room')).toEqual(['control', 'plan']);
    expect(tabsOf('delivery')).toEqual(['promotions', 'environments', 'pipelines']);
    expect(tabsOf('intelligence')).toEqual(['agents', 'brain', 'costs', 'learning']);
    expect(tabsOf('settings')).toEqual(['settings', 'connections', 'settings:functions', 'settings:advanced']);
  });

  it('o Primeiro dia mora dentro do Cérebro: a aba do Cérebro fica acesa', () => {
    expect(placeOf({ screen: 'firstDay' })).toBe('intelligence');
    expect(isSameTab({ screen: 'brain' }, { screen: 'firstDay' })).toBe(true);
    expect(placeOf({ screen: 'plan' })).toBe('room');
  });

  it('os links antigos continuam abrindo o lugar certo', () => {
    expect(parseHash('#aprender')).toEqual({ screen: 'learning' });
    expect(parseHash('#qualidade')).toEqual({ screen: 'learning' });
    expect(hashFor({ screen: 'learning' })).toBe('#qualidade');
    expect(parseHash('#planejar')).toEqual({ screen: 'plan' });
    expect(parseHash('#primeiro-dia')).toEqual({ screen: 'firstDay' });
    expect(parseHash('#custos')).toEqual({ screen: 'costs' });
    expect(parseHash('#ajustes-avancado')).toEqual({ screen: 'settings', part: 'advanced' });
  });

  it('Funções tem endereço próprio, ida e volta', () => {
    const functions: Route = { screen: 'settings', part: 'functions' };
    expect(hashFor(functions)).toBe('#ajustes-funcoes');
    expect(parseHash('#ajustes-funcoes')).toEqual(functions);
    expect(isSameTab({ screen: 'settings', part: 'functions' }, { screen: 'settings', part: 'advanced' })).toBe(false);
  });

  it('as abas têm os nomes novos', () => {
    expect(t.nav.learning).toBe('Qualidade');
    expect(t.nav.plan).toBe('Plano da semana');
    expect(t.nav.functions).toBe('O que eu vejo');
  });
});

describe('Funções: esconder o que não usa', () => {
  it('cada função tem nome, explicação e grupo, e os blocos dela existem na Sala', () => {
    for (const fn of APP_FUNCTIONS) {
      expect(t.functions.names[fn.id]).toBeTruthy();
      expect(t.functions.does[fn.id].length).toBeGreaterThan(10);
      for (const block of fn.blocks) expect(ROOM_BLOCKS).toContain(block);
    }
  });

  it('esconder some com a tela e os blocos; ligar de novo devolve', () => {
    const hidden = toggleFunction([], 'costs', false);
    expect(isScreenHidden('costs', hidden)).toBe(true);
    expect(isBlockHidden('awsCost', hidden)).toBe(true);
    expect(isScreenHidden('agents', hidden)).toBe(false);
    expect(shownBlocks(['awsCost', 'tasks'], hidden)).toEqual(['tasks']);
    expect(toggleFunction(hidden, 'costs', true)).toEqual([]);
  });

  it('esconder o Cérebro esconde também o Primeiro dia, que mora nele', () => {
    expect(isScreenHidden('firstDay', ['brain'])).toBe(true);
  });

  it('o que veio guardado de outra versão é limpo', () => {
    expect(normalizeHidden(['costs', 'nao-existe', 'costs', 3])).toEqual(['costs']);
    expect(normalizeHidden('x')).toEqual([]);
  });
});
