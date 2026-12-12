import { useEffect } from 'react';
import { readRemembered, useRemembered, writeRemembered } from '@/lib/remembered';

/**
 * "Voltar onde você estava": o app guarda a tela aberta e a rolagem dela; ao
 * abrir de novo (sem endereço), volta para lá. As abas de dentro das telas e
 * os filtros se lembram sozinhos (`lib/remembered`). Quem preferir pode
 * escolher começar sempre pela Sala, nos Ajustes.
 */

export type OpenAt = 'last' | 'room';
export const OPEN_AT: readonly OpenAt[] = ['last', 'room'];

const OPEN_AT_KEY = 'ao-abrir';
const LAST_KEY = 'ultima-tela';
const SCROLL_KEY = 'ultima-rolagem';

/** Quanto tempo esperar a tela ficar alta o bastante para voltar à rolagem guardada. */
const SCROLL_WAIT_MS = 1500;

let restoredScroll: { hash: string; top: number } | null = null;

/**
 * Chamada antes do primeiro desenho: sem endereço (o app acabou de abrir),
 * põe no endereço a última tela, para o roteador já começar nela.
 */
export function restoreLastPlace(): void {
  if (readRemembered(OPEN_AT_KEY) === 'room') return;
  const current = window.location.hash.replace(/^#/, '');
  if (current !== '') return;
  const last = readRemembered(LAST_KEY);
  if (!last || !/^#[a-z0-9-]+$/.test(last)) return;
  window.history.replaceState(null, '', last);
  const top = Number(readRemembered(SCROLL_KEY) ?? '0');
  if (Number.isFinite(top) && top > 0) restoredScroll = { hash: last, top };
}

export function useOpenAt(): [OpenAt, (value: OpenAt) => void] {
  return useRemembered(OPEN_AT_KEY, OPEN_AT);
}

/** Guarda a tela aberta e a rolagem dela; e, na abertura, volta à rolagem de antes. */
export function useRememberPlace(hash: string): void {
  useEffect(() => {
    writeRemembered(LAST_KEY, hash);
    const scroller = document.querySelector<HTMLElement>('[data-screen-scroller]');
    if (!scroller) return;

    let cancelled = false;
    const wanted = restoredScroll;
    restoredScroll = null;
    if (wanted && wanted.hash === hash) {
      const until = performance.now() + SCROLL_WAIT_MS;
      const step = (): void => {
        if (cancelled) return;
        if (scroller.scrollHeight - scroller.clientHeight >= wanted.top || performance.now() > until) {
          scroller.scrollTo({ top: wanted.top });
          return;
        }
        window.requestAnimationFrame(step);
      };
      window.requestAnimationFrame(step);
    } else {
      writeRemembered(SCROLL_KEY, null);
    }

    let timer = 0;
    const onScroll = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => writeRemembered(SCROLL_KEY, String(Math.round(scroller.scrollTop))), 250);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [hash]);
}
