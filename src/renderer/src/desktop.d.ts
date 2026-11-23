import type { DesktopBridge, OverlayBridge } from '@shared/desktop';

declare global {
  interface Window {
    /** Present only inside the desktop app's main window. */
    desktop?: DesktopBridge;
    /** Present only inside the click-catching layer. */
    overlay?: OverlayBridge;
  }
}
