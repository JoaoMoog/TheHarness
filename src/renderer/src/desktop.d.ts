import type { DesktopBridge, NoticeBridge } from '@shared/contracts/desktop';

declare global {
  interface Window {
    /** Existe só dentro da janela principal do app de computador. */
    desktop?: DesktopBridge;
    /** Existe só dentro da janelinha que mostra a mensagem que acabou de ser pega. */
    notice?: NoticeBridge;
  }
}
