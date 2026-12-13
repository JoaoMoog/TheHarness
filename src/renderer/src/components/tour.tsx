import { ArrowLeft, ArrowRight, Plug } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { missingSetup, tourStops } from '@shared/domain/tour/tour';
import type { TourStop, TourStopId } from '@shared/domain/tour/tour';
import { Button, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { endTour, useTourOpen } from '@/lib/tour';
import { t } from '@/textos';

/**
 * O passeio da primeira vez: escurece a tela, deixa acesa só a parte de que se
 * está falando e põe ao lado um cartão com o que ela faz. Anda com Próximo e
 * Voltar (ou as setas do teclado) e fecha com Pular ou Esc.
 */

const GAP = 12;
const PAD = 6;
const EDGE = 12;

/** A parte da tela de uma parada, se ela está visível agora. */
function partOf(id: TourStopId): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`)) {
    if (element.getClientRects().length > 0) return element;
  }
  return null;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Onde está a parte da parada, acompanhando a rolagem e o tamanho da janela. */
function usePartBox(stop: TourStop): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    if (stop.centered) {
      setBox(null);
      return;
    }
    const element = partOf(stop.id);
    if (!element) {
      setBox(null);
      return;
    }
    const tall = element.getBoundingClientRect().height > window.innerHeight * 0.6;
    element.scrollIntoView({ block: tall ? 'start' : 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    let frame = 0;
    const measure = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        // Uma parte maior que a janela fica acesa só no pedaço que aparece.
        const top = Math.max(rect.top - PAD, EDGE / 2);
        const bottom = Math.min(rect.bottom + PAD, window.innerHeight - EDGE / 2);
        setBox({ top, left: rect.left - PAD, width: rect.width + PAD * 2, height: Math.max(bottom - top, 0) });
      });
    };
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [stop]);
  return box;
}

/** O cartão vai embaixo da parte; se não cabe, em cima; depois ao lado; por fim, no canto. */
function placeCard(box: Box | null, card: { width: number; height: number }): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!box) return { top: Math.max((vh - card.height) / 2, EDGE), left: Math.max((vw - card.width) / 2, EDGE) };
  const clampLeft = (left: number): number => Math.min(Math.max(left, EDGE), vw - card.width - EDGE);
  const clampTop = (top: number): number => Math.min(Math.max(top, EDGE), vh - card.height - EDGE);
  if (box.top + box.height + GAP + card.height <= vh - EDGE) return { top: box.top + box.height + GAP, left: clampLeft(box.left) };
  if (box.top - GAP - card.height >= EDGE) return { top: box.top - GAP - card.height, left: clampLeft(box.left) };
  if (box.left + box.width + GAP + card.width <= vw - EDGE) return { top: clampTop(box.top), left: box.left + box.width + GAP };
  if (box.left - GAP - card.width >= EDGE) return { top: clampTop(box.top), left: box.left - GAP - card.width };
  return { top: vh - card.height - EDGE, left: vw - card.width - EDGE };
}

/** A sombra da tela inteira, com um buraco de cantos redondos onde está a parte. */
function shade(box: Box | null): string {
  const screen = `M0 0H${window.innerWidth}V${window.innerHeight}H0Z`;
  if (!box) return screen;
  const r = Math.min(8, box.width / 2, box.height / 2);
  const { top: y, left: x, width: w, height: h } = box;
  return `${screen}M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

export function Tour(): ReactNode {
  const open = useTourOpen();
  return open ? <TourRun /> : null;
}

function TourRun(): ReactNode {
  const { features } = useApp();
  // As paradas são escolhidas ao abrir, pelo que está na tela agora.
  const stops = useMemo(() => tourStops((id) => partOf(id) !== null), []);
  const [index, setIndex] = useState(0);
  const stop = stops[Math.min(index, stops.length - 1)]!;
  const box = usePartBox(stop);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ width: 352, height: 220 });
  const titleId = useId();
  const bodyId = useId();
  const last = index === stops.length - 1;
  // A sombra e o cartão acompanham a janela quando ela muda de tamanho.
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  }, []);
  // Na última parada, o que falta conectar para o app trabalhar de verdade.
  const missing = last ? missingSetup(features) : [];

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const { width, height } = card.getBoundingClientRect();
    if (Math.abs(width - cardSize.width) > 1 || Math.abs(height - cardSize.height) > 1) setCardSize({ width, height });
  });

  // A cada parada o foco vai para o cartão novo, e o leitor de tela lê o título e o texto dele.
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [index]);

  const next = useCallback(() => (last ? endTour() : setIndex((value) => value + 1)), [last]);
  const back = useCallback(() => setIndex((value) => Math.max(value - 1, 0)), []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      endTour();
    } else if (event.key === 'ArrowRight' && !(event.target instanceof HTMLButtonElement && event.target.dataset['tourBack'])) {
      event.preventDefault();
      next();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      back();
    } else if (event.key === 'Tab') {
      // O foco fica dentro do cartão enquanto o passeio está aberto.
      const focusable = [...(cardRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])];
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const end = focusable[focusable.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const texts = t.tour.stops[stop.id];

  return (
    <div className="fixed inset-0 z-[60]" data-tour-overlay>
      {/* A tela escurece, menos a parte de que se está falando; nada por trás recebe cliques enquanto o passeio está aberto. */}
      <svg aria-hidden className="fixed inset-0 size-full">
        <path d={shade(box)} fillRule="evenodd" fill="rgb(3 6 12 / 0.66)" />
      </svg>
      {box ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-lg outline-2 outline-kind-release motion-safe:transition-[top,left,width,height] motion-safe:duration-200"
          style={box}
        />
      ) : null}
      <div
        key={stop.id}
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={cx(
          'fixed flex w-[22rem] max-w-[calc(100vw-1.5rem)] flex-col gap-3 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-overlay outline-none',
          stop.centered && 'w-[26rem]',
          'motion-safe:animate-in motion-safe:fade-in-0',
        )}
        style={placeCard(box, cardSize)}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold tracking-[0.08em] text-kind-release uppercase">{t.tour.label}</span>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">{t.tour.step(index + 1, stops.length)}</span>
        </div>
        <h2 id={titleId} className="font-heading text-lg leading-tight font-semibold">
          {texts.title}
        </h2>
        <div id={bodyId} className="flex flex-col gap-2 text-sm leading-relaxed text-muted-foreground">
          {texts.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {missing.length > 0 ? (
            <ul className="flex flex-col gap-1.5 rounded-md border border-border bg-background/60 p-2.5 text-foreground">
              {missing.map((need) => (
                <li key={need} className="flex items-start gap-2">
                  <Plug aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span>{t.tour.missing[need]}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div aria-hidden className="flex gap-1">
          {stops.map((each, position) => (
            <span key={each.id} className={cx('h-1 flex-1 rounded-full', position <= index ? 'bg-kind-release' : 'bg-border')} />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {last ? (
            <span />
          ) : (
            <Button variant="ghost" size="sm" onClick={endTour}>
              {t.tour.skip}
            </Button>
          )}
          <span className="ml-auto flex items-center gap-2">
            {index > 0 ? (
              <Button size="sm" data-tour-back="1" icon={<ArrowLeft aria-hidden className="size-4" />} onClick={back}>
                {t.tour.back}
              </Button>
            ) : null}
            {missing.length > 0 ? (
              <Button
                size="sm"
                icon={<Plug aria-hidden className="size-4" />}
                onClick={() => {
                  endTour();
                  navigate({ screen: 'connections' });
                }}
              >
                {t.tour.goConnect}
              </Button>
            ) : null}
            <Button variant="primary" size="sm" onClick={next}>
              {last ? t.tour.finish : index === 0 ? t.tour.start : t.tour.next}
              {last ? null : <ArrowRight aria-hidden className="size-4" />}
            </Button>
          </span>
        </div>
      </div>
    </div>
  );
}
