/** What the desktop window exposes to the interface. Absent in a plain browser. */
export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
}
