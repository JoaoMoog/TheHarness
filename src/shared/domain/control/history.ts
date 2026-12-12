import type { Snapshot } from '../snapshot';
import type { AuditEntry, Release, Task } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { plainWords } from '../tasks/naming';
import { redactSecrets } from '../../kernel/redact';
import { startOfDay } from '../../kernel/time';
import { t } from '../../presentation/textos';

/**
 * "Pergunte ao histórico": perguntas em português sobre o passado, no Ctrl K
 * ("quando mexemos no cálculo de juros?", "o que subiu na quinta?", "quem
 * aprovou o #4521?"). O app junta o que ele já guarda (a auditoria das
 * subidas, as Subidas e os commits delas, as tarefas e o histórico de cada
 * uma, o que o Maestro fez, os pull requests para revisar e o Cérebro) em
 * fatos de uma frase, acha os que têm a ver com a pergunta, e a IA responde só
 * com eles, dizendo de quais tirou. Sem IA, a resposta é a lista dos fatos.
 */

/** De onde o fato veio: diz o ícone e para onde o link leva. */
export type HistoryFactKind = 'audit' | 'release' | 'task' | 'history' | 'done' | 'review' | 'note';

/** Um fato do passado, numa frase, com quando e onde ver. */
export interface HistoryFact {
  id: string;
  kind: HistoryFactKind;
  at: string;
  text: string;
  taskId?: string;
  releaseId?: string;
  url?: string;
}

/** A resposta a uma pergunta: o texto (da IA) e os fatos de onde ela saiu, ou só os fatos achados. */
export interface HistoryAnswer {
  question: string;
  /** A resposta em português, quando a IA respondeu. */
  answer?: string;
  by: 'ai' | 'search';
  /** Os fatos que sustentam a resposta (ou os mais parecidos com a pergunta, sem IA), os mais novos primeiro. */
  sources: HistoryFact[];
  /** O período que a pergunta citou ("na quinta"), como a tela mostra. */
  period?: { from: string; to: string };
  credits?: number;
  model?: string;
}

/* -------------------------------------------------- é uma pergunta? */

const ASKING_START = ['quando', 'quem', 'qual', 'quais', 'onde', 'como', 'quanto', 'quantos', 'quantas', 'teve', 'houve'];

/** O texto do Ctrl K tem cara de pergunta: termina com "?" ou começa com quando, quem, o que, qual… */
export function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim();
  const words = plainWords(trimmed);
  if (words.length < 2) return false;
  if (trimmed.endsWith('?')) return true;
  const [first, second] = words;
  if (ASKING_START.includes(first!)) return words.length >= 3;
  return (first === 'o' && second === 'que') || (first === 'por' && second === 'que') || first === 'porque';
}

/* -------------------------------------------------- os fatos */

const ref = (task: { cardId?: number; title: string }): string => (task.cardId === undefined ? `"${task.title}"` : `#${task.cardId} ${task.title}`);
const short = (text: string, max: number): string => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/** Quantas linhas do histórico de cada tarefa viram fatos: as mais novas. */
const HISTORY_PER_TASK = 40;
/** Quantos fatos o app olha, no máximo: os mais novos. */
const MAX_FACTS = 4000;

function auditFact(entry: AuditEntry, environment: (id: AuditEntry['environment']) => string): HistoryFact {
  const h = t.people.history.fact;
  const tasks = entry.tasks.map(ref).join(', ');
  const approvals = (entry.approvals ?? []).map((approval) => h.approval(approval.by, approval.kind)).join('; ');
  const url = entry.links?.[0]?.url;
  return {
    id: `audit:${entry.id}`,
    kind: 'audit',
    at: entry.at,
    text: h.audit({
      where: environment(entry.environment),
      status: entry.status,
      tasks,
      ...(entry.release ? { release: entry.release } : {}),
      ...(entry.by ? { by: entry.by } : {}),
      ...(approvals ? { approvals } : {}),
      ...(entry.problem ? { problem: short(entry.problem, 160) } : {}),
    }),
    ...(entry.tasks.length === 1 ? { taskId: entry.tasks[0]!.id } : {}),
    ...(url ? { url } : {}),
  };
}

function releaseFact(release: Release, tasks: ReadonlyMap<string, Task>): HistoryFact {
  const titles = release.taskIds.map((id) => tasks.get(id)).flatMap((task) => (task ? [ref(task)] : []));
  const commits = release.branches.flatMap((branch) => branch.picked.flatMap((picked) => picked.commits.map((commit) => `${branch.repository}: ${commit.subject}`)));
  return {
    id: `release:${release.id}`,
    kind: 'release',
    at: release.updatedAt ?? release.scheduledFor ?? release.createdAt,
    text: t.people.history.fact.release({
      name: release.name,
      status: release.status,
      ...(release.scheduledFor ? { scheduledFor: release.scheduledFor } : {}),
      tasks: titles.join(', '),
      commits: short(commits.slice(0, 30).join('; '), 1200),
    }),
    releaseId: release.id,
  };
}

