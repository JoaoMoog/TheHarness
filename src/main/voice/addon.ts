import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/**
 * Onde está o arquivo nativo do motor de voz. Com o app instalado, ele é um
 * arquivo à parte ao lado do app (resources\voz), para que o instalador leve só
 * ele, e não o pacote em volta. No desenvolvimento, e nos testes, é o arquivo
 * pré-compilado do pacote para este computador.
 */
export function voiceAddonPath(options: { packaged: boolean; resourcesPath: string }): string {
  if (options.packaged) return join(options.resourcesPath, 'voz', 'nodejs_whisper.node');
  const root = dirname(createRequire(import.meta.url).resolve('nodejs-whisper/package.json'));
  return join(root, 'prebuilds', prebuiltFor(process.platform, process.arch), 'default', 'nodejs_whisper.node');
}

/** Um arquivo que acompanha a voz (resources/voz): o áudio de teste, as notas dele. */
export function voiceResource(name: string, options: { packaged: boolean; resourcesPath: string; appPath: string }): string {
  return options.packaged ? join(options.resourcesPath, 'voz', name) : join(options.appPath, 'resources', 'voz', name);
}

/** O nome que o pacote dá ao arquivo pré-compilado deste computador (o scripts/native-platform.js dele). */
function prebuiltFor(platform: NodeJS.Platform, arch: string): string {
  if (platform !== 'linux') return `${platform}-${arch}`;
  const glibc = (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header?.glibcVersionRuntime;
  return `linux-${arch}-${glibc ? 'glibc' : 'musl'}`;
}
