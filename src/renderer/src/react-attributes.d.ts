import 'react';

/**
 * The Popover attributes, which this version of React's types does not know.
 * They are written in lower case because React passes unknown lower-case
 * attributes straight to the page, which is exactly what is wanted here.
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
