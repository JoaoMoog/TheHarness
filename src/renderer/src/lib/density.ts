import { useEffect } from 'react';
import { readRemembered, useRemembered } from '@/lib/remembered';

/**
 * Compacto ou confortável, e o tamanho da letra. O app mede tudo em rem, então
 * a letra muda o tamanho da raiz (e tudo cresce junto, como um zoom que não
 * corta a tela); o compacto aperta os espaços entre as coisas, que vêm da
 * variável --spacing da folha de estilos.
 */

export type Density = 'comfortable' | 'compact';
export type FontSize = 'normal' | 'large' | 'larger';

export const DENSITIES: readonly Density[] = ['comfortable', 'compact'];
export const FONT_SIZES: readonly FontSize[] = ['normal', 'large', 'larger'];

const DENSITY_KEY = 'densidade';
const FONT_KEY = 'tamanho-da-letra';

/** O tamanho da raiz, em px: o normal é o do navegador (16px). */
const ROOT_PX: Readonly<Record<FontSize, number>> = { normal: 16, large: 17.5, larger: 19 };
/** No compacto, a letra também fica um pouco menor, para a Sala caber num notebook de 14". */
const COMPACT_SCALE = 0.9375;

export function rootFontPx(density: Density, font: FontSize): number {
  return ROOT_PX[font] * (density === 'compact' ? COMPACT_SCALE : 1);
}

export function applyDensity(density: Density, font: FontSize): void {
  const root = document.documentElement;
  root.setAttribute('data-density', density);
  if (density === 'comfortable' && font === 'normal') root.style.removeProperty('font-size');
  else root.style.fontSize = `${rootFontPx(density, font)}px`;
}

const pick = <T extends string>(value: string | null, options: readonly T[], fallback: T): T =>
  value !== null && (options as readonly string[]).includes(value) ? (value as T) : fallback;

/** Aplica o que estava guardado antes do primeiro desenho, para a tela não pular. */
export function applyStoredDensity(): void {
  applyDensity(pick(readRemembered(DENSITY_KEY), DENSITIES, 'comfortable'), pick(readRemembered(FONT_KEY), FONT_SIZES, 'normal'));
}

export function useDensity(): { density: Density; font: FontSize; setDensity: (value: Density) => void; setFont: (value: FontSize) => void } {
  const [density, setDensity] = useRemembered(DENSITY_KEY, DENSITIES);
  const [font, setFont] = useRemembered(FONT_KEY, FONT_SIZES);
  useEffect(() => applyDensity(density, font), [density, font]);
  return { density, font, setDensity, setFont };
}
