import { describe, expect, it } from 'vitest';
import { TOUR_ORDER, TOUR_VERSION, missingSetup, shouldStartTour, tourStops } from '../../src/shared/domain/tour/tour';
import { tourTexts } from '../../src/shared/presentation/textos-tour';

describe('o passeio da primeira vez', () => {
  it('abre sozinho só para quem nunca viu esta versão', () => {
    expect(shouldStartTour({ seenVersion: null, automated: false })).toBe(true);
    expect(shouldStartTour({ seenVersion: TOUR_VERSION - 1, automated: false })).toBe(true);
    expect(shouldStartTour({ seenVersion: TOUR_VERSION, automated: false })).toBe(false);
  });

  it('não abre sozinho num navegador de robô (os testes de tela)', () => {
    expect(shouldStartTour({ seenVersion: null, automated: true })).toBe(false);
  });

  it('começa com as boas-vindas e termina no "Pronto", mesmo sem nada na tela', () => {
    expect(tourStops(() => false).map((stop) => stop.id)).toEqual(['welcome', 'done']);
  });

  it('pula a parada cuja parte não está na tela, e mantém a ordem', () => {
    const onScreen = new Set(['actions', 'tasks', 'connections']);
    expect(tourStops((id) => onScreen.has(id)).map((stop) => stop.id)).toEqual(['welcome', 'actions', 'tasks', 'connections', 'done']);
    expect(tourStops(() => true)).toHaveLength(TOUR_ORDER.length);
  });

  it('cada parada tem título e texto', () => {
    for (const id of TOUR_ORDER) {
      expect(tourTexts.stops[id].title.length).toBeGreaterThan(0);
      expect(tourTexts.stops[id].body.length).toBeGreaterThan(0);
    }
  });

  it('no fim sugere conectar o que falta', () => {
    expect(missingSetup({ azure: true, ai: true })).toEqual([]);
    expect(missingSetup({ azure: false, ai: true })).toEqual(['azure']);
    expect(missingSetup({ azure: false, ai: false })).toEqual(['azure', 'ai']);
  });
});
