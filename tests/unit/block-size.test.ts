import { describe, expect, it } from 'vitest';
import { BLOCK_MIN_HEIGHT, BLOCK_MIN_WIDTH, BLOCK_STEP, clampBlockSize, isCustomSize, parseBlockSize, serializeBlockSize, stepBlockSize } from '@shared/domain/control/block-size';

describe('tamanho dos blocos do Dashboard', () => {
  it('lê o guardado e descarta o que não é número', () => {
    expect(parseBlockSize(null)).toEqual({});
    expect(parseBlockSize('isso não é json')).toEqual({});
    expect(parseBlockSize('{"width":400.4,"height":"alto"}')).toEqual({ width: 400 });
    expect(parseBlockSize('{"width":-3,"height":250}')).toEqual({ height: 250 });
  });

  it('volta ao de sempre quando não sobra tamanho', () => {
    expect(serializeBlockSize({})).toBeNull();
    expect(isCustomSize({})).toBe(false);
    expect(parseBlockSize(serializeBlockSize({ width: 500, height: 300 }))).toEqual({ width: 500, height: 300 });
  });

  it('não deixa o bloco sumir de tão pequeno', () => {
    expect(clampBlockSize({ width: 10, height: 5 }, 1000)).toEqual({ width: BLOCK_MIN_WIDTH, height: BLOCK_MIN_HEIGHT });
  });

  it('largura que chega na coluna toda volta a acompanhar a janela', () => {
    expect(clampBlockSize({ width: 2000, height: 300 }, 900)).toEqual({ height: 300 });
    expect(clampBlockSize({ width: 700 }, 900)).toEqual({ width: 700 });
    // A coluna da esquerda não tem "coluna toda": para no máximo.
    expect(clampBlockSize({ width: 2000 }, 900, false)).toEqual({ width: 900 });
  });

  it('as setas mudam um lado e guardam o outro', () => {
    const current = { width: 600, height: 400 };
    expect(stepBlockSize(current, 'ArrowUp', {}, 1000)).toEqual({ height: 400 - BLOCK_STEP });
    expect(stepBlockSize(current, 'ArrowLeft', { height: 380 }, 1000)).toEqual({ width: 600 - BLOCK_STEP, height: 380 });
    expect(stepBlockSize({ width: 990, height: 400 }, 'ArrowRight', {}, 1000)).toEqual({});
  });
});
