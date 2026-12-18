import type { InboxItem, RepositoryDef, SystemDef } from '../model';
import type { Task } from '../tasks/model';
import { redactSecrets } from '../../kernel/redact';

/**
 * As sessões do GitHub Copilot que a pessoa abriu no VS Code (o chat, o modo
 * agente e a janela de agentes) e no Copilot CLI, lidas dos arquivos que o
 * próprio VS Code guarda neste computador. Só leitura: o Maestro nunca muda,
 * apaga ou continua uma sessão.
 *
 * Cada sessão é ligada ao que o Maestro já conhece: o repositório (pela pasta),
 * os commits feitos enquanto ela durou, a branch, a tarefa e o card (pelo
 * número citado, pela branch ou porque a pessoa ligou) e o pedido do Teams de
 * onde a tarefa veio. Uma sessão grande sem card vira uma sugestão: criar o
 * card, ligar a um que existe, ou dizer que não precisa.
 *
 * Do que a pessoa escreveu ao Copilot o Maestro guarda só o começo dos
 * primeiros pedidos, sem o que parece segredo, e só na memória.
 */

/** De onde a sessão veio: o chat do VS Code (pergunta, edição ou modo agente) ou o Copilot CLI (a janela de agentes do VS Code usa o mesmo). */
export type CodeSessionSource = 'chat' | 'cli';

/** O modo do chat do VS Code, quando o arquivo diz. */
export type CodeSessionMode = 'ask' | 'edit' | 'agent';

/** Uma sessão como saiu do arquivo, antes de ser ligada ao resto. */
export interface CodeSession {
  /** O id da sessão no VS Code (ou no Copilot CLI). */
  id: string;
  source: CodeSessionSource;
  /** "VS Code", "VS Code Insiders", "Copilot CLI". */
  app: string;
  /** O título que o VS Code deu (ou a pessoa), ou o começo do primeiro pedido. */
  title: string;
  /** A pasta aberta (o caminho, sem file://), quando se sabe. */
  folder?: string;
  startedAt: string;
  lastAt: string;
  /** Quantos pedidos a pessoa fez nela. */
  turns: number;
  mode?: CodeSessionMode;
  model?: string;
  /** O começo dos primeiros pedidos, sem segredos (no máximo `PROMPTS_KEPT`). */
  prompts: string[];
  /** Os arquivos que o Copilot mexeu (caminhos completos, no máximo `FILES_KEPT`). */
  files: string[];
  /** A branch, quando a sessão diz (o Copilot CLI guarda). */
  branch?: string;
  /** Quando foi cada pedido ao Copilot (os últimos `TURNS_AT_KEPT`): os blocos do tempo real. */
  turnsAt?: string[];
}

/** Um commit feito no repositório enquanto a sessão durou. */
export interface SessionCommit {
  sha: string;
  subject: string;
  at: string;
  /** A branch por onde o commit foi achado, quando o Git diz. */
  branch?: string;
}

/** Por que a sessão está ligada a esta tarefa. */
export type SessionLinkWhy = 'manual' | 'card-number' | 'branch';

/** O que a pessoa decidiu sobre uma sessão, guardado só neste computador (`Settings.codeSessionLinks`). */
export interface SessionDecision {
  sessionId: string;
  /** Ligada a esta tarefa. */
  taskId?: string;
  /** Ligada a este card (quando o card foi criado agora e a tarefa ainda não chegou). */
  cardId?: number;
  /** "Não precisa de card": a sessão sai das sugestões. */
  noCard?: true;
  at: string;
}

/** Uma sessão com tudo o que o Maestro ligou a ela. */
export interface LinkedCodeSession extends CodeSession {
  repositoryId?: string;
  repositoryName?: string;
  /** A branch da sessão: a que ela diz, a dos commits, ou a do clone enquanto ela está viva. */
  branchSeen?: string;
  commits: SessionCommit[];
  taskId?: string;
  cardId?: number;
  linkedBy?: SessionLinkWhy;
  /** O pedido de onde a tarefa veio (Teams, reunião...): quem pediu e a conversa. */
  request?: { from?: string; chat?: string; source: string };
  /** Um pedido ainda solto que parece ser este trabalho. */
  maybeRequest?: { inboxId: string; from?: string; text: string };
  /** A pessoa disse que esta não precisa de card. */
  noCard?: true;
  /** Trabalho grande: muitos pedidos, horas de sessão, muitos arquivos ou commits. */
  big: boolean;
  /** Por que é grande, em fatos curtos (para a tela). */
  bigWhy: BigReason[];
}

