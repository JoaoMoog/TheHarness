import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { parseHash } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import type { GuidePlaceId } from '@shared/domain/chat/model';
import { Button } from '@/components/kit';
import { nextGuideStep, stopGuide, useChat } from '@/lib/chat';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Me mostra onde" (ideia 5): em vez de explicar o caminho, o Maestro acende a
 * parte da tela e põe um balão ao lado. O próximo passo só vem quando a pessoa
 * clica no que está aceso (ou em "Pular"). Nada escurece a tela: a pessoa usa o
 * app de verdade enquanto aprende.
 */

const g = t.chat.guide;

interface GuideStep {
  /** Onde está a parte, em ordem de preferência: vale a primeira que estiver visível. */
  targets: readonly string[];
  /** A tela em que a parte está, se ela não está em todas. */
  route?: Route;
}

const ROOM: Route = { screen: 'control' };
const place = (id: string): string => `[data-guide-place="${id}"]`;
const tab = (id: string): string => `[data-guide-tab="${id}"]`;

/** Os passos de cada lugar: um para cada texto em t.chat.guide.places. */
export const GUIDE_STEPS: Readonly<Record<GuidePlaceId, readonly GuideStep[]>> = {
  'schedule-release': [{ targets: ['[data-guide="more-actions"]'], route: ROOM }, { targets: ['[data-guide="schedule-release"]'] }],
  capture: [{ targets: ['[data-guide="capture"]'] }],
  alerts: [{ targets: ['[data-alerts-button]'] }],
  approve: [{ targets: ['[data-alerts-button]'] }],
  connections: [{ targets: ['[data-tour="connections"]'] }],
  settings: [{ targets: [place('settings'), '[data-guide="menu"]'] }],
  functions: [{ targets: [place('settings'), '[data-guide="menu"]'] }, { targets: [tab('settings:functions')] }],
  costs: [{ targets: [place('intelligence'), '[data-guide="menu"]'] }, { targets: [tab('costs')] }],
  hotfix: [{ targets: ['[data-tour="incidents"]'], route: ROOM }],
  'week-plan': [{ targets: ['[data-guide="more-actions"]'], route: ROOM }],
  glossary: [{ targets: ['[data-help]'] }],
  // Minhas tarefas saiu da Sala na 0.115.0: as tarefas moram na tela Tarefas, pelo menu.
  'my-tasks': [{ targets: [place('tasks'), '[data-guide="menu"]'] }],
  search: [{ targets: ['[data-guide="search"]'] }],
  tour: [{ targets: ['[data-tour="help"]'] }],
  releases: [{ targets: [place('delivery'), '[data-guide="menu"]'] }],
  pipelines: [{ targets: [place('delivery'), '[data-guide="menu"]'] }, { targets: [tab('pipelines')] }],
  brain: [{ targets: [place('intelligence'), '[data-guide="menu"]'] }, { targets: [tab('brain')] }],
};

/** A primeira parte do passo que está visível agora (fora da conversa). */
export function guideTargetOf(step: GuideStep): HTMLElement | null {
  for (const selector of step.targets) {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (element.closest('[data-chat-panel]')) continue;
      if (element.getClientRects().length > 0) return element;
    }
  }
  return null;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 4;
const GAP = 10;
const EDGE = 12;

function bubblePlace(box: Box | null, bubble: { width: number; height: number }): CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!box) return { top: EDGE * 5, left: Math.max((vw - bubble.width) / 2, EDGE) };
  const clampLeft = (left: number): number => Math.min(Math.max(left, EDGE), vw - bubble.width - EDGE);
  const clampTop = (top: number): number => Math.min(Math.max(top, EDGE), vh - bubble.height - EDGE);
  if (box.left + box.width + GAP + bubble.width <= vw - EDGE && box.left < vw / 3) return { top: clampTop(box.top), left: box.left + box.width + GAP };
  if (box.top + box.height + GAP + bubble.height <= vh - EDGE) return { top: box.top + box.height + GAP, left: clampLeft(box.left) };
  if (box.top - GAP - bubble.height >= EDGE) return { top: box.top - GAP - bubble.height, left: clampLeft(box.left) };
  return { top: clampTop(box.top), left: clampLeft(box.left - bubble.width - GAP) };
}

