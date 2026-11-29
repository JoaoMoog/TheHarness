import type { DesktopBridge, NoticeBridge, OverlayBridge } from '@shared/desktop';

declare global {
  interface Window {
    /** Existe só dentro da janela principal do app de computador. */
    desktop?: DesktopBridge;
    /** Existe só dentro da camada de clique. */
    overlay?: OverlayBridge;
    /** Existe só dentro da janelinha que mostra a mensagem que acabou de ser pega. */
    notice?: NoticeBridge;
  }
}