export type BigReason = { kind: 'turns'; count: number } | { kind: 'hours'; minutes: number } | { kind: 'files'; count: number } | { kind: 'commits'; count: number };

export interface CodeSessionsReading {
  at: string;
  sessions: LinkedCodeSession[];
  /** Onde o Maestro procurou e quantas achou em cada lugar ("VS Code", "Copilot CLI"). */
  places: Array<{ app: string; found: number }>;
}

/** Quantas horas de pedido são guardadas por sessão. */
export const TURNS_AT_KEPT = 400;

/** Quantos dias para trás o Maestro olha. */
export const SESSION_DAYS = 14;
/** Quantas sessões, no máximo (as mais recentes). */
export const SESSIONS_MAX = 60;
export const PROMPTS_KEPT = 3;
export const PROMPT_CHARS = 400;
export const FILES_KEPT = 40;
export const COMMITS_KEPT = 20;
/** Quantas decisões o Maestro guarda (as mais novas). */
export const DECISIONS_MAX = 300;

/** A partir de quanto uma sessão é "trabalho grande". */
export const BIG = { turns: 8, minutes: 90, minutesTurns: 4, files: 6, commits: 3 } as const;

/* -------------------------------------------------------------- leitura */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Uma data em ms, segundos ou texto, como ISO; null se não for data. */
export function isoOf(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const date = new Date(value.trim());
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

/** O caminho de um `file://` (ou de um objeto de URI do VS Code); o resto como veio. */
export function pathOfUri(value: unknown): string | undefined {
  if (isObject(value)) {
    const fsPath = text(value['fsPath']);
    if (fsPath) return fsPath;
    const scheme = text(value['scheme']);
    const path = text(value['path']);
    if (path && (scheme === 'file' || scheme === '')) return path.replace(/^\/([A-Za-z]:)/, '$1');
    const external = text(value['external']);
    return external ? pathOfUri(external) : undefined;
  }
  const given = text(value).trim();
  if (!given) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(given)) return given;
  try {
    const url = new URL(given);
    if (url.protocol !== 'file:') return undefined;
    const path = decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1');
    // No Windows o VS Code escreve file:///c%3A/...: a letra do disco em maiúscula, com barras do Windows.
    return /^[A-Za-z]:/.test(path) ? `${path[0]!.toUpperCase()}${path.slice(1).replace(/\//g, '\\')}` : path;
  } catch {
    return undefined;
  }
}

/** A pasta de um `workspace.json` do VS Code: a pasta aberta, ou a do arquivo .code-workspace. */
export function folderOfWorkspace(value: unknown): string | undefined {
  if (!isObject(value)) return undefined;
  const folder = pathOfUri(value['folder']);
  if (folder) return folder;
  const workspace = pathOfUri(value['workspace']);
  return workspace ? workspace.replace(/[\\/][^\\/]+$/, '') : undefined;
}

/**
 * Só o texto que a pessoa escreveu, limpo para ler (17/12, pedido do João: vinha
 * com "\n" e formatação quebrada). Tira o que o VS Code e o CLI põem junto
 * (anexos, lembretes, data, ambiente em tags), troca "\n" escrito por quebra de
 * linha de verdade, "#file:caminho" pelo nome do arquivo e bloco de código por
 * "‹código›". Mantém os parágrafos, sem linhas vazias repetidas e sem segredos.
 */
