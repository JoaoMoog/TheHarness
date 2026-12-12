import type { Snapshot } from '../snapshot';
import type { SystemDef, Task, WikiDraft } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';
import { liveAtOf } from '../delivery/tell-requester';
import { t } from '../../presentation/textos';

/**
 * A documentação viva: quando uma feature chega em produção, a IA propõe como
 * a página do sistema na wiki do Azure DevOps deve ficar, a partir da página
 * de hoje, do card e do que o Cérebro sabe do sistema. A proposta é um
 * rascunho: a pessoa lê, ajusta e só então ela vai para a wiki.
 */

/** Por quantos dias depois de chegar em produção o app sugere atualizar a wiki. */
export const WIKI_SUGGEST_DAYS = 30;
/** O maior pedaço da página de hoje que vai para a IA. */
export const WIKI_MAX_BEFORE = 20_000;
/** O maior tamanho de página que o app aceita da IA. */
const WIKI_MAX_AFTER = 40_000;
/** Quantas frases de "o que muda" a proposta mostra. */
const MAX_CHANGES = 8;

const isBug = (task: Task): boolean => /bug|defeito|incidente/i.test(task.card?.type ?? task.cardType ?? '');

/** O sistema da tarefa, quando ela tem um. */
export const systemOf = (snapshot: Pick<Snapshot, 'systems'>, task: Task): SystemDef | undefined => snapshot.systems.find((each) => each.id === task.systemId);

/**
 * As tarefas em que vale propor a wiki: chegaram em produção há pouco, têm um
 * sistema, não são correção de bug (correção raramente muda como o sistema
 * funciona) e ainda não têm proposta.
 */
export function wikiCandidates(snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'systems'>, now: Date, systemId: string | null = null): Task[] {
  const since = now.getTime() - WIKI_SUGGEST_DAYS * 86_400_000;
  return snapshot.tasks
    .filter((task) => !task.wikiDraft && !isBug(task) && task.systemId !== undefined && (systemId === null || task.systemId === systemId) && systemOf(snapshot, task))
    .flatMap((task) => {
      const live = liveAtOf(snapshot, task);
      return live && Date.parse(live.at) >= since ? [{ task, at: live.at }] : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((each) => each.task);
}

/** Um caminho de página que o Azure aceita: começa com "/", sem "..", sem espaços sobrando. */
export function normalizeWikiPath(path: string): string {
  const parts = path
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part && part !== '.' && part !== '..');
  return `/${parts.join('/')}`.slice(0, 235);
}

/** A página do sistema: a última em que a pessoa já publicou para ele, ou uma com o nome do sistema. */
export function defaultWikiPath(snapshot: Pick<Snapshot, 'tasks' | 'systems'>, task: Task): string {
  const used = snapshot.tasks
    .filter((each) => each.systemId === task.systemId && each.wikiDraft?.status === 'published')
    .sort((a, b) => (b.wikiDraft?.finishedAt ?? '').localeCompare(a.wikiDraft?.finishedAt ?? ''))[0]?.wikiDraft?.path;
  return used ?? normalizeWikiPath(systemOf(snapshot, task)?.name ?? t.people.wiki.defaultPage);
}

/** A resposta da IA, conferida: a página inteira (não um pedaço) e as frases do que muda. */
export function readWikiAnswer(raw: unknown): { page: string; changes: string[] } | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const page = redactSecrets(cleanText(answer['page'], WIKI_MAX_AFTER)).trim();
  if (!page) return null;
  const changes = (Array.isArray(answer['changes']) ? answer['changes'] : [])
    .map((line) => redactSecrets(cleanText(line, 240, { oneLine: true })))
    .filter(Boolean)
    .slice(0, MAX_CHANGES);
  return { page, changes };
}

const dayMonth = (iso: string): string => {
  const date = new Date(iso);
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
};

/**
 * Sem IA: a página de hoje com uma linha a mais numa seção "O que mudou",
 * criada no fim quando não existe. É pouco, mas já deixa registrado.
 */
export function plainWikiPage(before: string, task: Task, at: string): { page: string; changes: string[] } {
  const w = t.people.wiki;
  const first = task.summary.split(/(?<=[.!?])\s+/)[0]?.trim();
  const line = `- ${dayMonth(at)}: ${task.cardId !== undefined ? `#${task.cardId} ` : ''}${task.title}${first && first !== task.title ? ` — ${first}` : ''}`;
  const heading = `## ${w.changesHeading}`;
  const lines = before.trimEnd() ? before.trimEnd().split(/\r?\n/) : [`# ${w.newPageTitle}`, ''];
  const index = lines.findIndex((each) => each.trim() === heading);
  if (index === -1) return { page: [...lines, '', heading, '', line].join('\n'), changes: [w.plainChange(task.title)] };
  // A linha nova vai logo depois do título da seção (e da linha em branco que vem com ele): a mais nova em cima.
  let where = index + 1;
  while (where < lines.length && lines[where]!.trim() === '') where++;
  lines.splice(where, 0, line);
  if (where === index + 1) lines.splice(where, 0, '');
  return { page: lines.join('\n'), changes: [w.plainChange(task.title)] };
}

/** Uma linha do antes e depois: igual, só no antes, ou só no depois. */
export interface DiffLine {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

/** Até quantas linhas o antes e depois compara linha a linha; acima disso, mostra só o que entrou e saiu. */
const DIFF_MAX_LINES = 600;

/** O antes e depois da página, linha a linha (a maior sequência em comum), para a pessoa ver o que muda. */
export function wikiDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split(/\r?\n/) : [];
  const b = after ? after.split(/\r?\n/) : [];
  if (a.length > DIFF_MAX_LINES || b.length > DIFF_MAX_LINES) {
    const inA = new Set(a);
    const inB = new Set(b);
    return [...a.filter((line) => !inB.has(line)).map((text): DiffLine => ({ kind: 'removed', text })), ...b.filter((line) => !inA.has(line)).map((text): DiffLine => ({ kind: 'added', text }))];
  }
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] = a[i] === b[j] ? table[(i + 1) * cols + j + 1]! + 1 : Math.max(table[(i + 1) * cols + j]!, table[i * cols + j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i]! });
      i++;
      j++;
    } else if (table[(i + 1) * cols + j]! >= table[i * cols + j + 1]!) out.push({ kind: 'removed', text: a[i++]! });
    else out.push({ kind: 'added', text: b[j++]! });
  }
  while (i < a.length) out.push({ kind: 'removed', text: a[i++]! });
  while (j < b.length) out.push({ kind: 'added', text: b[j++]! });
  return out;
}

/** Quantas linhas entram e saem. */
export function diffCount(lines: readonly DiffLine[]): { added: number; removed: number } {
  return { added: lines.filter((line) => line.kind === 'added').length, removed: lines.filter((line) => line.kind === 'removed').length };
}

/** A proposta ainda espera a pessoa (pronta, ou deu errado e dá para tentar de novo). */
export const wikiWaiting = (draft: WikiDraft | undefined): boolean => draft?.status === 'ready' || draft?.status === 'failed';
