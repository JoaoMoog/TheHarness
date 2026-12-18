import { describe, expect, it } from 'vitest';
import { PARADE_CAST, defaultFestive, isChristmasSeason, nextSceneDelay, pickScene, resolveFestive } from '@shared/domain/settings/festive';
import { t } from '@shared/presentation/textos';

/** Os enfeites (18/12): o Natal na época certa, a escolha guardada e as cenas dos agentes. */

const seq = (...values: number[]) => {
  let index = 0;
  return () => values[index++ % values.length]!;
};

describe('enfeites', () => {
  it('o Natal vale de 1º de dezembro a 6 de janeiro', () => {
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 31))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 6))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 7))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 10, 30))).toBe(false);
    expect(defaultFestive(new Date(2026, 11, 18))).toBe('natal');
    expect(defaultFestive(new Date(2026, 6, 18))).toBe('none');
  });

  it('a escolha guardada vence a data; o que não se entende volta ao padrão', () => {
    expect(resolveFestive('agents', new Date(2026, 11, 18))).toBe('agents');
    expect(resolveFestive('none', new Date(2026, 11, 18))).toBe('none');
    expect(resolveFestive('natal', new Date(2026, 6, 18))).toBe('natal');
    expect(resolveFestive('carnaval', new Date(2026, 11, 18))).toBe('natal');
    expect(resolveFestive(null, new Date(2026, 6, 18))).toBe('none');
  });

  it('a briga junta dois agentes diferentes, bravos', () => {
    const scene = pickScene(seq(0.1, 0, 0));
    expect(scene.kind).toBe('fight');
    expect(scene.cast).toHaveLength(2);
    expect(scene.cast[0]!.id).not.toBe(scene.cast[1]!.id);
    expect(scene.cast.every((actor) => actor.mood === 'failed')).toBe(true);
  });

  it('cada cena tem o seu elenco, e o Maestro só dá "oi" no canto', () => {
    expect(pickScene(seq(0.5, 0.3)).kind).toBe('walk');
    expect(pickScene(seq(0.7, 0.3, 0.6)).cast).toHaveLength(2);
    const peek = pickScene(seq(0.9, 0.99, 0.99));
    expect(peek.kind).toBe('peek');
    expect(peek.cast[0]!.id).toBe('maestro');
    expect(PARADE_CAST).not.toContain('maestro');
    // Mesmo com o número mais alto, ninguém fica de fora da lista.
    for (const roll of [0, 0.5, 0.999]) for (const actor of pickScene(seq(0.1, roll, roll)).cast) expect(PARADE_CAST).toContain(actor.id);
  });

  it('entre uma cena e outra, de 35 a 80 segundos', () => {
    expect(nextSceneDelay(() => 0)).toBe(35_000);
    expect(nextSceneDelay(() => 1)).toBe(80_000);
  });

  it('cada enfeite tem nome e explicação', () => {
    for (const theme of ['none', 'natal', 'agents'] as const) {
      expect(t.festive.themes[theme]).toBeTruthy();
      expect(t.festive.about[theme]).toBeTruthy();
    }
  });
});