export function GuideOverlay(): ReactNode {
  const { guide } = useChat();
  if (!guide) return null;
  return <GuideRun key={`${guide.placeId}-${guide.step}`} placeId={guide.placeId} index={guide.step} />;
}

function GuideRun({ placeId, index }: { placeId: GuidePlaceId; index: number }): ReactNode {
  const steps = GUIDE_STEPS[placeId];
  const texts = g.places[placeId].steps;
  const step = steps[index];
  const [box, setBox] = useState<Box | null>(null);
  const [missing, setMissing] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 320, height: 140 });
  const last = index >= steps.length - 1;

  // Acabaram os passos: o "Me mostra onde" fecha.
  useEffect(() => {
    if (!step) stopGuide();
  }, [step]);

  // A parte pode estar em outra tela: vai para ela antes de acender.
  useEffect(() => {
    if (!step?.route) return;
    if (parseHash(window.location.hash).screen !== step.route.screen) navigate(step.route);
  }, [step]);

  // Acha a parte (ela pode aparecer depois, num balão que abre) e acompanha onde ela está.
  useEffect(() => {
    if (!step) return;
    let target: HTMLElement | null = null;
    let scrolled = false;
    const started = Date.now();
    const measure = (): void => {
      target = guideTargetOf(step);
      if (!target) {
        setBox(null);
        setMissing(Date.now() - started > 1200);
        return;
      }
      if (!scrolled) {
        scrolled = true;
        target.scrollIntoView({ block: 'nearest' });
      }
      setMissing(false);
      const rect = target.getBoundingClientRect();
      setBox((before) => {
        const next = { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 };
        return before && Math.abs(before.top - next.top) < 1 && Math.abs(before.left - next.left) < 1 && Math.abs(before.width - next.width) < 1 && Math.abs(before.height - next.height) < 1 ? before : next;
      });
    };
    measure();
    const timer = window.setInterval(measure, 200);
    // Clicou no que está aceso: vem o próximo passo (ou acaba).
    const onClick = (event: MouseEvent): void => {
      const element = event.target instanceof Element ? event.target : null;
      if (!element || !target || !target.contains(element)) return;
      window.setTimeout(() => (last ? stopGuide() : nextGuideStep()), 60);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('click', onClick, true);
    };
  }, [step, last]);

  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble) return;
    const { width, height } = bubble.getBoundingClientRect();
    if (Math.abs(width - size.width) > 1 || Math.abs(height - size.height) > 1) setSize({ width, height });
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') stopGuide();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!step) return null;

  return (
    <>
      {box ? (
        <div
          aria-hidden
          data-guide-ring
          className="pointer-events-none fixed z-[70] rounded-lg outline-[3px] outline-offset-2 outline-kind-release motion-safe:animate-pulse motion-safe:transition-[top,left,width,height] motion-safe:duration-200"
          style={box}
        />
      ) : null}
      <div
        ref={bubbleRef}
        role="status"
        aria-live="polite"
        data-guide-bubble={placeId}
        className="fixed z-[70] flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-xl border border-kind-release/60 bg-popover p-3.5 text-popover-foreground shadow-overlay motion-safe:animate-in motion-safe:fade-in-0"
        style={bubblePlace(box, size)}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption font-semibold text-kind-release">{g.places[placeId].title}</span>
          <span className="flex items-center gap-1">
            {steps.length > 1 ? <span className="text-caption text-muted-foreground tabular-nums">{g.step(index + 1, steps.length)}</span> : null}
            <button type="button" onClick={stopGuide} aria-label={g.stop} title={g.stop} className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
              <X aria-hidden className="size-3.5" />
            </button>
          </span>
        </div>
        <p className="text-sm leading-relaxed">{missing ? g.notHere : texts[index]}</p>
        <div className="flex items-center justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={stopGuide}>
            {g.stop}
          </Button>
          <Button size="sm" onClick={() => (last ? stopGuide() : nextGuideStep())}>
            {g.skip}
          </Button>
        </div>
      </div>
    </>
  );
}
