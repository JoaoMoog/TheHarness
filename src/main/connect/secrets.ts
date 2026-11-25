import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { safeStorage } from 'electron';
import { redactSecrets } from '@shared/rules/redact';
import { variableDef } from '@shared/rules/variables';
import { isMissing, replaceFile } from '../store/files';

/**
 * The tokens the person typed in Ajustes › Administração, kept encrypted by
 * Windows for this user only (DPAPI, through Electron's safeStorage).
 *
 *   dados/segredos.json   { "version": 1, "secrets": { "AZURE_DEVOPS_PAT": "<encrypted, base64>" } }
 *
 * The promises kept here:
 * - A value goes one way. The screens can keep or clear one, never read it;
 *   the snapshot only says whether each is kept.
 * - It stays out of `state.json`, its backups, the error log and diagnostics.
 *   Anything written there goes through `redact` first.
 * - It never goes into this process's environment, which the Azure CLI and
 *   the AI engine inherit. A service that needs one asks for it here.
 * - A value that cannot be decrypted (the file came from another computer or
 *   another Windows user) counts as not kept: the person types it again.
 */

const FILE = 'segredos.json';
const VERSION = 1;
/** Longer than any token; a proxy address with a password fits easily. */
const MAX_LENGTH = 8192;

export interface Cipher {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

/** Windows' own encryption for this user. Only usable once the app is ready. */
export const windowsCipher: Cipher = {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
};

/**
 * What the app keeps for itself, never typed by the person and never shown:
 * the renewable Microsoft 365 sign-in. Only the main process asks for these.
 */
export const INTERNAL_SECRETS = ['M365_REFRESH_TOKEN'] as const;
export type InternalSecret = (typeof INTERNAL_SECRETS)[number];

export interface Secrets {
  /** The names of the secrets kept. */
  names(): string[];
  /** A value, for the services in this process only. */
  get(name: string): string | undefined;
  /** Keeps a value of Administração, or forgets it with `null`. Throws when it cannot be kept safely. */
  set(name: string, value: string | null): Promise<void>;
  /** Keeps (or forgets, with `null`) something the app signed in for by itself. Throws when it cannot be kept safely. */
  keep(name: InternalSecret, value: string | null): Promise<void>;
  /** Whether this computer can keep secrets encrypted. */
  canKeep(): boolean;
}

export class SecretNotKeptError extends Error {
  constructor(readonly reason: 'not-a-secret' | 'empty' | 'not-valid' | 'no-encryption') {
    super(`The secret was not kept: ${reason}.`);
    this.name = 'SecretNotKeptError';
  }
}

/** Every value held right now, so `redact` can take them out of anything written down. */
const held = new Set<string>();

/** The text, without tokens and without any value kept here. Use it on everything written to a file. */
export function redact(text: string): string {
  return redactSecrets(text, held);
}

export async function openSecrets({ dir, cipher = windowsCipher }: { dir: string; cipher?: Cipher }): Promise<Secrets> {
  const file = join(dir, FILE);
  const values = new Map<string, string>();

  let text: string | null = null;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (!isMissing(error)) console.error('could not read the secrets', (error as Error).message);
  }
  if (text) {
    try {
      const parsed = JSON.parse(text) as { secrets?: Record<string, unknown> };
      for (const [name, encrypted] of Object.entries(parsed.secrets ?? {})) {
        if (typeof encrypted !== 'string' || !variableDef(name)?.secret) continue;
        try {
          const value = cipher.decrypt(Buffer.from(encrypted, 'base64'));
          values.set(name, value);
          held.add(value);
        } catch {
          // Encrypted by another user or computer: it counts as not kept, and goes at the next write.
        }
      }
    } catch {
      console.error('the secrets file could not be understood; the secrets will be asked for again');
    }
  }

  async function write(): Promise<void> {
    await mkdir(dir, { recursive: true });
    const secrets: Record<string, string> = {};
    for (const [name, value] of values) secrets[name] = cipher.encrypt(value).toString('base64');
    await replaceFile(file, `${JSON.stringify({ version: VERSION, secrets }, null, 2)}\n`, 0o600);
  }

  return {
    names: () => [...values.keys()],
    get: (name) => values.get(name),
    canKeep: () => cipher.available(),
    async set(name, given) {
      if (!variableDef(name)?.secret) throw new SecretNotKeptError('not-a-secret');
      await store(name, given);
    },
    async keep(name, given) {
      if (!(INTERNAL_SECRETS as readonly string[]).includes(name)) throw new SecretNotKeptError('not-a-secret');
      await store(name, given);
    },
  };

  async function store(name: string, given: string | null): Promise<void> {
    if (given === null) {
      const old = values.get(name);
      values.delete(name);
      if (old !== undefined && ![...values.values()].includes(old)) held.delete(old);
      await write();
      return;
    }
    const value = given.trim();
    if (!value) throw new SecretNotKeptError('empty');
    if (value.length > MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) throw new SecretNotKeptError('not-valid');
    if (!cipher.available()) throw new SecretNotKeptError('no-encryption');
    values.set(name, value);
    held.add(value);
    await write();
  }
}
