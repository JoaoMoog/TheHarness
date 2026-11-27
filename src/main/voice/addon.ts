import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/**
 * Where the speech engine's native file is. Installed, it is a file of its
 * own next to the app (resources\voz), so the installer carries only it and
 * not the package around it. While developing, and in the tests, it is the
 * package's prebuilt file for this computer.
 */
export function voiceAddonPath(options: { packaged: boolean; resourcesPath: string }): string {
  if (options.packaged) return join(options.resourcesPath, 'voz', 'nodejs_whisper.node');
  const root = dirname(createRequire(import.meta.url).resolve('nodejs-whisper/package.json'));
  return join(root, 'prebuilds', prebuiltFor(process.platform, process.arch), 'default', 'nodejs_whisper.node');
}

/** A file that goes with the voice (resources/voz): the test clip, its notes. */
export function voiceResource(name: string, options: { packaged: boolean; resourcesPath: string; appPath: string }): string {
  return options.packaged ? join(options.resourcesPath, 'voz', name) : join(options.appPath, 'resources', 'voz', name);
}

/** The package's name for this computer's prebuilt file (its scripts/native-platform.js). */
function prebuiltFor(platform: NodeJS.Platform, arch: string): string {
  if (platform !== 'linux') return `${platform}-${arch}`;
  const glibc = (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header?.glibcVersionRuntime;
  return `linux-${arch}-${glibc ? 'glibc' : 'musl'}`;
}
