import { readFileSync } from 'node:fs';

/** The version in package.json, so the screens show the same number the installer carries. */
export const APP_VERSION: string = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
).version;
