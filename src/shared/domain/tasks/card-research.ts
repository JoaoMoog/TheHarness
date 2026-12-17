import type { InboxItem, Task } from './model';
import type { DatabaseEnvironment, DatabaseTable } from '../databases/model';
import type { FinishedWork } from './model';
import { rangeOf, similarity } from './estimate';
import { cardLevel } from './board-pattern';
import { snapHours } from './spoken-cards';

/**
 * "Cards que chegam prontos" (17/12): enquanto a pessoa confere o rascunho, o
 * agente busca o que já se sabe sobre o assunto, sem escrever em lugar
 * nenhum:
 *
 * - "Já existe?" (ideia 4): cards abertos ou fechados há pouco no board com o
 *   mesmo assunto, e pedidos repetidos de outras pessoas em "Minhas tarefas";
 * - "Onde mexer" (ideia 5): os arquivos do repositório do sistema que falam
 *   do assunto (git grep, só lendo) e, com a IA permitida no sistema, o que
 *   ela diz deles;
 * - "Banco conferido" (ideia 6): as tabelas dos bancos que os agentes podem
 *   consultar com o nome do assunto, com as colunas e quantas linhas o banco
 *   estima (nenhum dado volta);
 * - "Bug que se preenche" (ideia 7): num Bug, o erro nos logs de produção
 *   (Datadog ou CloudWatch) com as palavras do pedido e a última Subida do
 *   sistema;
 * - "Horas com prova" (ideia 10): quanto as entregas parecidas levaram.
 *
 * Aqui ficam as regras (o que é parecido, que arquivo conta mais, que linha vai
 * para o card); quem busca é `application/tasks/card-research`.
 */

/** Um card do board parecido com o que vai ser criado. */
export interface SimilarCard {
  id: number;
  title: string;
  type: string;
  state: string;
  /** Fechado (feito ou removido): parecido, mas já entregue. */
  closed: boolean;
  url?: string;
  assignedTo?: string;
  /** Quão parecido, de 0 a 1. */
  score: number;
  /** De onde veio: o board do Azure ou uma tarefa que só existe aqui. */
  from: 'azure' | 'maestro';
  taskId?: string;
}

/** Um pedido em "Minhas tarefas" que fala da mesma coisa. */
export interface RepeatedRequest {
  inboxId: string;
  from?: string;
  text: string;
  at: string;
}

/** Um arquivo do repositório que fala do assunto. */
export interface CodeHit {
  repository: string;
  path: string;
  /** As palavras do assunto que aparecem nele. */
  words: string[];
  /** Algumas linhas, cortadas. */
  lines: string[];
}

export interface CodeFinding {
  /** Os arquivos, os mais prováveis primeiro, com o porquê (da IA) quando há. */
  files: Array<{ repository: string; path: string; why?: string }>;
  /** O risco, numa frase (da IA). */
  risk?: string;
  /** `ai`: a IA leu os trechos; `rules`: só a busca (a IA não pode ler o código deste sistema, ou não respondeu). */
  by: 'ai' | 'rules';
}

/** Uma tabela com o nome do assunto, num banco que os agentes podem consultar. */
export interface TableHit {
  databaseId: string;
  database: string;
  environment: DatabaseEnvironment;
  table: string;
  columns: string[];
  /** A estimativa do próprio banco. */
  rows?: number;
}

/** Erros nos logs de produção com as palavras do pedido. */
export interface LogHit {
  source: 'datadog' | 'cloudwatch';
  /** O grupo de logs (CloudWatch) ou a consulta (Datadog). */
  where: string;
  count: number;
  more: boolean;
  samples: string[];
  /** Desde quando foi olhado. */
  since: string;
}

/** A última Subida do sistema, para o Bug dizer o que mudou antes do erro. */
export interface ReleaseHint {
  id: string;
  name: string;
  at: string;
}

/** Quanto as parecidas levaram. */
export interface HoursHint {
  low: number;
  high: number;
  /** O par de cima da ponta alta, com folga: o que a pessoa pode usar. */
  suggest: number;
  titles: string[];
  count: number;
}

