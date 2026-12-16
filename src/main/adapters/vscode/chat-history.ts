import { open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type { CodeSessionsService } from '../../../shared/application/ports';
import { folderOfWorkspace, readChatSession, readCliSession, readFlatYaml, replayMutations } from '../../../shared/domain/vscode/sessions';
import type { CodeSession } from '../../../shared/domain/vscode/sessions';

/**
 * Lê as sessões do GitHub Copilot que o VS Code guarda neste computador:
 *
 * - o chat (pergunta, edição e modo agente): `<User>/workspaceStorage/<hash>/chatSessions/<id>.json(l)`,
 *   com a pasta aberta no `workspace.json` ao lado, e as de janela sem pasta em
 *   `<User>/globalStorage/emptyWindowChatSessions`;
 * - o Copilot CLI e a janela de agentes do VS Code (que roda o mesmo agente):
 *   `~/.copilot/session-state/<id>/events.jsonl` (e o `workspace.yaml`).
 *
 * Só leitura, sempre: arquivos abertos para ler, nada escrito, e o banco
 * `state.vscdb` do VS Code nem é aberto (o VS Code o mantém travado enquanto
 * está aberto). Um arquivo que não mudou desde a última leitura não é lido de
 * novo.
 */

export interface ChatHistoryOptions {
  home?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  /** O maior pedaço lido de um arquivo (bytes). Um `.json` maior é pulado; de um `.jsonl`, lê-se o começo. */
  maxBytes?: number;
}

const MAX_BYTES = 16 * 1024 * 1024;

/** As pastas `User` do VS Code e do VS Code Insiders neste sistema. */
export function vscodeUserDirs(home: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): Array<{ app: string; dir: string }> {
  const apps = [
    { app: 'VS Code', folder: 'Code' },
    { app: 'VS Code Insiders', folder: 'Code - Insiders' },
  ];
  const base =
    platform === 'win32'
      ? env['APPDATA'] || join(home, 'AppData', 'Roaming')
      : platform === 'darwin'
        ? join(home, 'Library', 'Application Support')
        : env['XDG_CONFIG_HOME'] || join(home, '.config');
  const dirs = apps.map(({ app, folder }) => ({ app, dir: join(base, folder, 'User') }));
  // Uma instalação portátil guarda tudo ao lado do programa.
  if (env['VSCODE_PORTABLE']) dirs.push({ app: 'VS Code', dir: join(env['VSCODE_PORTABLE'], 'user-data', 'User') });
  return dirs;
}

/** A pasta das sessões do Copilot CLI (`COPILOT_HOME` muda a raiz). */
export function copilotStateDir(home: string, env: NodeJS.ProcessEnv): string {
  return join(env['COPILOT_HOME'] || join(home, '.copilot'), 'session-state');
}

interface Cached {
  key: string;
  session: CodeSession | null;
}

export function createChatHistory(options: ChatHistoryOptions = {}): CodeSessionsService {
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const cache = new Map<string, Cached>();

  /** O texto de um arquivo, até `maxBytes`; `whole` diz se veio inteiro. */
  async function readSome(path: string, size: number): Promise<{ text: string; whole: boolean }> {
    if (size <= maxBytes) return { text: await readFile(path, 'utf8'), whole: true };
    const handle = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(maxBytes);
      const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
      return { text: buffer.subarray(0, bytesRead).toString('utf8'), whole: false };
    } finally {
      await handle.close();
    }
  }

  /** As linhas inteiras de um texto (a última, cortada no meio, fica de fora quando o arquivo não veio todo). */
  const linesOf = (text: string, whole: boolean): string[] => {
    const lines = text.split(/\r?\n/);
    if (!whole) lines.pop();
    return lines;
  };

  /** Lê com cache: o mesmo arquivo, com a mesma data e o mesmo tamanho, não é lido de novo. */
  async function cached(path: string, mtimeMs: number, size: number, read: () => Promise<CodeSession | null>): Promise<CodeSession | null> {
    const key = `${mtimeMs}:${size}`;
    const hit = cache.get(path);
    if (hit?.key === key) return hit.session;
    const session = await read().catch(() => null);
    cache.set(path, { key, session });
    return session;
  }

  async function chatSessionsIn(dir: string, app: string, folder: string | undefined, sinceMs: number): Promise<CodeSession[]> {
    const names = await readdir(dir).catch(() => [] as string[]);
    // Com os dois, o `.jsonl` é o que o VS Code usa agora.
    const ids = new Map<string, string>();
    for (const name of names) {
      const match = /^(.+)\.(jsonl|json)$/.exec(name);
      if (!match) continue;
      const known = ids.get(match[1]!);
      if (!known || name.endsWith('.jsonl')) ids.set(match[1]!, name);
    }
    const found: CodeSession[] = [];
    for (const [id, name] of ids) {
      const path = join(dir, name);
      const info = await stat(path).catch(() => null);
      if (!info?.isFile() || info.mtimeMs < sinceMs) continue;
      const fallbackAt = new Date(info.mtimeMs).toISOString();
      const session = await cached(path, info.mtimeMs, info.size, async () => {
        if (name.endsWith('.json') && info.size > maxBytes) return null;
        const { text, whole } = await readSome(path, info.size);
        const value = name.endsWith('.jsonl') ? replayMutations(linesOf(text, whole)) : (JSON.parse(text) as unknown);
        return readChatSession(value, { id, app, ...(folder ? { folder } : {}), fallbackAt });
      });
      if (session) found.push(session);
    }
    return found;
  }

  async function vscodeSessions(sinceMs: number): Promise<Array<{ app: string; sessions: CodeSession[] }>> {
    const out: Array<{ app: string; sessions: CodeSession[] }> = [];
    for (const { app, dir } of vscodeUserDirs(home, platform, env)) {
      const storage = join(dir, 'workspaceStorage');
      const hashes = await readdir(storage).catch(() => null);
      if (!hashes) continue;
      const sessions: CodeSession[] = [];
      for (const hash of hashes) {
        const chats = join(storage, hash, 'chatSessions');
        const info = await stat(chats).catch(() => null);
        if (!info?.isDirectory() || info.mtimeMs < sinceMs) continue;
        const workspace = await readFile(join(storage, hash, 'workspace.json'), 'utf8')
          .then((text) => JSON.parse(text) as unknown)
          .catch(() => null);
        sessions.push(...(await chatSessionsIn(chats, app, folderOfWorkspace(workspace), sinceMs)));
      }
      sessions.push(...(await chatSessionsIn(join(dir, 'globalStorage', 'emptyWindowChatSessions'), app, undefined, sinceMs)));
      out.push({ app, sessions });
    }
    return out;
  }

  async function cliSessions(sinceMs: number): Promise<CodeSession[] | null> {
    const root = copilotStateDir(home, env);
    const entries = await readdir(root, { withFileTypes: true }).catch(() => null);
    if (!entries) return null;
    const found: CodeSession[] = [];
    for (const entry of entries) {
      // O formato de hoje é uma pasta por sessão; o antigo, um `<id>.jsonl` solto.
      const folder = entry.isDirectory();
      const path = folder ? join(root, entry.name, 'events.jsonl') : entry.name.endsWith('.jsonl') ? join(root, entry.name) : null;
      if (!path) continue;
      const info = await stat(path).catch(() => null);
      if (!info?.isFile() || info.mtimeMs < sinceMs) continue;
      const id = folder ? entry.name : basename(entry.name, '.jsonl');
      const session = await cached(path, info.mtimeMs, info.size, async () => {
        const { text, whole } = await readSome(path, info.size);
        const yaml = folder ? await readFile(join(root, entry.name, 'workspace.yaml'), 'utf8').catch(() => '') : '';
        return readCliSession(linesOf(text, whole), { id, workspace: readFlatYaml(yaml), fallbackAt: new Date(info.mtimeMs).toISOString() });
      });
      if (session) found.push(session);
    }
    return found;
  }

  return {
    async scan({ since, max }) {
      const sinceMs = Date.parse(since);
      const places: Array<{ app: string; found: number }> = [];
      const all: CodeSession[] = [];
      for (const { app, sessions } of await vscodeSessions(sinceMs)) {
        places.push({ app, found: sessions.length });
        all.push(...sessions);
      }
      const cli = await cliSessions(sinceMs);
      if (cli) {
        places.push({ app: 'Copilot CLI', found: cli.length });
        all.push(...cli);
      }
      // A mesma sessão vista duas vezes (a janela de agentes mostra a do CLI): fica uma.
      const seen = new Set<string>();
      const sessions = all
        .filter((session) => session.lastAt >= since)
        .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
        .filter((session) => (seen.has(session.id) ? false : (seen.add(session.id), true)))
        .slice(0, max);
      return { sessions, places };
    },
  };
}
