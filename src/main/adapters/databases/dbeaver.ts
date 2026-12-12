import { createDecipheriv } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DbeaverConnection } from '@shared/domain/databases/model';
import { readDbeaverSources } from '@shared/domain/databases/dbeaver';

/**
 * Lê as conexões do DBeaver deste computador, para a pessoa não digitar tudo
 * de novo. Só lê os arquivos do próprio usuário; nada sai do computador.
 *
 * O DBeaver (Community) cifra o credentials-config.json com uma chave que é a
 * mesma em toda instalação (AES-128-CBC; os 16 primeiros bytes são o IV). Isso
 * é do DBeaver, não segurança de verdade; por isso a senha lida aqui vai direto
 * para o cofre do Maestro, cifrada pelo Windows, e nunca para a tela.
 * Quem usa o "secure storage" do DBeaver (cofre do sistema) não tem a senha no
 * arquivo: aí a pessoa digita a senha uma vez.
 */

const DBEAVER_KEY = Buffer.from('babb4a9f774ab853c96c2d653dfe544a', 'hex');

/** As pastas de workspace do DBeaver neste sistema (a do Windows, a do Mac e a do Linux). */
export function dbeaverWorkspaces(env: NodeJS.ProcessEnv = process.env, home = homedir(), platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'win32') {
    const appData = env['APPDATA'] ?? join(home, 'AppData', 'Roaming');
    return [join(appData, 'DBeaverData', 'workspace6')];
  }
  if (platform === 'darwin') return [join(home, 'Library', 'DBeaverData', 'workspace6')];
  return [join(env['XDG_DATA_HOME'] ?? join(home, '.local', 'share'), 'DBeaverData', 'workspace6')];
}

export function decryptDbeaverCredentials(data: Buffer): unknown {
  if (data.length < 32) return {};
  const decipher = createDecipheriv('aes-128-cbc', DBEAVER_KEY, data.subarray(0, 16));
  const text = Buffer.concat([decipher.update(data.subarray(16)), decipher.final()]).toString('utf8');
  // Às vezes há lixo antes do JSON (versões antigas): começa no primeiro "{".
  const start = text.indexOf('{');
  return start === -1 ? {} : JSON.parse(text.slice(start));
}

export type FoundWithPassword = DbeaverConnection & { password?: string };

/** Tudo o que dá para ler de uma pasta de projeto do DBeaver (workspace6/<Projeto>). */
async function readProject(folder: string, project: string): Promise<FoundWithPassword[]> {
  const config = join(folder, '.dbeaver');
  const names = await readdir(config).catch(() => [] as string[]);
  const credentials = await readFile(join(config, 'credentials-config.json'))
    .then(decryptDbeaverCredentials)
    .catch(() => ({}));
  const out: FoundWithPassword[] = [];
  for (const name of names.filter((each) => /^data-sources.*\.json$/i.test(each))) {
    try {
      out.push(...readDbeaverSources(JSON.parse(await readFile(join(config, name), 'utf8')), project, credentials));
    } catch {
      // Um arquivo que não dá para entender fica de fora; o resto vem.
    }
  }
  return out;
}

/** Procura em todos os projetos do DBeaver. As senhas ficam só neste processo. */
export async function scanDbeaver(workspaces: readonly string[] = dbeaverWorkspaces()): Promise<{ looked: string[]; found: FoundWithPassword[] }> {
  const found: FoundWithPassword[] = [];
  for (const workspace of workspaces) {
    const projects = await readdir(workspace, { withFileTypes: true }).catch(() => []);
    for (const entry of projects) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      found.push(...(await readProject(join(workspace, entry.name), entry.name)));
    }
  }
  return { looked: [...workspaces], found };
}
