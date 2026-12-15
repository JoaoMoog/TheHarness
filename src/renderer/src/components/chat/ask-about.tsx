import { Copy, MessageCircle } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ChatSubject } from '@shared/domain/chat/model';
import { useApp } from '@/lib/app';
import { openChat } from '@/lib/chat';
import { t } from '@/textos';

/**
 * "Perguntar ao Maestro sobre isto" no botão direito (ideia 3): um card, uma
 * pipeline, um erro ou uma linha do Fluxo ao vivo marcados com `data-ask`
 * ganham um menu pequeno com a pergunta e "Copiar o texto". A conversa abre
 * com o assunto já escolhido. O resto do app fica com o menu de sempre.
 */

const a = t.chat.askAbout;

/** O que vai no `data-ask` de uma parte da tela: o assunto da conversa. */
export function askData(subject: ChatSubject): string {
  return JSON.stringify(subject);
}

function subjectOf(element: Element): ChatSubject | null {
  try {
    const value = JSON.parse(element.getAttribute('data-ask') ?? '') as Partial<ChatSubject>;
    if (typeof value.kind !== 'string' || typeof value.label !== 'string') return null;
    return value as ChatSubject;
  } catch {
    return null;
  }
}

interface Shown {
  x: number;
  y: number;
  subject: ChatSubject;
  text: string;
}

export function AskAboutMenu(): ReactNode {
  const { notify } = useApp();
  const [shown, setShown] = useState<Shown | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target.closest('[data-ask]') : null;
      if (!target || target.closest('[data-chat-panel]')) return;
      // Num campo de texto, o menu de sempre (colar, copiar) continua.
      if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')) return;
      const subject = subjectOf(target);
      if (!subject) return;
      event.preventDefault();
      // Pelo teclado (tecla de menu, Shift+F10) não há ponteiro: o menu abre no canto da parte.
      const rect = target.getBoundingClientRect();
      const byKeyboard = event.clientX === 0 && event.clientY === 0;
      const text = (target instanceof HTMLElement ? target.innerText : target.textContent ?? '').replace(/\s+\n/g, '\n').trim();
      setShown({ x: byKeyboard ? rect.left + 8 : event.clientX, y: byKeyboard ? rect.bottom - 4 : event.clientY, subject, text });
    };
    document.addEventListener('contextmenu', onContextMenu);
    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, []);

  useEffect(() => {
    if (!shown) return;
    const close = (): void => setShown(null);
    const onDown = (event: MouseEvent): void => {
      if (menu.current && event.target instanceof Node && menu.current.contains(event.target)) return;
      close();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('wheel', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [shown]);

  // O menu não sai da tela, e o foco vai para a primeira opção.
  useLayoutEffect(() => {
    if (!shown || !menu.current) {
      setPlace(null);
      return;
    }
    const { width, height } = menu.current.getBoundingClientRect();
    setPlace({ left: Math.min(shown.x, window.innerWidth - width - 8), top: Math.min(shown.y, window.innerHeight - height - 8) });
    menu.current.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [shown]);

  if (!shown) return null;

  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted';
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  };

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={shown.subject.label}
      data-ask-menu
      onKeyDown={onKeyDown}
      className="fixed z-[80] w-72 rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-overlay"
      style={place ?? { left: shown.x, top: shown.y, visibility: 'hidden' }}
    >
      <p className="truncate px-2.5 pt-1 pb-1.5 text-caption text-muted-foreground">{shown.subject.label}</p>
      <button
        type="button"
        role="menuitem"
        className={item}
        onClick={() => {
          setShown(null);
          openChat({ subject: shown.subject });
        }}
      >
        <MessageCircle aria-hidden className="size-4 text-primary" />
        {a.menu}
      </button>
      <button
        type="button"
        role="menuitem"
        className={item}
        onClick={() => {
          setShown(null);
          void navigator.clipboard
            ?.writeText(shown.text)
            .then(() => notify(a.copied))
            .catch(() => undefined);
        }}
      >
        <Copy aria-hidden className="size-4 text-muted-foreground" />
        {a.copy}
      </button>
    </div>
  );
}
