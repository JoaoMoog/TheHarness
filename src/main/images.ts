import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import type { Snapshot } from '@shared/api';
import type { CapturedImage } from '@shared/domain';
import { imagesInUse } from '@shared/rules/images';
import { dataDir } from './paths';

/**
 * The prints of what was picked from the screen. Each one is a file in the
 * app's own folder, shown to the windows under a scheme of its own, so a
 * window can show a print and still read nothing else from the disk.
 *
 * A print lives as long as something refers to it: a request, a follow-up,
 * or the request a task came from. Discarding a request, or removing a
 * follow-up, deletes its print too.
 */

export const IMAGE_SCHEME = 'harness-img';
const FOLDER = 'anexos';
const NAME = /^[a-z0-9-]{1,80}\.png$/;

export const imagesDir = (): string => join(dataDir(), FOLDER);

/** Call before the app is ready. */
export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: IMAGE_SCHEME, privileges: { secure: true } }]);
}

/** Call once the app is ready: only the app's own prints are served, by name. */
export function serveImages(): void {
  protocol.handle(IMAGE_SCHEME, (request) => {
    const url = new URL(request.url);
    const name = url.pathname.replace(/^\//, '');
    if (url.host !== FOLDER || !NAME.test(name)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(join(imagesDir(), name)).toString());
  });
}

/** Prints being written right now: nothing refers to them yet, and they must not be swept away. */
const arriving = new Set<string>();
let sequence = 0;

/**
 * Keeps a print and hands back what an image element needs to show it.
 * `settle` is called when the request that refers to it exists (or never will).
 */
export async function keepImage(
  png: Buffer,
  size: { width: number; height: number },
): Promise<{ image: CapturedImage; settle: () => void }> {
  sequence = (sequence + 1) % 1296;
  const name = `${Date.now().toString(36)}${sequence.toString(36).padStart(2, '0')}.png`;
  arriving.add(name);
  await mkdir(imagesDir(), { recursive: true });
  await writeFile(join(imagesDir(), name), png);
  return { image: { src: `${IMAGE_SCHEME}://${FOLDER}/${name}`, ...size }, settle: () => void arriving.delete(name) };
}

const nameOf = (src: string): string | null => {
  const prefix = `${IMAGE_SCHEME}://${FOLDER}/`;
  return src.startsWith(prefix) ? src.slice(prefix.length) : null;
};

/** Deletes the prints nothing refers to any more. */
export async function sweepImages(snapshot: Pick<Snapshot, 'inbox' | 'pending' | 'tasks'>): Promise<void> {
  const used = new Set<string>();
  for (const src of imagesInUse(snapshot)) {
    const name = nameOf(src);
    if (name) used.add(name);
  }
  const files = await readdir(imagesDir()).catch(() => [] as string[]);
  await Promise.all(
    files
      .filter((name) => NAME.test(name) && !used.has(name) && !arriving.has(name))
      // On Windows a file that something is still reading cannot be deleted; a few tries, a moment apart, get past that.
      .map((name) => rm(join(imagesDir(), name), { force: true, maxRetries: 5, retryDelay: 200 })),
  );
}
