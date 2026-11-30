import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { cx } from '@/components/kit';
import { t } from '@/textos';

/**
 * Minimizar, maximizar e fechar, desenhados pelo app: a janela não tem a
 * moldura do Windows. Só existem no app de computador; no navegador, quem
 * desenha isso é o próprio navegador.
 */

/** Verdadeiro no app de computador, onde a barra de cima também move a janela. */
export const hasOwnTitleBar = (): boolean => typeof window !== 'undefined' && Boolean(window.desktop?.window);

export function WindowControls({ className }: { className?: string }): ReactNode {
  const controls = typeof window !== 'undefined' ? window.desktop?.window : undefined;
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!controls) return;
    let alive = true;
    void controls.isMaximized().then((value) => alive && setMaximized(value));
    const stop = controls.onMaximized(setMaximized);
    return () => {
      alive = false;
      stop();
    };
  }, [controls]);

  if (!controls) return null;
  const w = t.windowControls;
  const button =
    'inline-flex h-8 w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
  return (
    <div role="group" aria-label={w.label} className={cx('flex shrink-0 items-start self-start', className)}>
      <button type="button" aria-label={w.minimize} title={w.minimize} className={button} onClick={() => controls.minimize()}>
        <svg aria-hidden viewBox="0 0 10 10" className="size-2.5">
          <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? w.restore : w.maximize}
        title={maximized ? w.restore : w.maximize}
        className={button}
        onClick={() => controls.toggleMaximize()}
      >
        {maximized ? (
          <svg aria-hidden viewBox="0 0 10 10" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1">
            <rect x="0.5" y="2.5" width="7" height="7" rx="1" />
            <path d="M2.5 2.5V1.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" />
          </svg>
        ) : (
          <svg aria-hidden viewBox="0 0 10 10" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1">
            <rect x="0.5" y="0.5" width="9" height="9" rx="1" />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label={w.close}
        title={w.close}
        className={cx(button, 'hover:bg-destructive hover:text-destructive-foreground')}
        onClick={() => controls.close()}
      >
        <svg aria-hidden viewBox="0 0 10 10" className="size-2.5" stroke="currentColor" strokeWidth="1">
          <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}