/** Tudo o que o app guarda do passado, em fatos de uma frase, os mais novos primeiro. */
export function historyFacts(
  snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'audit' | 'doneForYou' | 'reviewRequests' | 'brain' | 'systems'>,
  environment: (id: AuditEntry['environment']) => string,
): HistoryFact[] {
  const h = t.people.history.fact;
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const facts: HistoryFact[] = [];
  for (const entry of snapshot.audit ?? []) facts.push(auditFact(entry, environment));
  for (const release of snapshot.releases ?? []) facts.push(releaseFact(release, tasks));
  for (const task of snapshot.tasks) {
    const system = snapshot.systems.find((each) => each.id === task.systemId)?.name;
    facts.push({
      id: `task:${task.id}`,
      kind: 'task',
      at: task.origin?.createdAt ?? task.card?.arrivedAt ?? task.lastActivityAt,
      text: h.task({
        ref: ref(task),
        ...(system ? { system } : {}),
        ...(task.requestedBy ? { who: task.requestedBy } : {}),
        stage: task.stage,
        summary: short(task.summary, 240),
        ...(task.card?.type ? { type: task.card.type } : {}),
      }),
      taskId: task.id,
      ...(task.card?.url ? { url: task.card.url } : {}),
    });
    task.history.slice(0, HISTORY_PER_TASK).forEach((line, index) => {
      facts.push({ id: `history:${task.id}:${index}`, kind: 'history', at: line.at, text: `${ref(task)}: ${short(line.text, 300)}`, taskId: task.id });
    });
  }
  for (const done of snapshot.doneForYou ?? []) {
    facts.push({ id: `done:${done.id}`, kind: 'done', at: done.at, text: h.done(short(done.text, 300), done.taskTitle), ...(done.taskId ? { taskId: done.taskId } : {}), ...(done.url ? { url: done.url } : {}) });
  }
  for (const review of snapshot.reviewRequests ?? []) {
    facts.push({ id: `review:${review.id}`, kind: 'review', at: review.createdAt, text: h.review(review.pullRequestId, review.repository, review.title, review.author, review.vote), url: review.url });
  }
  for (const note of snapshot.brain ?? []) {
    if (note.status !== 'active') continue;
    facts.push({ id: `note:${note.id}`, kind: 'note', at: note.updatedAt, text: h.note(short(note.text, 400)) });
  }
  return facts
    .filter((fact) => Number.isFinite(Date.parse(fact.at)))
    .map((fact) => ({ ...fact, text: redactSecrets(fact.text) }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_FACTS);
}

/* -------------------------------------------------- o período da pergunta */

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const MONTH_WORDS = new Set(['mes']);

/** Um dia inteiro, do começo ao fim. */
function wholeDay(day: Date): { from: Date; to: Date } {
  const from = startOfDay(day);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  to.setMilliseconds(-1);
  return { from, to };
}

/**
 * O período que a pergunta cita: "hoje", "ontem", "na quinta" (a última
 * quinta, que pode ser hoje), "semana passada", "esta semana", "mês passado",
 * "este mês" ou uma data ("04/12"). Sem nada disso, nenhum.
 */
export function questionPeriod(question: string, now: Date): { from: Date; to: Date } | undefined {
  const words = plainWords(question);
  const text = ` ${words.join(' ')} `;
  if (text.includes(' anteontem ')) return wholeDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2));
  if (text.includes(' ontem ')) return wholeDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  if (text.includes(' hoje ')) return wholeDay(now);
  const monday = startOfDay(now);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  if (/ semana passada | ultima semana /.test(text)) {
    const from = new Date(monday);
    from.setDate(from.getDate() - 7);
    const to = new Date(monday);
    to.setMilliseconds(-1);
    return { from, to };
  }
  if (/ (esta|essa|nesta|nessa) semana /.test(text)) return { from: monday, to: now };
  if (/ mes passado /.test(text)) {
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth(), 1);
    to.setMilliseconds(-1);
    return { from, to };
  }
  if (/ (este|esse|neste|nesse) mes /.test(text)) return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
  const date = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(question);
  if (date) {
    const year = date[3] ? (date[3].length === 2 ? 2000 + Number(date[3]) : Number(date[3])) : now.getFullYear();
    const day = new Date(year, Number(date[2]) - 1, Number(date[1]));
    // Sem ano, uma data que ainda não chegou é do ano passado: a pergunta é sobre o passado.
    if (!date[3] && day.getTime() > now.getTime()) day.setFullYear(year - 1);
    if (day.getDate() === Number(date[1])) return wholeDay(day);
  }
  const weekday = WEEKDAYS.findIndex((name) => words.includes(name));
  if (weekday !== -1) {
    const day = startOfDay(now);
    day.setDate(day.getDate() - ((day.getDay() - weekday + 7) % 7));
    return wholeDay(day);
  }
  return undefined;
}

