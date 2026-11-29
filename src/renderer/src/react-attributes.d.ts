import 'react';

/**
 * Os atributos do Popover, que esta versão dos tipos do React não conhece.
 * Estão em minúsculas porque o React passa atributos desconhecidos em
 * minúsculas direto para a página, que é exatamente o que se quer aqui.
 */
declare module 'react' {
  interface HTMLAttributes<T> {
    popover?: 'auto' | 'manual';
  }
  interface ButtonHTMLAttributes<T> {
    popovertarget?: string;
    popovertargetaction?: 'hide' | 'show' | 'toggle';
  }
}
