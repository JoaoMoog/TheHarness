import { RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { clampBlockSize, isCustomSize, parseBlockSize, serializeBlockSize, stepBlockSize } from '@shared/domain/control/block-size';
import type { BlockSize, SizeKey } from '@shared/domain/control/block-size';
import { cx } from '@/components/kit';
import { forgetRemembered, useRememberedText } from '@/lib/remembered';
import { t } from '@/textos';

/**
 * Blocos da Sala com o tamanho que a pessoa escolhe (0.103.0, pedido do João:
 * "eu mesmo manualmente reduzir o tamanho dos cards... aumentar, diminuir").
 * O canto de baixo, à direita, arrasta largura e altura juntas; a borda de
 * baixo só a altura e a da direita só a largura. Dois cliques no canto (ou
 * Home, com ele focado) voltam ao tamanho de sempre; as setas mudam de 32 em
 * 32 pixels. O tamanho fica lembrado por bloco; o que não cabe rola dentro.
 */

const SIZE_PREFIX = 'sala-tamanho:';
/** Na tela larga, a coluna da esquerda tem a largura que a grade da Sala dá (veja `--sala-esquerda`). */
const WIDE = '(min-width: 80rem)';

export function useBlockSize(id: string): [BlockSize, (size: BlockSize) => void] {
  const [text, setText] = useRememberedText(`${SIZE_PREFIX}${id}`);
  const size = useMemo(() => parseBlockSize(text || null), [text]);
  const change = useCallback((next: BlockSize) => setText(serializeBlockSize(next) ?? ''), [setText]);
  return [size, change];
}

/** Todos os blocos voltam ao tamanho de sempre ("Voltar ao de sempre" em "O que eu vejo"). */
export function resetBlockSizes(): void {
  forgetRemembered(SIZE_PREFIX);
}

type Axis = 'both' | 'x' | 'y';

interface SizedBlockProps {
  /** Nome para guardar o tamanho (o id do bloco). */
  id: string;
  /** Como o bloco se chama na voz do leitor de tela e na dica: "Agora", "Minhas tarefas". */
  name: string;
  children: ReactNode;
  className?: string;
  /** A coluna da esquerda: a largura vai para a grade da Sala (`[data-room-grid]`), não para o bloco. */
  column?: boolean;
  /** O que fica por cima e não rola com o conteúdo, como o botão de recolher. */
  overlay?: ReactNode;
}

export function SizedBlock({ id, name, children, className, column = false, overlay }: SizedBlockProps): ReactNode {
  const [kept, keep] = useBlockSize(id);
  // Enquanto arrasta, o tamanho muda só na tela; guarda ao soltar.
  const [live, setLive] = useState<BlockSize | null>(null);
  const size = live ?? kept;
  const box = useRef<HTMLDivElement>(null);
  const r = t.organize.room.resize;
  const custom = isCustomSize(kept);
  const keysId = useId();
  const fill = !column;

  const grid = (): HTMLElement | null => box.current?.closest<HTMLElement>('[data-room-grid]') ?? null;
  // A largura da coluna da esquerda só vale quando a grade tem mais de uma coluna (depende da largura da Sala, não da janela).
  const widthApplies = (): boolean => {
    if (!column) return true;
    const target = grid();
    return target ? getComputedStyle(target).gridTemplateColumns.trim().split(/\s+/).length > 1 : (window.matchMedia?.(WIDE).matches ?? true);
  };
  const maxWidth = (): number | undefined => {
    const el = box.current;
    if (!el) return undefined;
    if (column) return Math.max(320, (grid()?.clientWidth ?? 1280) - 352);
    return el.parentElement?.clientWidth;
  };

  // A coluna da esquerda: a largura vira a da primeira coluna da grade.
  useEffect(() => {
    if (!column) return;
    const target = grid();
    if (!target) return;
    if (size.width !== undefined) target.style.setProperty('--sala-esquerda', `${size.width}px`);
    else target.style.removeProperty('--sala-esquerda');
  }, [column, size.width]);
  useEffect(() => {
    if (!column) return;
    const target = grid();
    return () => {
      target?.style.removeProperty('--sala-esquerda');
    };
  }, [column]);

  const start = (axis: Axis) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const el = box.current;
    if (!el) return;
    event.preventDefault();
    if (!widthApplies() && axis === 'x') return;
    const along: Axis = widthApplies() ? axis : 'y';
    const rect = el.getBoundingClientRect();
    const from = {
      x: event.clientX,
      y: event.clientY,
      width: rect.width,
      height: rect.height,
    };
    const max = maxWidth();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    let last = kept;
    const move = (moved: PointerEvent): void => {
      last = clampBlockSize(
        {
          ...(along !== 'y' ? { width: from.width + moved.clientX - from.x } : kept.width !== undefined ? { width: kept.width } : {}),
          ...(along !== 'x' ? { height: from.height + moved.clientY - from.y } : kept.height !== undefined ? { height: kept.height } : {}),
        },
        max,
        fill,
      );
      setLive(last);
    };
    const end = (): void => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.documentElement.removeAttribute('data-resizing');
      keep(last);
      setLive(null);
    };
    document.documentElement.setAttribute('data-resizing', along);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const reset = (): void => {
    setLive(null);
    keep({});
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'Home') {
      event.preventDefault();
      reset();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const el = box.current;
    if (!el) return;
    event.preventDefault();
    if (!widthApplies() && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
    const rect = el.getBoundingClientRect();
    keep(stepBlockSize({ width: rect.width, height: rect.height }, event.key as SizeKey, kept, maxWidth(), fill));
  };

  const height = size.height;
  return (
    <div
      ref={box}
      data-sized-block={id}
      data-sized={custom || undefined}
      style={{
        ...(!column && size.width !== undefined ? { width: `min(${size.width}px, 100%)` } : {}),
        ...(height !== undefined ? { height } : {}),
      }}
      // Um bloco que não mostra nada (a esteira vazia) some, sem deixar o canto sozinho.
      className={cx('group/size relative min-w-0 max-w-full [&:not(:has(>[data-sized-inner]>*))]:hidden', height !== undefined && 'rounded-xl ring-1 ring-border', live && 'select-none', className)}
    >
      <div data-sized-inner className={cx('min-w-0', height !== undefined && 'h-full overflow-y-auto overscroll-contain rounded-xl [scrollbar-width:thin]')}>
        {children}
      </div>
      {overlay}
      {/* As bordas: só para o mouse e o dedo; o teclado usa o canto. */}
      <span aria-hidden data-resize-edge="y" onPointerDown={start('y')} onDoubleClick={reset} className="absolute inset-x-6 -bottom-1.5 z-10 h-3 cursor-ns-resize touch-none" />
      {column ? null : <span aria-hidden data-resize-edge="x" onPointerDown={start('x')} onDoubleClick={reset} className="absolute inset-y-6 -right-1.5 z-10 w-3 cursor-ew-resize touch-none" />}
      {custom ? (
        <button
          type="button"
          data-resize-reset
          aria-label={r.reset(name)}
          title={r.reset(name)}
          onClick={reset}
          className="absolute right-5 -bottom-2.5 z-20 grid size-6 cursor-pointer place-items-center rounded-md bg-card/80 text-muted-foreground opacity-0 transition-opacity group-hover/size:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:opacity-100"
        >
          <RotateCcw aria-hidden className="size-3.5" />
        </button>
      ) : null}
      <button
        type="button"
        data-resize-grip
        aria-label={r.handle(name)}
        aria-describedby={keysId}
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home"
        title={r.hint}
        onPointerDown={start('both')}
        onDoubleClick={reset}
        onKeyDown={onKey}
        className={cx(
          'absolute -right-2.5 -bottom-2.5 z-20 grid size-6 touch-none place-items-center rounded-md bg-card/80 text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring',
          column ? 'cursor-ns-resize xl:cursor-nwse-resize' : 'cursor-nwse-resize',
          custom || live ? 'opacity-100' : 'opacity-30 group-hover/size:opacity-100 pointer-coarse:opacity-70',
        )}
      >
        <svg aria-hidden viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M11 3 3 11M11 7l-4 4" />
        </svg>
      </button>
      <span id={keysId} hidden>
        {r.keys}
      </span>
    </div>
  );
}
