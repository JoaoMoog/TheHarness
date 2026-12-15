import { nativeImage } from 'electron';
import type { BrowserWindow, NativeImage } from 'electron';
import type { TaskbarState } from '@shared/domain/control/taskbar';
import { sameTaskbar } from '@shared/domain/control/taskbar';
import { t } from '@shared/presentation/textos';
import { TONE_RGB, approveGlyph, checkInGlyph, dotPng, focusGlyph } from './glyphs';

/**
 * O Maestro na barra de tarefas do Windows (0.49.0): a bolinha de estado no
 * canto do ícone, a barra de progresso do próprio ícone enquanto uma pipeline
 * roda e, na miniatura, a frase do dia com três botões. O que mostrar vem de
 * `domain/control/taskbar`; aqui só se desenha.
 *
 * Os botões nunca fazem nada fora do app: "Aprovar" abre a lista do "Para
 * aprovar", e cada aprovação continua sendo um clique da pessoa.
 */

export interface TaskbarActions {
  approve: () => void;
  checkIn: () => void;
  focus: () => void;
}

const image = (png: Buffer): NativeImage => nativeImage.createFromBuffer(png, { scaleFactor: 2 });

let icons: { dots: Record<TaskbarState['tone'], NativeImage>; approve: NativeImage; checkIn: NativeImage; focus: NativeImage } | null = null;

function iconsOnce(): NonNullable<typeof icons> {
  icons ??= {
    dots: { calm: image(dotPng(TONE_RGB.calm)), warn: image(dotPng(TONE_RGB.warn)), bad: image(dotPng(TONE_RGB.bad)) },
    approve: image(approveGlyph()),
    checkIn: image(checkInGlyph()),
    focus: image(focusGlyph()),
  };
  return icons;
}

let shown: TaskbarState | null = null;

/** Desenha o estado no ícone da janela. Só no Windows; nos outros sistemas, só a barra de progresso (onde houver). */
export function showOnTaskbar(window: BrowserWindow, state: TaskbarState, actions: TaskbarActions): void {
  if (window.isDestroyed() || sameTaskbar(shown, state)) return;
  shown = state;
  window.setProgressBar(state.progress ? state.progress.value : -1, { mode: state.progress ? 'normal' : 'none' });
  if (process.platform !== 'win32') return;
  const drawn = iconsOnce();
  const tb = t.foraDaTela.taskbar;
  window.setOverlayIcon(drawn.dots[state.tone], tb.overlay[state.tone]);
  window.setThumbnailToolTip(tb.summary(state));
  window.setThumbarButtons([
    { tooltip: tb.approveCount(state.approvals), icon: drawn.approve, click: actions.approve },
    { tooltip: tb.checkIn, icon: drawn.checkIn, click: actions.checkIn },
    { tooltip: state.focus ? tb.focusEnd : tb.focusStart, icon: drawn.focus, click: actions.focus },
  ]);
}

/**
 * O Windows esquece os botões da miniatura quando a janela é escondida e
 * mostrada de novo: depois disso, desenha tudo outra vez.
 */
export function forgetTaskbar(): void {
  shown = null;
}