/* -------------------------------------------------- os fatos que têm a ver */

/** Palavras que não ajudam a achar nada: perguntas, artigos e as do período. */
const IGNORE = new Set([
  ...ASKING_START, 'o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'que', 'por', 'porque', 'pra', 'para', 'com', 'e', 'ou',
  'foi', 'era', 'ser', 'esta', 'essa', 'este', 'esse', 'nesta', 'nessa', 'neste', 'nesse', 'ultima', 'ultimo', 'passada', 'passado', 'semana', 'hoje', 'ontem', 'anteontem', 'feira',
  'nos', 'eu', 'me', 'meu', 'minha', 'ja', 'se', 'sobre', 'ao', 'aos', ...WEEKDAYS, ...MONTH_WORDS,
]);

/** O começo da palavra: "mexemos" e "mexeu" se acham, "juros" e "juro" também. */
const stem = (word: string): string => (/^\d+$/.test(word) ? word : word.slice(0, Math.max(4, Math.min(word.length, 6))));

/** Verbos que dizem que tipo de fato a pergunta quer. */
const WANTS: Array<{ words: RegExp; kinds: HistoryFactKind[] }> = [
  { words: /^(subi|subiu|subimos|subir|subida|produc|deploy|publica|liber)/, kinds: ['release', 'audit'] },
  { words: /^(aprov|recus|vot|revis)/, kinds: ['audit', 'review'] },
  { words: /^(pedi|pediu|pedido|solicit)/, kinds: ['task'] },
];

export interface RankedFacts {
  facts: HistoryFact[];
  period?: { from: Date; to: Date };
}

/** Quantos fatos vão para a IA. */
export const HISTORY_FACTS_FOR_AI = 40;

/**
 * Os fatos que têm a ver com a pergunta, os mais parecidos primeiro: as
 * palavras dela (pelo começo de cada uma, e o número de um card exato), o tipo
 * de fato que o verbo pede, e o período, quando ela cita um.
 */
export function rankFacts(facts: readonly HistoryFact[], question: string, now: Date, limit = HISTORY_FACTS_FOR_AI): RankedFacts {
  const period = questionPeriod(question, now);
  const words = plainWords(question).filter((word) => !IGNORE.has(word) && word.length > 1);
  // Os verbos que dizem o tipo de fato ("subiu", "aprovou") valem pelo tipo, não como palavra a achar.
  const stems = [...new Set(words.filter((word) => !WANTS.some((want) => want.words.test(word))).map(stem))];
  const numbers = [...question.matchAll(/#?(\d{3,})/g)].map((match) => match[1]!);
  const wanted = new Set(WANTS.filter((want) => words.some((word) => want.words.test(word))).flatMap((want) => want.kinds));
  const inPeriod = (fact: HistoryFact): boolean => !period || (Date.parse(fact.at) >= period.from.getTime() && Date.parse(fact.at) <= period.to.getTime());
  const scored = facts.flatMap((fact) => {
    if (!inPeriod(fact)) return [];
    const factWords = new Set(plainWords(fact.text).map(stem));
    let score = 0;
    for (const each of stems) if (factWords.has(each)) score += 2;
    for (const number of numbers) if (fact.text.includes(`#${number}`) || fact.text.includes(`!${number}`) || fact.text.includes(` ${number}`)) score += 6;
    if (wanted.has(fact.kind)) score += 1;
    // Sem palavras que achem algo, vale o período (e o tipo de fato que o verbo pediu).
    const meaningful = stems.length > 0 || numbers.length > 0 ? score > (wanted.has(fact.kind) ? 1 : 0) : period !== undefined && (wanted.size === 0 || wanted.has(fact.kind));
    return meaningful ? [{ fact, score }] : [];
  });
  scored.sort((a, b) => b.score - a.score || b.fact.at.localeCompare(a.fact.at));
  return { facts: scored.slice(0, limit).map((each) => each.fact), ...(period ? { period } : {}) };
}

/* -------------------------------------------------- a resposta da IA */

/** A resposta da IA, conferida: um texto, e só fontes que estavam entre os fatos mandados. */
export function readHistoryAnswer(raw: unknown, facts: readonly HistoryFact[]): { answer: string; sources: HistoryFact[] } | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const text = redactSecrets(cleanText(answer['answer'], 1200));
  if (!text) return null;
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const ids = Array.isArray(answer['sources']) ? answer['sources'].filter((id): id is string => typeof id === 'string') : [];
  const sources = [...new Set(ids)].flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).sort((a, b) => b.at.localeCompare(a.at));
  return { answer: text, sources };
}

/** O período como dias locais ("2026-12-04"), para a tela. */
export function periodDays(period: { from: Date; to: Date }): { from: string; to: string } {
  const day = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return { from: day(period.from), to: day(period.to) };
}
