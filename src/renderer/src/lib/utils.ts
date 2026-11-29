import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Junta nomes de classes e deixa uma classe posterior vencer uma anterior do
 * mesmo tipo (`cn('px-3', 'px-4')` dá `px-4`). Os tamanhos, as sombras e as
 * fontes do próprio app têm nome aqui, para não serem confundidos com cores e
 * descartados.
 */
const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['caption', 'title'],
      shadow: ['overlay'],
      font: ['heading'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
