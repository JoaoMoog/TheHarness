import type { DesktopBridge } from '@shared/desktop';

declare global {
  interface Window {
    /** Present only inside the desktop window. */
    desktop?: DesktopBridge;
  }
}