export function cleanPrompt(value: string): string {
  // "\n" escrito (barra e n) vira quebra de verdade; só quando o texto não tem quebras reais nem caminho do Windows (C:\novo).
  let text = /\n/.test(value) || /(?<!\w)[A-Za-z]:\\|\\\\[\w.-]+\\/.test(value) ? value : value.replace(/(?:\\r)?\\n/g, '\n').replace(/\\"/g, '"');
  text = text.replace(/\r\n?/g, '\n');
  // Quando o pedido vem embrulhado, só o que está dentro de <userRequest> é da pessoa.
  const wrapped = /<user_?request>([\s\S]*?)<\/user_?request>/i.exec(text);
  if (wrapped?.[1]?.trim()) text = wrapped[1];
  text = text
    .replace(/<(attachments?|context|reminder|system[-_]?\w*|current_datetime|environment_info|workspace_info|editor_context|instructions|custom_instructions|tool_\w+|prompt_\w+)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/```[\s\S]*?(```|$)/g, ' ‹código› ')
    .replace(/#file:(?:"([^"]+)"|(\S+))/g, (_all, quoted: string | undefined, bare: string | undefined) => (quoted ?? bare ?? '').replace(/^.*[\\/]/, '').replace(/[:#]\d+(-\d+)?$/, ''))
    .replace(/\[([^\]]+)\]\((?:file|vscode-file):[^)]*\)/g, '$1')
    // As variáveis e os participantes do chat (#attachments, #codebase, #sym:X, @workspace...) não são o pedido.
    .replace(/#(?:sym|folder|symbol):(\S+)/g, (_all, name: string) => name.replace(/^.*[\\/]/, ''))
    .replace(/(^|\s)#(?:attachments?|codebase|selection|editor|terminalSelection|terminalLastCommand|changes|problems|fetch|usages|searchResults|githubRepo|vscodeAPI|extensions|testFailure|findTestFiles|runCommands|runTasks|runTests|search|think|todos|new|edit|editFiles|openSimpleBrowser|prompt:\S+|instructions:\S+)\b/gi, '$1')
    .replace(/(^|\s)@(?:workspace|vscode|terminal|github|azure|copilot)\b/gi, '$1');
  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \u00a0]+/g, ' ').trim())
    .reduce<string[]>((all, line) => (line === '' && (all.length === 0 || all.at(-1) === '') ? all : [...all, line]), []);
  while (lines.at(-1) === '') lines.pop();
  return redactSecrets(lines.join('\n'));
}

/** Um pedido curto: o texto limpo (`cleanPrompt`), no tamanho de `PROMPT_CHARS`. */
export function shortPrompt(value: string): string {
  const clean = cleanPrompt(value);
  return clean.length > PROMPT_CHARS ? `${clean.slice(0, PROMPT_CHARS - 1).trimEnd()}…` : clean;
}

/**
 * O que aparece como título da sessão na lista: o que a pessoa pediu (a
 * primeira linha do primeiro pedido, limpa), e só sem pedido o título que o
 * VS Code deu (que pode vir com #attachments e marcas assim).
 */
export function sessionHeadline(session: Pick<CodeSession, 'prompts' | 'title'>): string {
  const firstLine = (text: string): string => text.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  const asked = firstLine(cleanPrompt(session.prompts[0] ?? '')).replace(/[\s:,;-]+$/, '');
  const text = asked || firstLine(cleanPrompt(session.title)) || session.title;
  return text.length > HEADLINE_CHARS ? `${text.slice(0, HEADLINE_CHARS - 1).trimEnd()}…` : text;
}
const HEADLINE_CHARS = 140;

/** O título de uma sessão sem título: a primeira linha do primeiro pedido, curta. */
export function titleOf(prompts: readonly string[]): string {
  const first = prompts[0]?.split(/[.!?\n]/)[0]?.trim() ?? '';
  return first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
}

/**
 * Aplica as linhas de um `.jsonl` de sessão do VS Code (o registro de
 * mudanças): a primeira (`kind` 0) é o estado inicial; as outras põem um valor
 * (1), acrescentam ou cortam uma lista (2) ou apagam (3) no caminho `k`.
 * Uma linha que não se entende é pulada.
 */
export function replayMutations(lines: readonly string[]): Record<string, unknown> | null {
  let state: Record<string, unknown> | null = null;
  for (const line of lines) {
    const raw = line.trim();
    if (!raw) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!isObject(entry)) continue;
    const kind = entry['kind'];
    if (kind === 0) {
      state = isObject(entry['v']) ? structuredClone(entry['v']) : {};
      continue;
    }
    if (!state) continue;
    const path = Array.isArray(entry['k']) ? (entry['k'] as unknown[]) : null;
    if (!path || path.length === 0) continue;
    const parent = walk(state, path.slice(0, -1));
    const key = path[path.length - 1];
    if (parent === null || (typeof key !== 'string' && typeof key !== 'number')) continue;
    if (kind === 1) set(parent, key, entry['v']);
    else if (kind === 2) {
      const current = get(parent, key);
      const list = Array.isArray(current) ? current : [];
      const from = typeof entry['i'] === 'number' ? Math.max(0, Math.min(entry['i'], list.length)) : list.length;
      const items = Array.isArray(entry['v']) ? (entry['v'] as unknown[]) : [];
      set(parent, key, [...list.slice(0, from), ...items]);
    } else if (kind === 3) {
      if (Array.isArray(parent) && typeof key === 'number') parent.splice(key, 1);
      else if (isObject(parent)) delete parent[String(key)];
    }
  }
  return state;
}

