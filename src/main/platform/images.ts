import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import type { Snapshot } from '@shared/contracts/api';
import { imagesInUse } from '@shared/domain/tasks/images';
import { dataDir } from './paths';

/**
 * Os prints do que foi pego da tela. Cada um é um arquivo na pasta do próprio
 * app, mostrado às janelas por um esquema de URL só dele, para que uma janela
 * possa mostrar um print sem ler mais nada do disco.
 *
 * Um print vive enquanto algo se refere a ele: um pedido, uma pendência, ou o
 * pedido de onde veio uma tarefa. Descartar um pedido, ou remover uma
 * pendência, apaga o print dele também.
 */

export const IMAGE_SCHEME = 'harness-img';
const FOLDER = 'anexos';
const NAME = /^[a-z0-9-]{1,80}\.png$/;

export const imagesDir = (): string => join(dataDir(), FOLDER);

/** Chame antes de o app ficar pronto. */
export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: IMAGE_SCHEME, privileges: { secure: true } }]);
}

/** Chame quando o app estiver pronto: só os prints do próprio app são servidos, pelo nome. */
export function serveImages(): void {
  protocol.handle(IMAGE_SCHEME, (request) => {
    const url = new URL(request.url);
    const name = url.pathname.replace(/^\//, '');
    if (url.host !== FOLDER || !NAME.test(name)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(join(imagesDir(), name)).toString());
  });
}

const nameOf = (src: string): string | null => {
  const prefix = `${IMAGE_SCHEME}://${FOLDER}/`;
  return src.startsWith(prefix) ? src.slice(prefix.length) : null;
};

/** Apaga os prints a que nada mais se refere. */
export async function sweepImages(snapshot: Pick<Snapshot, 'inbox' | 'pending' | 'tasks'>): Promise<void> {
  const used = new Set<string>();
  for (const src of imagesInUse(snapshot)) {
    const name = nameOf(src);
    if (name) used.add(name);
  }
  const files = await readdir(imagesDir()).catch(() => [] as string[]);
  await Promise.all(
    files
      .filter((name) => NAME.test(name) && !used.has(name))
      // No Windows não dá para apagar um arquivo que algo ainda lê; algumas tentativas, com um instante entre elas, resolvem.
      .map((name) => rm(join(imagesDir(), name), { force: true, maxRetries: 5, retryDelay: 200 })),
  );
}
