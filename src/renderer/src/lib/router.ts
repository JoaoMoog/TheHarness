import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { hashFor, parseHash } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';

export function navigate(route: Route): void {
  const hash = hashFor(route);
  if (window.location.hash !== hash) window.location.hash = hash;
  // Já está lá: nada vai mudar, então põe o foco agora num lugar que faça sentido.
  else focusScreenTitle();
}

export function hrefFor(route: Route): string {
  return hashFor(route);
}

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Quanto tempo a troca de tela espera a janela ser desenhada antes de acontecer sem a animação. */
const NO_DRAWING_MS = 300;

/**
 * Depois que a tela muda, o foco vai para o título dela. Sem isso, quem usa
 * teclado ou leitor de tela fica num controle que não existe mais.
 */
function focusScreenTitle(): void {
  document.querySelector<HTMLElement>('[data-screen-title]')?.focus({ preventScroll: true });
}

/** Uma tela nova começa do topo, e não onde a anterior estava rolada. */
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

      // Uma vez só, o que vier primeiro: a transição, ou o fim da espera por ela.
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
      // A transição começa no próximo desenho da janela. Uma janela que o sistema não está desenhando
      // no momento (coberta, minimizada, ainda abrindo) deixaria o endereço mudado e a tela como
      // estava: passado um instante, a tela muda sem a animação.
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
      // Uma transição pulada (outra começou por cima) rejeita: não é erro, a tela muda do mesmo jeito.
      transition.ready.catch(() => undefined);
      transition.finished.catch(() => undefined).finally(focusScreenTitle);
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return route;
}
