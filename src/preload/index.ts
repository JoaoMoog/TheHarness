import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';
import type {
  AppCommand,
  CaptureTestResult,
  DesktopBridge,
  NoticeBridge,
  NoticeState,
  OverlayBridge,
  OverlayState,
  Pictured,
} from '@shared/desktop';

/**
 * The only door between a window and the computer. It stays small on purpose,
 * and each kind of window gets only what it needs: the main window works with
 * the person's data and can ask for a capture; the click-catching layer can
 * only report clicks and show its marks; the corner notice can only act on the
 * one message it shows.
 */

const role = process.argv.find((argument) => argument.startsWith(ROLE_ARGUMENT))?.slice(ROLE_ARGUMENT.length) ?? 'main';

if (role === 'overlay') {
  const overlay: OverlayBridge = {
    pick: (point) => ipcRenderer.send(CHANNELS.overlayPick, { x: Number(point.x), y: Number(point.y) }),
    done: () => ipcRenderer.send(CHANNELS.overlayDone),
    cancel: () => ipcRenderer.send(CHANNELS.overlayCancel),
    onState(listener) {
      const handler = (_event: unknown, state: OverlayState): void => listener(state);
      ipcRenderer.on(CHANNELS.overlayState, handler);
      return () => ipcRenderer.removeListener(CHANNELS.overlayState, handler);
    },
  };
  contextBridge.exposeInMainWorld('overlay', overlay);
} else if (role === 'notice') {
  const notice: NoticeBridge = {
    onShow(listener) {
      const handler = (_event: unknown, state: NoticeState | null): void => listener(state);
      ipcRenderer.on(CHANNELS.noticeShow, handler);
      return () => ipcRenderer.removeListener(CHANNELS.noticeShow, handler);
    },
    ready: () => ipcRenderer.send(CHANNELS.noticeReady),
    attach: (taskId) => ipcRenderer.send(CHANNELS.noticeAttach, String(taskId)),
    undo: () => ipcRenderer.send(CHANNELS.noticeUndo),
    makeTask: () => ipcRenderer.send(CHANNELS.noticeMakeTask),
    chooseSystem: (systemId) => ipcRenderer.send(CHANNELS.noticeChooseSystem, String(systemId)),
    openTask: () => ipcRenderer.send(CHANNELS.noticeOpenTask),
    focus: (answer) => ipcRenderer.send(CHANNELS.noticeFocus, answer),
    keep: () => ipcRenderer.send(CHANNELS.noticeKeep),
    discard: () => ipcRenderer.send(CHANNELS.noticeDiscard),
    setText: (text) => ipcRenderer.send(CHANNELS.noticeText, String(text)),
    resize: (height) => ipcRenderer.send(CHANNELS.noticeSize, Number(height)),
  };
  contextBridge.exposeInMainWorld('notice', notice);
} else {
  const desktop: DesktopBridge = {
    isDesktop: true,
    platform: process.platform,
    data: {
      load: () => ipcRenderer.invoke(CHANNELS.dataLoad),
      call: (method, args) => ipcRenderer.invoke(CHANNELS.dataCall, method, args),
      setSecret: (name, value) => ipcRenderer.invoke(CHANNELS.secretSet, String(name), value === null ? null : String(value)),
      saveDiagnostics: () => ipcRenderer.invoke(CHANNELS.diagnosticsSave),
      openBrainFolder: () => ipcRenderer.invoke(CHANNELS.brainFolderOpen),
      onChanged(listener) {
        const handler = (_event: unknown, picture: Pictured): void => listener(picture);
        ipcRenderer.on(CHANNELS.dataChanged, handler);
        return () => ipcRenderer.removeListener(CHANNELS.dataChanged, handler);
      },
    },
    onCommand(listener) {
      const handler = (_event: unknown, command: AppCommand): void => listener(command);
      ipcRenderer.on(CHANNELS.appCommand, handler);
      return () => ipcRenderer.removeListener(CHANNELS.appCommand, handler);
    },
    commandDone: (command) => ipcRenderer.send(CHANNELS.appCommandDone, command),
    micAccess: () => ipcRenderer.invoke(CHANNELS.micAccess),
    capture: {
      status: () => ipcRenderer.invoke(CHANNELS.captureStatus),
      start: () => ipcRenderer.invoke(CHANNELS.captureStart),
      openFolder: () => ipcRenderer.invoke(CHANNELS.captureOpenFolder),
      onResult(listener) {
        const handler = (_event: unknown, result: CaptureTestResult | null): void => listener(result);
        ipcRenderer.on(CHANNELS.captureResult, handler);
        return () => ipcRenderer.removeListener(CHANNELS.captureResult, handler);
      },
    },
  };
  contextBridge.exposeInMainWorld('desktop', desktop);
}