/** Como está a busca em cada lugar. */
export type ResearchState = 'found' | 'none' | 'off' | 'failed';

export interface CardResearch {
  at: string;
  similar: SimilarCard[];
  repeated: RepeatedRequest[];
  code?: CodeFinding;
  tables: TableHit[];
  logs: LogHit[];
  release?: ReleaseHint;
  hours?: HoursHint;
  /** O que aconteceu em cada lugar, para a tela dizer "sem acesso" e não só "nada". */
  states: Record<ResearchSource, ResearchState>;
}

export type ResearchSource = 'board' | 'requests' | 'code' | 'database' | 'logs' | 'history';
export const RESEARCH_SOURCES: readonly ResearchSource[] = ['board', 'requests', 'code', 'database', 'logs', 'history'];

/* --------------------------------------------------------- as palavras */

const STOP = new Set([
  'para', 'com', 'dos', 'das', 'uma', 'umas', 'uns', 'que', 'por', 'nos', 'nas', 'sem', 'mais', 'card', 'novo', 'nova', 'criar', 'cria', 'fazer',
  'registra', 'registrar', 'atividade', 'tarefa', 'precisa', 'preciso', 'quando', 'onde', 'como', 'esta', 'esse', 'essa', 'isso', 'aqui', 'ainda',
  'tela', 'sistema', 'pedido', 'pedidos', 'favor', 'aquele', 'aquela', 'muito', 'pouco', 'todos', 'todas', 'depois', 'antes', 'entao', 'pode',
  'the', 'and', 'from', 'with', 'user', 'story', 'feature', 'bug', 'erro', 'error',
]);

/** As palavras que contam de um texto: sem acento, minúsculas, de 4 letras ou mais, sem as de sempre, plural como singular. */
export function subjectWords(text: string, max = 6): string[] {
  const words = text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((word) => word.length >= 4 && !STOP.has(word) && !/^\d+$/.test(word))
    .map((word) => (word.length > 5 ? word.replace(/(oes|aes)$/, 'ao').replace(/s$/, '') : word));
  return [...new Set(words)].slice(0, max);
}

/* ------------------------------------------------------- já existe? */

/** Quão parecido um título é do outro, de 0 a 1, pelas palavras em comum. */
export function titleLikeness(a: string, b: string): number {
  return similarity({ title: a }, { id: '', title: b, startedAt: '', finishedAt: '' } as FinishedWork);
}

/** A partir de quanto um card conta como parecido. */
export const SIMILAR_MIN = 0.45;
/** Quantos parecidos a tela mostra. */
export const SIMILAR_KEPT = 3;

/**
 * Os cards parecidos, dos mais para os menos: os do board (que o Azure
 * achou pelas palavras) e as tarefas daqui, sem repetir o mesmo card. Um card
 * de cima (Feature, Épico) não conta: é onde o card novo mora, não um igual.
 */
export function rankSimilar(
  title: string,
  board: ReadonlyArray<Omit<SimilarCard, 'score' | 'from'>>,
  tasks: readonly Pick<Task, 'id' | 'title' | 'cardId' | 'stage' | 'card' | 'cardType' | 'archivedAt'>[],
  type = '',
): SimilarCard[] {
  const level = cardLevel(type || 'User Story');
  const out = new Map<string, SimilarCard>();
  for (const card of board) {
    if (cardLevel(card.type) > Math.max(level, 1)) continue;
    const score = titleLikeness(title, card.title);
    if (score >= SIMILAR_MIN) out.set(`c${card.id}`, { ...card, score, from: 'azure' });
  }
  for (const task of tasks) {
    if (task.archivedAt) continue;
    const key = task.cardId !== undefined ? `c${task.cardId}` : `t${task.id}`;
    if (out.has(key)) continue;
    const score = titleLikeness(title, task.title);
    if (score < SIMILAR_MIN) continue;
    out.set(key, {
      id: task.cardId ?? 0,
      title: task.title,
      type: task.card?.type ?? task.cardType ?? '',
      state: task.card?.state ?? '',
      closed: task.stage === 'done',
      score,
      from: 'maestro',
      taskId: task.id,
    });
  }
  return [...out.values()].sort((a, b) => Number(a.closed) - Number(b.closed) || b.score - a.score).slice(0, SIMILAR_KEPT);
}

