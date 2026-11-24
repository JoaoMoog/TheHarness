import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { hashFor, parseHash } from '@shared/routes';
import type { Route } from '@shared/routes';

export function navigate(route: Route): void {
  const hash = hashFor(route);
  if (window.location.hash !== hash) window.location.hash = hash;
  // Already there: nothing will change, so put focus somewhere sensible now.
  else focusScreenTitle();
}

export function hrefFor(route: Route): string {
  return hashFor(route);
}

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * After the screen changes, focus moves to its title. Without this, keyboard
 * and screen-reader users are left on a control that no longer exists.
 */
function focusScreenTitle(): void {
  document.querySelector<HTMLElement>('[data-screen-title]')?.focus({ preventScroll: true });
}

/** A new screen starts at its top, not where the last one was scrolled to. */
function scrollScreenToTop(): void {
  document.querySelector<HTMLElement>('[data-screen-scroller]')?.scrollTo({ top: 0 });
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHashChange = (): void => {
      const next = parseHash(window.location.hash);
      const apply = (): void => {
        flushSync(() => setRoute(next));
        scrollScreenToTop();
      };

      if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
        apply();
        focusScreenTitle();
        return;
      }
      const transition = document.startViewTransition(apply);
      void transition.finished.finally(focusScreenTitle);
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return route;
}
