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

/** How long a screen change waits for the window to be drawn before it happens without the animation. */
const NO_DRAWING_MS = 300;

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

      // Once, whichever comes first: the transition, or the wait for it running out.
      let applied = false;
      const applyOnce = (): void => {
        if (applied) return;
        applied = true;
        apply();
      };

      if (typeof document.startViewTransition !== 'function' || prefersReducedMotion() || document.visibilityState === 'hidden') {
        applyOnce();
        focusScreenTitle();
        return;
      }
      const transition = document.startViewTransition(applyOnce);
      // The transition starts at the window's next drawing. A window the system is not drawing at
      // the moment (covered, minimized, still coming up) would leave the address changed and the
      // screen as it was: past a moment, the screen changes without the animation.
      const late = window.setTimeout(() => {
        if (applied) return;
        transition.skipTransition();
        applyOnce();
        focusScreenTitle();
      }, NO_DRAWING_MS);
      void transition.updateCallbackDone.then(
        () => window.clearTimeout(late),
        () => window.clearTimeout(late),
      );
      void transition.finished.finally(focusScreenTitle);
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return route;
}
