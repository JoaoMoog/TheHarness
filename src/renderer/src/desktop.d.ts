import type { DesktopBridge, NoticeBridge, OverlayBridge } from '@shared/desktop';

declare global {
  interface Window {
    /** Present only inside the desktop app's main window. */
    desktop?: DesktopBridge;
    /** Present only inside the click-catching layer. */
    overlay?: OverlayBridge;
    /** Present only inside the little window that shows the message just picked. */
    notice?: NoticeBridge;
  }
}
