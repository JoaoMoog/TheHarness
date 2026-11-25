import './styles/overlay.css';
import type { OverlayState } from '@shared/desktop';
import { t } from '@shared/textos';

/**
 * The page inside the click-catching layer. It tells the app where the person
 * clicked, and that they are done or changed their mind. Picking messages, it
 * also shows each marked message, as the app reads it.
 */

const bridge = window.overlay;

const hint = document.getElementById('hint')!;
const count = document.getElementById('count')!;
const keys = document.getElementById('keys')!;
const done = document.getElementById('done') as HTMLButtonElement;
const marks = document.getElementById('marks')!;

let many = false;
let marked = 0;

function show(state: OverlayState): void {
  many = state.many;
  marked = state.count;
  hint.textContent = many ? t.pick.overlayHintMany : t.pick.overlayHint;
  keys.textContent = many ? t.pick.overlayKeys : t.pick.overlayCancel;
  count.hidden = !many;
  count.textContent = t.pick.overlayMarked(state.count);
  done.hidden = !many;
  done.textContent = t.pick.overlayDone;
  done.disabled = state.count === 0;
  marks.replaceChildren(
    ...state.marks.map((mark) => {
      const box = document.createElement('div');
      box.className = mark.reading ? 'mark reading' : 'mark';
      box.style.left = `${mark.x}px`;
      box.style.top = `${mark.y}px`;
      box.style.width = `${mark.width}px`;
      box.style.height = `${mark.height}px`;
      return box;
    }),
  );
}

bridge?.onState(show);

// A full click, not just the press: the release must not fall through to the window underneath.
window.addEventListener('click', (event) => {
  // "Pronto" is not a message.
  if (event.target instanceof Element && event.target.closest('#done')) return;
  bridge?.pick({ x: event.clientX, y: event.clientY });
});
done.addEventListener('click', () => {
  if (marked > 0) bridge?.done();
});
window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  bridge?.cancel();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') bridge?.cancel();
  else if (event.key === 'Enter' && many) bridge?.done();
});
