import { readFileSync } from 'node:fs';

/** A versão do package.json, para as telas mostrarem o mesmo número que o instalador leva. */
export const APP_VERSION: string = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
).version;