/** Os pedidos de "Minhas tarefas" que falam da mesma coisa (menos o próprio). */
export function repeatedRequests(text: string, inbox: readonly InboxItem[], except?: string): RepeatedRequest[] {
  return inbox
    .filter((item) => item.id !== except)
    .map((item) => ({ item, score: titleLikeness(text, `${item.suggestion?.title ?? ''} ${item.text}`.slice(0, 400)) }))
    .filter((entry) => entry.score >= SIMILAR_MIN)
    .sort((a, b) => b.score - a.score)
    .slice(0, SIMILAR_KEPT)
    .map(({ item }) => ({ inboxId: item.id, ...(item.from ? { from: item.from } : {}), text: (item.suggestion?.title ?? item.text).slice(0, 200), at: item.receivedAt }));
}

/* ---------------------------------------------------------- onde mexer */

/** Quantos arquivos a busca no código guarda. */
export const CODE_FILES_KEPT = 6;
const NOISE = /(^|\/)(node_modules|dist|build|out|bin|obj|vendor|\.git|coverage|target)\//i;
const LOCKS = /(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.min\.(js|css)|\.map|\.snap|\.svg|\.png|\.jpg)$/i;

/** Os arquivos que mais falam do assunto: mais palavras diferentes primeiro, código antes de teste e de configuração. */
export function rankCodeHits(hits: readonly CodeHit[]): CodeHit[] {
  const weight = (hit: CodeHit): number => {
    const test = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(hit.path) ? 0.5 : 0;
    const config = /\.(json|ya?ml|xml|config|md)$/i.test(hit.path) ? 0.7 : 0;
    return hit.words.length * 2 - test - config + Math.min(1, hit.lines.length / 10);
  };
  return hits
    .filter((hit) => !NOISE.test(hit.path) && !LOCKS.test(hit.path))
    .sort((a, b) => weight(b) - weight(a) || a.path.localeCompare(b.path))
    .slice(0, CODE_FILES_KEPT);
}

/* --------------------------------------------------------------- banco */

/** Quantas tabelas o rascunho mostra. */
export const TABLES_KEPT = 4;

/** As tabelas cujo nome tem uma palavra do assunto (pedido e pedidos, item_pedido...). */
export function tablesFor(words: readonly string[], tables: readonly DatabaseTable[]): DatabaseTable[] {
  const plainName = (name: string): string => name.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  return tables
    .map((table) => ({ table, hits: words.filter((word) => plainName(table.name).includes(word.slice(0, Math.max(4, word.length - 1)))).length }))
    .filter((entry) => entry.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.table.name.length - b.table.name.length)
    .slice(0, TABLES_KEPT)
    .map((entry) => entry.table);
}

/* --------------------------------------------------------------- bug */

/** É um defeito: pelo tipo do card ou pelas palavras. */
export function looksLikeBug(type: string, text: string): boolean {
  if (/\b(bug|defeito|defect|issue|incidente)\b/i.test(type)) return true;
  if (type && !/^\s*$/.test(type) && cardLevel(type) !== 1) return false;
  const plainText = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  return /\b(erro|bug|quebr|nao funciona|parou|falha|falhando|exception|excecao|500|timeout|travad|nao carrega|nao abre|sumiu)\b/.test(plainText);
}

/** A consulta do Datadog com as palavras: só erros, com cada palavra entre aspas. */
export function datadogQuery(words: readonly string[], env?: string): string {
  return ['status:error', ...(env ? [`env:${env}`] : []), `(${words.slice(0, 3).map((word) => `"${word.replace(/"/g, '')}"`).join(' OR ')})`].join(' ');
}