type Holder = Record<string, unknown> | unknown[];

function get(holder: Holder, key: string | number): unknown {
  return Array.isArray(holder) ? holder[Number(key)] : holder[String(key)];
}

function set(holder: Holder, key: string | number, value: unknown): void {
  if (Array.isArray(holder)) {
    const index = Number(key);
    if (Number.isInteger(index) && index >= 0 && index <= holder.length + 1000) holder[index] = value;
  } else holder[String(key)] = value;
}

/** O lugar de `path` dentro do estado, criando o que falta (uma lista quando a próxima chave é um número). */
function walk(state: Record<string, unknown>, path: readonly unknown[]): Holder | null {
  let current: Holder = state;
  for (const [index, key] of path.entries()) {
    if (typeof key !== 'string' && typeof key !== 'number') return null;
    let next = get(current, key);
    if (typeof next !== 'object' || next === null) {
      next = typeof path[index + 1] === 'number' ? [] : {};
      set(current, key, next);
    }
    current = next as Holder;
  }
  return current;
}

/** Os arquivos que uma resposta do chat mexeu: grupos de edição, blocos de código com arquivo, arquivos editados. */
function filesOfRequest(request: Record<string, unknown>): string[] {
  const found: string[] = [];
  const response = Array.isArray(request['response']) ? request['response'] : [];
  for (const part of response) {
    if (!isObject(part)) continue;
    const kind = text(part['kind']);
    if (kind === 'textEditGroup' || kind === 'notebookEditGroup' || kind === 'codeblockUri') {
      const path = pathOfUri(part['uri']);
      if (path) found.push(path);
    }
  }
  for (const event of Array.isArray(request['editedFileEvents']) ? request['editedFileEvents'] : []) {
    if (!isObject(event)) continue;
    const path = pathOfUri(event['uri']);
    if (path) found.push(path);
  }
  return found;
}

/** O modo do chat (perguntar, editar, agente), pelo que o arquivo tiver. */
function modeOf(session: Record<string, unknown>, requests: readonly Record<string, unknown>[]): CodeSessionMode | undefined {
  const words = [
    session['mode'],
    session['chatMode'],
    ...requests.map((request) => request['modeInfo']),
    ...requests.map((request) => (isObject(request['agent']) ? request['agent']['id'] : undefined)),
  ]
    .map((value) => (isObject(value) ? `${text(value['kind'])} ${text(value['id'])}` : text(value)))
    .join(' ')
    .toLowerCase();
  if (/agent/.test(words)) return 'agent';
  if (/edit/.test(words)) return 'edit';
  if (/ask|panel|chat/.test(words)) return 'ask';
  return undefined;
}

/**
 * Uma sessão do chat do VS Code: o `.json` antigo (tudo de uma vez) ou o
 * `.jsonl` (o registro de mudanças), já aplicado. `fallbackAt` é a data do
 * arquivo, para quando ele não diz.
 */
