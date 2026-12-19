import { describe, expect, it } from 'vitest';
import { PLACES, hashFor, isSameTab, modalLinkOf, parseHash, placeOf } from '../../src/shared/contracts/routes';
import type { Route } from '../../src/shared/contracts/routes';
import { APP_FUNCTIONS, isBlockHidden, isScreenHidden, normalizeHidden, shownBlocks, toggleFunction } from '../../src/shared/domain/settings/functions';
import { ROOM_BLOCKS } from '../../src/shared/domain/control/layout';
import { t } from '../../src/shared/presentation/textos';

const tabsOf = (id: string): string[] =>
  (PLACES.find((place) => place.id === id)?.tabs ?? []).map((tab) => (tab.screen === 'settings' && tab.part ? `settings:${tab.part}` : tab.screen));

describe('o menu revisto (0.29.0)', () => {
  it('Dashboard é uma tela só (o Plano da semana virou modal, 0.43.0); Entregas só o que sobe; Inteligência com 4 abas; Ajustes com Funções', () => {
    expect(tabsOf('room')).toEqual(['control']);
    expect(tabsOf('delivery')).toEqual(['pipelines']);
    expect(tabsOf('schedule')).toEqual(['schedule']);
    expect(tabsOf('intelligence')).toEqual(['agents', 'brain', 'costs', 'learning']);
    expect(tabsOf('settings')).toEqual(['settings', 'connections', 'settings:functions', 'settings:advanced']);
  });

  it('o Plano da semana, o Primeiro dia e a sala de guerra viraram modais: o endereço antigo abre a tela de baixo com o modal', () => {
    expect(modalLinkOf('#planejar')).toEqual({ under: { screen: 'control' }, modal: { kind: 'week-plan' } });
    expect(modalLinkOf('#primeiro-dia')).toEqual({ under: { screen: 'brain' }, modal: { kind: 'first-day' } });
    expect(modalLinkOf('#incidente-inc-1')).toEqual({ under: { screen: 'control' }, modal: { kind: 'incident', incidentId: 'inc-1' } });
    expect(modalLinkOf('#incidente-')).toBeNull();
    expect(modalLinkOf('#sala')).toBeNull();
    expect(placeOf({ screen: 'brain' })).toBe('intelligence');
  });

  it('os links antigos continuam abrindo o lugar certo', () => {
    expect(parseHash('#aprender')).toEqual({ screen: 'learning' });
    expect(parseHash('#qualidade')).toEqual({ screen: 'learning' });
    expect(hashFor({ screen: 'learning' })).toBe('#qualidade');
    expect(parseHash('#planejar')).toEqual({ screen: 'control' });
    expect(parseHash('#primeiro-dia')).toEqual({ screen: 'brain' });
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
  it('cada função tem nome, explicação e grupo, e os blocos dela existem no Dashboard', () => {
    for (const fn of APP_FUNCTIONS) {
      expect(t.functions.names[fn.id]).toBeTruthy();
      expect(t.functions.does[fn.id].length).toBeGreaterThan(10);
      for (const block of fn.blocks) expect(ROOM_BLOCKS).toContain(block);
    }
  });

  it('esconder some com a tela e os blocos; ligar de novo devolve', () => {
    const hidden = toggleFunction([], 'costs', false);
    expect(isScreenHidden('costs', hidden)).toBe(true);
    expect(isScreenHidden('agents', hidden)).toBe(false);
    // O Custo da AWS saiu do Dashboard na 0.124.0: esconder Custos não mexe nos blocos; o time leva o bloco dele.
    expect(shownBlocks(['team', 'needsMe'], hidden)).toEqual(['team', 'needsMe']);
    expect(isBlockHidden('team', toggleFunction([], 'team', false))).toBe(true);
    expect(shownBlocks(['team', 'needsMe'], toggleFunction([], 'team', false))).toEqual(['needsMe']);
    expect(toggleFunction(hidden, 'costs', true)).toEqual([]);
  });

  it('o Plano da semana e o Primeiro dia são funções com modal próprio: aparecem na lista de "O que eu vejo"', () => {
    expect(APP_FUNCTIONS.find((fn) => fn.id === 'plan')?.window).toBe(true);
    expect(APP_FUNCTIONS.find((fn) => fn.id === 'firstDay')?.window).toBe(true);
  });

  it('o que veio guardado de outra versão é limpo', () => {
    expect(normalizeHidden(['costs', 'nao-existe', 'costs', 3])).toEqual(['costs']);
    expect(normalizeHidden('x')).toEqual([]);
  });
});