/** O filtro do CloudWatch: ERROR e uma das palavras ("?a ?b" quer dizer qualquer uma delas). */
export function cloudwatchPattern(words: readonly string[]): string {
  return words
    .slice(0, 3)
    .map((word) => `?"${word.replace(/"/g, '')}"`)
    .join(' ');
}

/* ------------------------------------------------------------- horas */

/** Quanto as parecidas levaram, e o par de cima da ponta alta com um pouco de folga. */
export function hoursHint(similar: ReadonlyArray<{ title: string; hours: number }>): HoursHint | undefined {
  if (similar.length < 2) return undefined;
  const range = rangeOf(similar.map((each) => each.hours));
  if (!range) return undefined;
  const low = Math.max(1, Math.round(range.low));
  const high = Math.max(low, Math.round(range.high));
  return { low, high, suggest: snapHours(high * 1.2), titles: similar.slice(0, 3).map((each) => each.title), count: similar.length };
}

/* ---------------------------------------- o que vai para a descrição */

/** O que a busca achou, uma linha por coisa, para a pessoa escolher o que vai na descrição do card. */
export interface FoundLine {
  key: string;
  kind: 'code' | 'table' | 'log' | 'release' | 'similar';
  text: string;
}

/** As linhas que a busca rende: as que a pessoa marca vão em "O que o agente achou". */
export function foundLines(research: CardResearch): FoundLine[] {
  const lines: FoundLine[] = [];
  for (const file of research.code?.files ?? []) {
    lines.push({ key: `code:${file.repository}:${file.path}`, kind: 'code', text: `Onde mexer: ${file.repository}/${file.path}${file.why ? ` (${file.why})` : ''}` });
  }
  if (research.code?.risk) lines.push({ key: 'code:risk', kind: 'code', text: `Risco: ${research.code.risk}` });
  for (const table of research.tables) {
    const rows = table.rows !== undefined ? `, cerca de ${table.rows.toLocaleString('pt-BR')} linhas` : '';
    lines.push({
      key: `table:${table.databaseId}:${table.table}`,
      kind: 'table',
      text: `Banco ${table.database}: tabela ${table.table}${table.columns.length ? ` (${table.columns.slice(0, 8).join(', ')})` : ''}${rows}`,
    });
  }
  for (const log of research.logs) {
    const sample = log.samples[0] ? `: ${log.samples[0].slice(0, 160)}` : '';
    lines.push({ key: `log:${log.source}:${log.where}`, kind: 'log', text: `Erro em produção (${log.source === 'datadog' ? 'Datadog' : 'CloudWatch'}): ${log.count}${log.more ? '+' : ''} vezes desde ${log.since.slice(0, 10).split('-').reverse().join('/')}${sample}` });
  }
  if (research.release) lines.push({ key: `release:${research.release.id}`, kind: 'release', text: `Última Subida do sistema: ${research.release.name} (${research.release.at.slice(0, 10).split('-').reverse().join('/')})` });
  for (const card of research.similar.filter((each) => each.from === 'azure' && each.id > 0)) {
    lines.push({ key: `similar:${card.id}`, kind: 'similar', text: `Parecido com #${card.id} ${card.title} (${card.state || card.type})` });
  }
  return lines;
}

/** As linhas que vão no card sem a pessoa precisar marcar: onde mexer, banco e erro (os parecidos ela escolhe). */
export function foundByDefault(lines: readonly FoundLine[]): string[] {
  return lines.filter((line) => line.kind !== 'similar').map((line) => line.key);
}

/** Uma busca sem nada, com cada lugar no estado dado. */
export function emptyResearch(at: string, state: ResearchState = 'off'): CardResearch {
  return { at, similar: [], repeated: [], tables: [], logs: [], states: Object.fromEntries(RESEARCH_SOURCES.map((source) => [source, state])) as CardResearch['states'] };
}
