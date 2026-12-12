import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Modal, useDismiss } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { useToggleFocus } from '@/components/focus-mode';
import { useApp, useTalk } from '@/lib/app';
import { t } from '@/textos';

/**
 * Atalhos de teclado de uma letra, para quem usa o app o dia todo: N anota um
 * pedido, C abre o check-in, J e K andam pelas tarefas da tela, Enter abre a
 * escolhida, F liga ou desliga o foco, ? mostra a lista. Não valem enquanto a
 * pessoa digita num campo nem com uma janela aberta por cima, e nunca com
 * Ctrl, Alt ou Cmd (esses são do sistema e do Ctrl K).
 */

const k = t.organize.keys;

/** Pede a lista de atalhos de qualquer lugar (o Ctrl K, o "?" da ajuda). */
const OPEN_EVENT = 'maestro-atalhos';
export function openShortcuts(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** As linhas que J e K percorrem: o que abre cada tarefa na tela, na ordem em que aparece. */
export const TASK_ROW_ATTRIBUTE = 'data-shortcut-task';

/** O check-in: na Sala, o bloco dele começa ali mesmo; fora dela (ou escondido), abre a tela dele. */
export function useOpenCheckIn(): () => void {
  const { api } = useApp();
  const talk = useTalk();
  return useCallback(() => {
    const box = document.getElementById('room-checkin');
    if (!box) return talk();
    void api.startConversation();
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [api, talk]);
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'].includes(type);
}

function visibleRows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[${TASK_ROW_ATTRIBUTE}]`)].filter((row) => row.getClientRects().length > 0);
}

/** Vai para a próxima (+1) ou anterior (-1) tarefa da tela; da primeira vez, para a primeira. */
export function moveTaskFocus(direction: 1 | -1): boolean {
  const rows = visibleRows();
  if (rows.length === 0) return false;
  const active = document.activeElement;
  const at = rows.findIndex((row) => row === active || row.contains(active));
  const next = at < 0 ? (direction === 1 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + direction));
  const row = rows[next]!;
  row.focus();
  row.scrollIntoView({ block: 'nearest' });
  return true;
}

export function KeyboardShortcuts(): ReactNode {
  const { open, notify } = useApp();
  const checkIn = useOpenCheckIn();
  const toggleFocus = useToggleFocus();
  const [showing, setShowing] = useState(false);

  useEffect(() => {
    const onOpen = (): void => setShowing(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (typing(event.target)) return;
      // Com uma janela aberta por cima (ou o passeio), as teclas são dela.
      // (A janela que está fechando, na animação de saída, já não conta.)
      if (showing || document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [data-tour-overlay]')) return;
      const key = event.key;
      const run = (action: () => void): void => {
        event.preventDefault();
        action();
      };
      switch (key.toLowerCase()) {
        case 'n':
          return run(() => open({ kind: 'capture' }));
        case 'c':
          return run(checkIn);
        case 'f':
          return run(toggleFocus);
        case 'j':
          return run(() => {
            if (!moveTaskFocus(1)) notify(k.noTasks);
          });
        case 'k':
          return run(() => {
            if (!moveTaskFocus(-1)) notify(k.noTasks);
          });
        case '?':
          return run(() => setShowing(true));
        default:
          return undefined;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, showing, checkIn, toggleFocus, notify]);

  return showing ? <ShortcutsDialog onClose={() => setShowing(false)} /> : null;
}

interface Shortcut {
  keys: readonly string[];
  what: string;
}

export const SHORTCUT_GROUPS: ReadonlyArray<{ title: string; items: readonly Shortcut[] }> = [
  {
    title: k.group.actions,
    items: [
      { keys: ['N'], what: k.capture },
      { keys: ['C'], what: k.checkin },
      { keys: ['F'], what: k.focus },
    ],
  },
  {
    title: k.group.move,
    items: [
      { keys: ['J'], what: k.next },
      { keys: ['K'], what: k.previous },
      { keys: ['Enter'], what: k.openTask },
    ],
  },
  {
    title: k.group.app,
    items: [
      { keys: ['Ctrl', 'K'], what: k.search },
      { keys: ['?'], what: k.help },
      { keys: ['Esc'], what: k.close },
    ],
  },
];

/** A tecla de uma ação, para mostrar ao lado dela (no Ctrl K e no "Mais ações"). */
export const ACTION_KEY = { capture: 'N', checkin: 'C', focus: 'F', keys: '?' } as const;

function ShortcutsDialog({ onClose }: { onClose: () => void }): ReactNode {
  return (
    <Modal title={k.title} onClose={onClose} footer={<CloseButton />}>
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{k.intro}</p>
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{group.title}</h3>
            <dl className="flex flex-col divide-y divide-border rounded-md border border-border">
              {group.items.map((item) => (
                <div key={item.what} className="flex items-center justify-between gap-4 px-3 py-2 text-sm">
                  <dt>{item.what}</dt>
                  <dd className="flex shrink-0 items-center gap-1">
                    {item.keys.map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

function CloseButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="primary" onClick={() => dismiss()}>
      {t.common.close}
    </Button>
  );
}
