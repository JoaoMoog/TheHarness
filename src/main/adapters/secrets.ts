import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { safeStorage } from 'electron';
import { redactSecrets } from '@shared/kernel/redact';
import { variableDef } from '@shared/domain/connections/variables';
import { isDatabasePasswordName } from '@shared/domain/databases/model';
import { isMissing, replaceFile } from '../persistence/files';

/**
 * Os tokens que a pessoa digitou em Ajustes › Administração, guardados cifrados
 * pelo Windows só para este usuário (DPAPI, pelo safeStorage do Electron).
 *
 *   dados/segredos.json   { "version": 1, "secrets": { "AZURE_DEVOPS_PAT": "<encrypted, base64>" } }
 *
 * As promessas cumpridas aqui:
 * - Um valor vai num sentido só. As telas podem guardar ou apagar um, nunca
 *   lê-lo; o snapshot só diz se cada um está guardado.
 * - Ele fica fora do `state.json`, das cópias de segurança dele, do log de erros
 *   e do diagnóstico. Tudo o que é escrito ali passa antes pelo `redact`.
 * - Ele nunca entra no ambiente deste processo, que o Azure CLI e o motor da IA
 *   herdam. Um serviço que precisa de um pede aqui.
 * - Um valor que não dá para decifrar (o arquivo veio de outro computador ou de
 *   outro usuário do Windows) conta como não guardado: a pessoa digita de novo.
 */

const FILE = 'segredos.json';
const VERSION = 1;
/** Maior que qualquer token; um endereço de proxy com senha cabe com folga. */
const MAX_LENGTH = 8192;
/** Um login renovável da Microsoft, com a conta e o diretório junto, pode passar do tamanho de um token digitado. */
const MAX_INTERNAL_LENGTH = 32768;

export interface Cipher {
  available(): Promise<boolean>;
  encrypt(text: string): Promise<Buffer>;
  /** O texto, e se ele deve ser cifrado de novo (a chave do Windows mudou ou ficou mais forte). */
  decrypt(data: Buffer): Promise<{ text: string; reEncrypt: boolean }>;
}

/**
 * A criptografia do próprio Windows para este usuário. Só dá para usar depois que o app está pronto.
 * As versões Async do safeStorage leem o que as antigas (encryptString) gravaram: ninguém perde o login
 * ao trocar de uma para a outra.
 */
export const windowsCipher: Cipher = {
  available: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data);
    return { text: result, reEncrypt: shouldReEncrypt };
  },
};

/**
 * O que o app guarda para si, nunca digitado pela pessoa e nunca mostrado:
 * os logins renováveis do Microsoft 365, do Azure DevOps e do Datadog. Só o processo
 * principal pede estes.
 */
export const INTERNAL_SECRETS = ['M365_REFRESH_TOKEN', 'TEAMS_REFRESH_TOKEN', 'AZURE_DEVOPS_LOGIN', 'DATADOG_LOGIN'] as const;
export type InternalSecret = (typeof INTERNAL_SECRETS)[number];

const isInternal = (name: string): name is InternalSecret => (INTERNAL_SECRETS as readonly string[]).includes(name);
/** Um segredo que a pessoa dá: um de Administração, ou a senha de um banco de dados (um por banco). */
const isTyped = (name: string): boolean => Boolean(variableDef(name)?.secret) || isDatabasePasswordName(name);

export interface Secrets {
  /** Os nomes dos segredos guardados. */
  names(): string[];
  /** Um valor, só para os serviços deste processo. */
  get(name: string): string | undefined;
  /** Guarda um valor de Administração, ou o esquece com `null`. Lança erro quando não dá para guardar com segurança. */
  set(name: string, value: string | null): Promise<void>;
  /** Guarda (ou esquece, com `null`) um login que o app fez sozinho. Lança erro quando não dá para guardar com segurança. */
  keep(name: InternalSecret, value: string | null): Promise<void>;
  /** Se este computador consegue guardar segredos cifrados. */
  canKeep(): boolean;
}

export class SecretNotKeptError extends Error {
  constructor(readonly reason: 'not-a-secret' | 'empty' | 'not-valid' | 'no-encryption') {
    super(`The secret was not kept: ${reason}.`);
    this.name = 'SecretNotKeptError';
  }
}

/** Todos os valores em memória neste momento, para que o `redact` possa tirá-los de tudo o que for anotado. */
const held = new Set<string>();

/** O texto, sem tokens e sem nenhum valor guardado aqui. Use em tudo o que for gravado num arquivo. */
export function redact(text: string): string {
  return redactSecrets(text, held);
}

export async function openSecrets({ dir, cipher = windowsCipher }: { dir: string; cipher?: Cipher }): Promise<Secrets> {
  const file = join(dir, FILE);
  const values = new Map<string, string>();
  // Perguntado uma vez: a resposta não muda enquanto o app está aberto.
  const canKeep = await cipher.available().catch(() => false);
  let reEncrypt = false;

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
        // Os logins que o app guardou sozinho também voltam: sem eles, a pessoa teria de entrar de novo a cada abertura.
        if (typeof encrypted !== 'string' || !(isTyped(name) || isInternal(name))) continue;
        try {
          const { text: value, reEncrypt: again } = await cipher.decrypt(Buffer.from(encrypted, 'base64'));
          if (again) reEncrypt = true;
          values.set(name, value);
          held.add(value);
        } catch {
          // Cifrado por outro usuário ou computador: conta como não guardado, e sai na próxima gravação.
        }
      }
    } catch {
      console.error('the secrets file could not be understood; the secrets will be asked for again');
    }
  }

  async function write(): Promise<void> {
    await mkdir(dir, { recursive: true });
    const secrets: Record<string, string> = {};
    for (const [name, value] of values) secrets[name] = (await cipher.encrypt(value)).toString('base64');
    await replaceFile(file, `${JSON.stringify({ version: VERSION, secrets }, null, 2)}\n`, 0o600);
  }

  // A chave do Windows mudou desde a última gravação: tudo é cifrado de novo com a atual, sem a pessoa perceber.
  if (reEncrypt && canKeep) await write().catch(() => console.error('could not re-encrypt the secrets'));

  return {
    names: () => [...values.keys()],
    get: (name) => values.get(name),
    canKeep: () => canKeep,
    async set(name, given) {
      if (!isTyped(name)) throw new SecretNotKeptError('not-a-secret');
      await store(name, given);
    },
    async keep(name, given) {
      if (!isInternal(name)) throw new SecretNotKeptError('not-a-secret');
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
    if (value.length > (isInternal(name) ? MAX_INTERNAL_LENGTH : MAX_LENGTH) || /[\u0000-\u001f\u007f]/.test(value)) throw new SecretNotKeptError('not-valid');
    if (!canKeep) throw new SecretNotKeptError('no-encryption');
    values.set(name, value);
    held.add(value);
    await write();
  }
}
