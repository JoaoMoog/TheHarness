import { contextBridge } from 'electron';
import type { DesktopBridge } from '@shared/desktop';

/**
 * The only door between the interface and the computer. It stays small on
 * purpose: the interface never receives Node or Electron objects.
 */
const bridge: DesktopBridge = {
  isDesktop: true,
  platform: process.platform,
};

contextBridge.exposeInMainWorld('desktop', bridge);
