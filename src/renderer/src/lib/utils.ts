import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Joins class names, and lets a later class win over an earlier one of the
 * same kind (`cn('px-3', 'px-4')` is `px-4`). The app's own sizes, shadows
 * and fonts are named here, so they are not mistaken for colours and dropped.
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
