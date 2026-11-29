import { desktopCapturer, screen } from 'electron';
import type { Display, NativeImage } from 'electron';

const CAPTURE_MS = 2500;

/** Um print de um monitor inteiro, na resolução real do monitor. */
export async function captureDisplay(display: Display): Promise<NativeImage | null> {
  const thumbnailSize = {
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor),
  };
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), CAPTURE_MS));
  const sources = await Promise.race([desktopCapturer.getSources({ types: ['screen'], thumbnailSize }), timeout]).catch(
    () => null,
  );
  if (!sources || sources.length === 0) return null;

  // Cada fonte diz de qual monitor ela é; onde não diz, a ordem delas é a ordem dos monitores.
  const index = screen.getAllDisplays().findIndex((candidate) => candidate.id === display.id);
  const source = sources.find((candidate) => candidate.display_id === String(display.id)) ?? sources[index] ?? sources[0];
  return source && !source.thumbnail.isEmpty() ? source.thumbnail : null;
}
