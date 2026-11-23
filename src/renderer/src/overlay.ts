import './styles/overlay.css';
import { t } from '@shared/textos';

/**
 * The page inside the click-catching layer. It does one thing: tell the app
 * where the person clicked, or that they changed their mind.
 */

const bridge = window.overlay;

document.getElementById('hint')!.textContent = t.pick.overlayHint;
document.getElementById('cancel')!.textContent = t.pick.overlayCancel;

// A full click, not just the press: the release must not fall through to the window underneath.
window.addEventListener('click', (event) => bridge?.pick({ x: event.clientX, y: event.clientY }));
window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  bridge?.cancel();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') bridge?.cancel();
});