export function readChatSession(
  value: unknown,
  meta: { id?: string; app: string; folder?: string; fallbackAt: string },
): CodeSession | null {
  if (!isObject(value)) return null;
  const requests = (Array.isArray(value['requests']) ? value['requests'] : []).filter(isObject);
  if (requests.length === 0) return null;
  const prompts = requests.map((request) => text(isObject(request['message']) ? request['message']['text'] : request['message'])).filter((each) => each.trim());
  const times = requests.map((request) => isoOf(request['timestamp'])).filter((each): each is string => each !== null);
  const startedAt = isoOf(value['creationDate']) ?? times[0] ?? meta.fallbackAt;
  const lastAt = [isoOf(value['lastMessageDate']), ...times, startedAt].filter((each): each is string => each !== null).sort().at(-1)!;
  const files = unique(requests.flatMap(filesOfRequest)).slice(0, FILES_KEPT);
  const models = requests.map((request) => text(request['modelId']) || (isObject(value['selectedModel']) ? text(value['selectedModel']['identifier']) : '')).filter(Boolean);
  const shortPrompts = prompts.slice(0, PROMPTS_KEPT).map(shortPrompt);
  const custom = text(value['customTitle']).trim();
  const id = text(value['sessionId']) || meta.id;
  if (!id) return null;
  const mode = modeOf(value, requests);
  return {
    id,
    source: 'chat',
    app: meta.app,
    title: redactSecrets(custom) || titleOf(shortPrompts) || meta.app,
    ...(meta.folder ? { folder: meta.folder } : {}),
    startedAt,
    lastAt,
    turns: requests.length,
    ...(times.length > 0 ? { turnsAt: [...times].sort().slice(-TURNS_AT_KEPT) } : {}),
    ...(mode ? { mode } : {}),
    ...(models.at(-1) ? { model: models.at(-1)!.replace(/^copilot\//, '') } : {}),
    prompts: shortPrompts,
    files,
  };
}

/** As linhas `chave: valor` de um YAML simples (o `workspace.yaml` do Copilot CLI); o resto é ignorado. */
export function readFlatYaml(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of source.split(/\r?\n/)) {
    const match = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!match) continue;
    const value = match[2]!.trim().replace(/^(['"])(.*)\1$/, '$2');
    if (value && value !== '|' && value !== '>') out[match[1]!] = value;
  }
  return out;
}

/** Um campo com qualquer destes nomes, procurado até dois níveis dentro do objeto. */
function deep(value: unknown, names: readonly string[], depth = 2): string {
  if (!isObject(value)) return '';
  for (const name of names) if (typeof value[name] === 'string' && value[name]) return value[name] as string;
  if (depth === 0) return '';
  for (const child of Object.values(value)) {
    const found = deep(child, names, depth - 1);
    if (found) return found;
  }
  return '';
}

const EDIT_TOOLS = /^(edit|create|write|str_replace|str_replace_editor|apply_patch|insert|replace|edit_file|create_file|write_file)$/i;

/**
 * Uma sessão do Copilot CLI (`~/.copilot/session-state/<id>/events.jsonl`, e o
 * `workspace.yaml` ao lado): é também o que a janela de agentes do VS Code usa.
 */
export function readCliSession(
  eventLines: readonly string[],
  meta: { id: string; workspace?: Record<string, string>; fallbackAt: string },
): CodeSession | null {
  const workspace = meta.workspace ?? {};
  const prompts: string[] = [];
  const files: string[] = [];
  const times: string[] = [];
  let turns = 0;
  const asked: string[] = [];
  let folder = workspace['cwd'] || workspace['git_root'] || '';
  let branch = workspace['branch'] || '';
  let model = '';
  let title = workspace['summary'] || workspace['name'] || workspace['title'] || '';
  for (const line of eventLines) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(event)) continue;
    const type = text(event['type']);
    const data = isObject(event['data']) ? event['data'] : {};
    const at = isoOf(event['timestamp']);
    if (at) times.push(at);
    if (type === 'session.start' || type === 'session.resume' || type === 'session.context_changed') {
      folder = deep(data, ['cwd', 'gitRoot', 'git_root', 'workingDirectory']) || folder;
      branch = deep(data, ['branch', 'gitBranch', 'headBranch']) || branch;
      model = deep(data, ['selectedModel', 'model']) || model;
    } else if (type === 'user.message') {
      turns += 1;
      if (at) asked.push(at);
      const said = deep(data, ['content', 'text', 'message', 'prompt'], 1);
      if (said.trim() && prompts.length < PROMPTS_KEPT) prompts.push(shortPrompt(said));
    } else if (type === 'session.title_changed' || type === 'session.renamed') {
      title = deep(data, ['title', 'name', 'summary'], 1) || title;
    } else if (type === 'tool.execution_start') {
      const tool = deep(data, ['toolName', 'name', 'tool'], 1);
      const args = isObject(data['arguments']) ? data['arguments'] : isObject(data['args']) ? data['args'] : {};
      const path = text(args['path']) || text(args['file_path']) || text(args['filePath']);
      if (EDIT_TOOLS.test(tool) && path) files.push(path);
    } else if (type === 'model.changed' || type === 'session.model_changed') {
      model = deep(data, ['model', 'newModel', 'selectedModel'], 1) || model;
    }
  }
  if (turns === 0) return null;
  const sorted = times.sort();
  const startedAt = isoOf(workspace['created_at']) ?? sorted[0] ?? meta.fallbackAt;
  const lastAt = [isoOf(workspace['updated_at']), sorted.at(-1), startedAt].filter((each): each is string => Boolean(each)).sort().at(-1)!;
  return {
    id: meta.id,
    source: 'cli',
    app: 'Copilot CLI',
    title: redactSecrets(title.trim()) || titleOf(prompts) || 'Copilot CLI',
    ...(folder ? { folder } : {}),
    startedAt,
    lastAt,
    turns,
    ...(asked.length > 0 ? { turnsAt: asked.sort().slice(-TURNS_AT_KEPT) } : {}),
    mode: 'agent',
    ...(model ? { model } : {}),
    prompts,
    files: unique(files).slice(0, FILES_KEPT),
    ...(branch ? { branch } : {}),
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/* --------------------------------------------------------------- ligação */

/** O caminho para comparar: barras iguais, sem barra no fim, sem diferença de maiúsculas (o Windows não diferencia). */
export function samePathKey(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** Se `path` é `root` ou fica dentro dele. */
export function isInside(path: string, root: string): boolean {
  if (!path || !root) return false;
  const a = samePathKey(path);
  const b = samePathKey(root);
  return a === b || a.startsWith(`${b}/`);
}

/** O repositório da sessão: o clone em que fica a pasta dela, ou onde ficam os arquivos que ela mexeu. */
export function repositoryOfSession(session: Pick<CodeSession, 'folder' | 'files'>, repositories: readonly RepositoryDef[]): RepositoryDef | undefined {
  const cloned = repositories.filter((repo) => repo.localPath);
  // O mais fundo primeiro: um clone dentro de outra pasta de clones ganha.
  const byDepth = [...cloned].sort((a, b) => b.localPath.length - a.localPath.length);
  if (session.folder) {
    const inFolder = byDepth.find((repo) => isInside(session.folder!, repo.localPath));
    if (inFolder) return inFolder;
  }
  const counts = new Map<string, number>();
  for (const file of session.files) {
    const repo = byDepth.find((each) => isInside(file, each.localPath));
    if (repo) counts.set(repo.id, (counts.get(repo.id) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? cloned.find((repo) => repo.id === best[0]) : undefined;
}

/** Os números de card citados: #4521, AB#4521, "card 4521", "4521" sozinho num título. */
export function cardNumbersIn(value: string): number[] {
  const found = [...value.matchAll(/(?:AB#|#|\bcard\s*|\bitem\s*|\bbug\s*|\bstory\s*|\btask\s*)(\d{2,7})\b/gi)].map((match) => Number(match[1]));
  return unique(found.map(String)).map(Number);
}

const STOP = new Set(
  'a o as os de da do das dos e em no na nos nas um uma para por com sem que se ao à é ser está esta este isso isto mais menos muito pra pro the and to of in on for is it be as at this that with from por favor oi olá ola consegue pode poderia ver fazer'.split(' '),
);

/** As palavras que contam para comparar dois textos (sem acento, sem as pequenas). */
export function meaningfulWords(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 4 && !STOP.has(word))
      .map((word) => word.replace(/(oes|aes|ais|eis|es|s)$/, '')),
  );
}

/** "Parece o pedido de...": quantas palavras em comum, no mínimo, e que parte do menor dos dois textos. */
const MAYBE_MIN_WORDS = 4;
const MAYBE_MIN_SHARE = 0.35;

/** Quantas palavras dois textos dividem. */
function shared(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const word of a) if (b.has(word)) count += 1;
  return count;
}

/** Por que uma sessão é trabalho grande (vazio: não é). */
export function bigReasons(session: Pick<CodeSession, 'turns' | 'startedAt' | 'lastAt' | 'files'>, commits: number): BigReason[] {
  const minutes = Math.max(0, Math.round((Date.parse(session.lastAt) - Date.parse(session.startedAt)) / 60_000));
  const reasons: BigReason[] = [];
  if (session.turns >= BIG.turns) reasons.push({ kind: 'turns', count: session.turns });
  if (minutes >= BIG.minutes && session.turns >= BIG.minutesTurns) reasons.push({ kind: 'hours', minutes });
  if (session.files.length >= BIG.files) reasons.push({ kind: 'files', count: session.files.length });
  if (commits >= BIG.commits) reasons.push({ kind: 'commits', count: commits });
  return reasons;
}

export interface LinkInput {
  sessions: readonly CodeSession[];
  tasks: readonly Task[];
  repositories: readonly RepositoryDef[];
  inbox: readonly InboxItem[];
  decisions: readonly SessionDecision[];
  /** Os commits de cada sessão (pelo id), já lidos do Git. */
  commits: ReadonlyMap<string, SessionCommit[]>;
  now: Date;
}

/** Uma sessão "viva" (usada há menos disto) usa a branch em que o clone está agora. */
const LIVE_MS = 2 * 60 * 60_000;

/**
 * Liga cada sessão: repositório, branch, commits, tarefa e card, pedido. A
 * ordem de quem manda: o que a pessoa decidiu, o número do card citado, a
 * branch da tarefa.
 */
export function linkCodeSessions(input: LinkInput): LinkedCodeSession[] {
  const { tasks, repositories, inbox, decisions, commits, now } = input;
  const byDecision = new Map(decisions.map((decision) => [decision.sessionId, decision]));
  const byCard = new Map(tasks.filter((task) => task.cardId !== undefined).map((task) => [task.cardId!, task]));
  const loose = inbox.filter((item) => item.source === 'teams' || item.source === 'email' || item.source === 'meeting').map((item) => ({ item, words: meaningfulWords(`${item.suggestion?.title ?? ''} ${item.text}`) }));
  return input.sessions.map((session) => {
    const repo = repositoryOfSession(session, repositories);
    const mine = (commits.get(session.id) ?? []).slice(0, COMMITS_KEPT);
    const live = now.getTime() - Date.parse(session.lastAt) < LIVE_MS;
    const branchSeen = session.branch || mine.find((commit) => commit.branch)?.branch || (live ? repo?.localBranch : undefined);
    const decision = byDecision.get(session.id);
    const said = `${session.title} ${session.prompts.join(' ')}`;

    let task: Task | undefined;
    let linkedBy: SessionLinkWhy | undefined;
    let cardId: number | undefined;
    if (decision?.taskId) {
      task = tasks.find((each) => each.id === decision.taskId);
      if (task) linkedBy = 'manual';
    }
    if (!task && decision?.cardId !== undefined) {
      task = byCard.get(decision.cardId);
      cardId = decision.cardId;
      linkedBy = 'manual';
    }
    if (!task && !cardId) {
      task = cardNumbersIn(`${said} ${branchSeen ?? ''} ${mine.map((commit) => commit.subject).join(' ')}`)
        .map((number) => byCard.get(number))
        .find(Boolean);
      if (task) linkedBy = 'card-number';
    }
    if (!task && !cardId && branchSeen) {
      const branch = branchSeen.toLowerCase();
      task = tasks.find((each) => each.repositories.some((one) => one.branch && one.branch.toLowerCase() === branch && (!repo || one.repositoryId === repo.id)));
      if (task) linkedBy = 'branch';
    }
    cardId ??= task?.cardId;

    const origin = task?.origin?.request;
    const request = origin ? { source: origin.source, ...(origin.from ? { from: origin.from } : {}), ...(origin.chat?.name ? { chat: origin.chat.name } : {}) } : undefined;
    let maybeRequest: LinkedCodeSession['maybeRequest'];
    if (!task && !cardId) {
      const words = meaningfulWords(said);
      // Só quando é claramente o mesmo assunto (18/12, João: ligava a pedido de outra pessoa): muitas palavras em comum,
      // a maior parte do pedido, e um só candidato forte (dois parecidos = não dá para saber).
      const strong = loose
        .map((each) => ({ ...each, score: shared(words, each.words) }))
        .filter((each) => each.score >= MAYBE_MIN_WORDS && each.score / Math.max(1, Math.min(each.words.size, words.size)) >= MAYBE_MIN_SHARE)
        .sort((a, b) => b.score - a.score);
      const best = strong.length === 1 || (strong.length > 1 && strong[0]!.score > strong[1]!.score + 1) ? strong[0] : undefined;
      if (best) maybeRequest = { inboxId: best.item.id, ...(best.item.from ? { from: best.item.from } : {}), text: best.item.text.slice(0, 200) };
    }

    const reasons = bigReasons(session, mine.length);
    return {
      ...session,
      ...(repo ? { repositoryId: repo.id, repositoryName: repo.name } : {}),
      ...(branchSeen ? { branchSeen } : {}),
      commits: mine,
      ...(task ? { taskId: task.id } : {}),
      ...(cardId !== undefined ? { cardId } : {}),
      ...(linkedBy ? { linkedBy } : {}),
      ...(request ? { request } : {}),
      ...(maybeRequest ? { maybeRequest } : {}),
      ...(decision?.noCard ? { noCard: true as const } : {}),
      big: reasons.length > 0,
      bigWhy: reasons,
    };
  });
}

/** As sessões grandes sem card que a pessoa ainda não respondeu: o que o Maestro sugere olhar. */
export function bigWithoutCard(reading: CodeSessionsReading | undefined): LinkedCodeSession[] {
  return (reading?.sessions ?? []).filter((session) => session.big && session.cardId === undefined && !session.taskId && !session.noCard);
}

/** As sessões de uma tarefa (as mais novas primeiro). */
export function sessionsOfTask(reading: CodeSessionsReading | undefined, task: Pick<Task, 'id' | 'cardId'>): LinkedCodeSession[] {
  return (reading?.sessions ?? []).filter((session) => session.taskId === task.id || (task.cardId !== undefined && session.cardId === task.cardId));
}

/** As decisões guardadas, como vieram do disco: as que não se entendem saem. */
export function readSessionDecisions(value: unknown): SessionDecision[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isObject)
    .map((each): SessionDecision | null => {
      const sessionId = text(each['sessionId']).slice(0, 200);
      const at = isoOf(each['at']);
      if (!sessionId || !at) return null;
      const taskId = text(each['taskId']).slice(0, 200);
      const cardId = Number.isInteger(each['cardId']) && (each['cardId'] as number) > 0 ? (each['cardId'] as number) : undefined;
      const noCard = each['noCard'] === true;
      if (!taskId && cardId === undefined && !noCard) return null;
      return { sessionId, at, ...(taskId ? { taskId } : {}), ...(cardId !== undefined ? { cardId } : {}), ...(noCard ? { noCard: true as const } : {}) };
    })
    .filter((each): each is SessionDecision => each !== null)
    .slice(0, DECISIONS_MAX);
}

/** Guarda a decisão de uma sessão (a nova no lugar da velha); `null` esquece. */
export function decide(decisions: readonly SessionDecision[], sessionId: string, next: Omit<SessionDecision, 'sessionId' | 'at'> | null, at: string): SessionDecision[] {
  const others = decisions.filter((each) => each.sessionId !== sessionId);
  if (!next) return others;
  return [{ sessionId, at, ...next }, ...others].slice(0, DECISIONS_MAX);
}

/** Quanto tempo a sessão durou, em minutos. */
export function minutesOf(session: Pick<CodeSession, 'startedAt' | 'lastAt'>): number {
  return Math.max(0, Math.round((Date.parse(session.lastAt) - Date.parse(session.startedAt)) / 60_000));
}

/** O nome do arquivo, sem a pasta. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/* ------------------------------------------------ o sistema de uma sessão */

/** Por que o card da sessão vai para aquele sistema. */
export type SessionSystemWhy = 'repository' | 'project' | 'name' | 'task';

/**
 * O sistema onde o card de uma sessão entra: o do repositório onde ela mexeu.
 * Primeiro o sistema que lista o repositório; senão, o do mesmo projeto do
 * Azure do código; senão, o que tem o nome parecido com o repositório ou a
 * pasta; por último, o da tarefa ligada. Sem nenhum, nada (a pessoa escolhe):
 * nunca "o primeiro da lista", que levava o card para o sistema errado.
 */
export function systemOfSession(
  session: Pick<LinkedCodeSession, 'repositoryId' | 'repositoryName' | 'folder' | 'taskId'>,
  systems: readonly SystemDef[],
  repositories: readonly RepositoryDef[],
  tasks: readonly Pick<Task, 'id' | 'systemId'>[],
): { systemId: string; why: SessionSystemWhy } | undefined {
  const repo = repositories.find((each) => each.id === session.repositoryId);
  const plain = (text: string): string[] => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  const near = (repo?.name ?? session.repositoryName ?? '') + ' ' + (session.folder ?? '');
  const nameScore = (system: SystemDef): number => {
    const words = plain(near);
    return plain(system.name).filter((word) => words.some((other) => other.includes(word) || word.includes(other))).length;
  };
  const best = (list: readonly SystemDef[]): SystemDef | undefined => [...list].sort((a, b) => nameScore(b) - nameScore(a))[0];
  const withCards = systems.filter((each) => each.cards.azureProject);
  if (repo) {
    const listing = withCards.filter((each) => each.repositoryIds.includes(repo.id));
    if (listing.length > 0) return { systemId: best(listing)!.id, why: 'repository' };
    const sameProject = withCards.filter((each) => each.code.azureProject === repo.azureProject);
    if (sameProject.length === 1 || (sameProject.length > 1 && nameScore(best(sameProject)!) > 0)) return { systemId: best(sameProject)!.id, why: 'project' };
  }
  if (near.trim()) {
    const named = best(withCards.filter((each) => nameScore(each) > 0));
    if (named) return { systemId: named.id, why: 'name' };
  }
  const fromTask = tasks.find((task) => task.id === session.taskId)?.systemId;
  if (fromTask && withCards.some((each) => each.id === fromTask)) return { systemId: fromTask, why: 'task' };
  return undefined;
}
