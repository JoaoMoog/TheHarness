import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { answerRead } from '../mcp/read-tools';
import { historyFacts, rankFacts } from '../control/history';
import { forApproval } from '../control/room';
import { costDashboard } from '../costs/dashboard';
import { dollarsOf } from '../tasks/cost';
import { plainWords } from '../tasks/naming';
import { RELEASE_ACTIVE } from '../delivery/release';
import { cleanText, jsonIn } from '../checkin/answers';
import { readChatIdeas } from './remember';
import type { ChatIdea } from './remember';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { usd } from '../../presentation/textos-costs';
import type { ChatCardRef, ChatContext, ChatFact, ChatReply } from './model';

/**
 * Os fatos que o chat usa para responder: o que está na tela, o assunto
 * escolhido, as tarefas, as Subidas, as pipelines que falharam, os erros em
 * produção, os custos, as conexões, o que espera aprovação, o histórico, o
 * Cérebro e a ajuda do próprio app. Cada um numa frase, com de onde veio. Os
 * mais parecidos com a pergunta vão para a IA (ou viram a resposta, sem IA).
 * As mesmas quatro leituras que o Maestro dá ao VS Code (`domain/mcp/read-tools`)
 * entram aqui: o que melhora num lado melhora no outro.
 */

/** Quantos fatos vão para a IA: poucos, para a conversa sair barata. */
export const CHAT_FACTS_FOR_AI = 30;

const f = t.chat.fact;

const short = (text: string, max: number): string => {
  // Os textos das ferramentas de leitura vêm em Markdown: os títulos (#) e negritos (**) saem.
  const one = text.replace(/(^|\s)#{1,6}\s/g, '$1').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

const refOf = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? `"${task.title}"` : `#${task.cardId} ${task.title}`);

/** Palavras que não ajudam a achar nada. */
const IGNORE = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'que', 'e', 'eu', 'me', 'meu', 'minha', 'por', 'para', 'pra', 'com', 'qual', 'quais', 'como', 'onde', 'quando', 'quem', 'esta', 'isso', 'isto', 'tem', 'ha', 'ja', 'se', 'ao']);
const stem = (word: string): string => (/^\d+$/.test(word) ? word : word.slice(0, Math.max(4, Math.min(word.length, 6))));

/** O que a pergunta pede, pelo tipo de fato. */
const WANTS: ReadonlyArray<{ words: RegExp; kinds: ChatFact['kind'][] }> = [
  { words: /\b(sobe|subir|subida|subidas|producao|deploy|hoje a noite|agendad)/, kinds: ['release', 'incident'] },
  { words: /\b(pipeline|build|falhou|quebrou|falha)/, kinds: ['pipeline'] },
  { words: /\b(erro|erros|alarme|incidente|caiu|lento|piorou)/, kinds: ['incident'] },
  { words: /\b(gast|custo|custa|credito|orcamento|dolar)/, kinds: ['costs'] },
  { words: /\b(parad|falta|tarefa|card|fazer|comeco|comecar|prazo|atrasad)/, kinds: ['task', 'approval'] },
  { words: /\b(conect|conexao|teams|datadog|azure|copilot|aws|amarel|vermelh)/, kinds: ['connection'] },
  { words: /\b(o que e|o que significa|significa|quer dizer|para que serve|serve)/, kinds: ['help'] },
  { words: /\b(aprov|esperando|espera)/, kinds: ['approval', 'task'] },
  { words: /\b(quando|ontem|semana|mexemos|aconteceu|historico|antes)/, kinds: ['history'] },
  { words: /\b(como funciona|regra|calculo|onde fica|codigo)/, kinds: ['note'] },
];

/** O que a tela mostra agora, em poucas frases. */
function screenFacts(snapshot: Snapshot, context: ChatContext, now: Date): ChatFact[] {
  const out: ChatFact[] = [];
  const label = t.chat.screen[context.screen];
  if (context.screen === 'task' && context.taskRef) {
    const read = answerRead(snapshot, 'ver_tarefa', { tarefa: context.taskRef });
    const task = snapshot.tasks.find((each) => String(each.cardId ?? each.id) === context.taskRef || each.id === context.taskRef);
    if (read && !read.isError) out.push({ id: 'screen', kind: 'screen', text: short(read.text, 1800), source: label, ...(task ? { ref: { kind: 'task', taskId: task.id } } : {}) });
    return out;
  }
  if (context.screen === 'promotions') {
    const read = answerRead(snapshot, 'o_que_sobe', {});
    if (read) out.push({ id: 'screen', kind: 'screen', text: short(read.text, 1200), source: label });
    return out;
  }
  const open = snapshot.tasks.filter((task) => task.stage !== 'done');
  const doing = open.filter((task) => task.stage === 'doing').length;
  const waiting = forApproval(snapshot, now, null).length;
  out.push({ id: 'screen', kind: 'screen', text: f.screen(label, open.length, doing, waiting), source: label });
  return out;
}

function taskFacts(snapshot: Snapshot): ChatFact[] {
  return snapshot.tasks
    .filter((task) => task.stage !== 'done')
    .map((task) => {
      const system = snapshot.systems.find((each) => each.id === task.systemId)?.name;
      const due = task.dueOn ? f.due(task.dueOn) : '';
      return {
        id: `task:${task.id}`,
        kind: 'task' as const,
        text: f.task(refOf(task), t.stage[task.stage], system, due, task.lastActivityAt.slice(0, 10)),
        source: task.cardId === undefined ? short(task.title, 40) : `#${task.cardId}`,
        ref: { kind: 'task', taskId: task.id } as ChatCardRef,
        at: task.lastActivityAt,
      };
    });
}

function releaseFacts(snapshot: Snapshot): ChatFact[] {
  return snapshot.releases.slice(0, 15).map((release) => {
    const tasks = release.taskIds.map((id) => snapshot.tasks.find((task) => task.id === id)).flatMap((task) => (task ? [refOf(task)] : []));
    const active = RELEASE_ACTIVE.includes(release.status);
    return {
      id: `release:${release.id}`,
      kind: 'release' as const,
      text: f.release(release.name, t.chat.releaseStatus[release.status] ?? release.status, release.scheduledFor, tasks.join(', '), active, release.problem ? short(release.problem, 200) : undefined),
      source: t.chat.sources.release(release.name),
      ref: { kind: 'release', releaseId: release.id } as ChatCardRef,
      at: release.updatedAt ?? release.scheduledFor ?? release.createdAt,
    };
  });
}

function pipelineFacts(snapshot: Snapshot): ChatFact[] {
  const out: ChatFact[] = [];
  for (const pipeline of snapshot.pipelines) {
    const runs = snapshot.runs.filter((run) => run.pipelineId === pipeline.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const last = runs[0];
    if (!last) continue;
    const failure = last.failure?.status === 'done' ? [last.failure.summary, last.failure.suggestion].filter(Boolean).join(' ') : undefined;
    const task = last.taskId ? snapshot.tasks.find((each) => each.id === last.taskId) : undefined;
    out.push({
      id: `pipeline:${pipeline.id}`,
      kind: 'pipeline',
      text: f.pipeline(pipeline.name, t.chat.runStatus[last.status] ?? last.status, last.startedAt, last.branch, task ? refOf(task) : undefined, failure ? short(failure, 400) : undefined),
      source: t.chat.sources.pipeline(pipeline.name),
      ref: { kind: 'pipeline', pipelineId: pipeline.id, runId: last.id },
      at: last.startedAt,
    });
  }
  return out;
}

function incidentFacts(snapshot: Snapshot): ChatFact[] {
  return (snapshot.incidents ?? []).slice(0, 12).map((incident) => {
    const errors = incident.logs.reduce((sum, log) => sum + log.count, 0);
    return {
      id: `incident:${incident.id}`,
      kind: 'incident' as const,
      text: f.incident(incident.alarm, incident.since, incident.clearedAt, errors, incident.cause?.release, incident.reason ? short(incident.reason, 200) : undefined, incident.taskId !== undefined),
      source: t.chat.sources.incident(incident.alarm),
      ref: { kind: 'incident', incidentId: incident.id } as ChatCardRef,
      at: incident.detectedAt,
    };
  });
}

function costFacts(snapshot: Snapshot, now: Date): ChatFact[] {
  if (!snapshot.spendLog || snapshot.spendLog.length === 0) return [];
  const month = costDashboard(snapshot, 'month', now);
  const today = snapshot.spendLog.find((day) => day.day === now.toISOString().slice(0, 10))?.credits ?? 0;
  const weekStart = new Date(now.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  const week = snapshot.spendLog.filter((day) => day.day >= weekStart).reduce((sum, day) => sum + day.credits, 0);
  const top = month.byArea[0];
  return [
    {
      id: 'costs',
      kind: 'costs',
      text: f.costs(usd(dollarsOf(today)), usd(dollarsOf(week)), usd(month.total), month.forecast !== undefined ? usd(month.forecast) : undefined, month.budget ? usd(month.budget.limit) : undefined, top ? t.costs.area[top.key] : undefined),
      source: t.chat.sources.costs,
      ref: { kind: 'costs' },
    },
  ];
}

function connectionFacts(snapshot: Snapshot): ChatFact[] {
  return snapshot.connections.map((connection) => ({
    id: `connection:${connection.id}`,
    kind: 'connection' as const,
    text: f.connection(t.chat.connectionName[connection.id] ?? connection.id, t.chat.connectionStatus[connection.status] ?? connection.status, connection.problem?.detail ? short(redactSecrets(connection.problem.detail), 160) : undefined),
    source: t.chat.sources.connections,
    ref: { kind: 'connections' } as ChatCardRef,
  }));
}

function approvalFacts(snapshot: Snapshot, now: Date): ChatFact[] {
  const waiting = forApproval(snapshot, now, null);
  if (waiting.length === 0) return [];
  const kinds = [...new Set(waiting.map((item) => t.chat.approvalKind[item.kind.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())] ?? item.kind))].slice(0, 6);
  return [{ id: 'approvals', kind: 'approval', text: f.approvals(waiting.length, kinds.join(', ')), source: t.chat.sources.approvals }];
}

function helpFacts(): ChatFact[] {
  const topics = Object.entries(t.help.topics).map(([id, topic]) => ({
    id: `help:${id}`,
    kind: 'help' as const,
    text: `${topic.title}: ${topic.what} ${topic.todo}`,
    source: t.chat.sources.help(topic.title),
  }));
  const terms = Object.entries(t.help.glossary.terms).map(([id, entry]) => ({
    id: `term:${id}`,
    kind: 'help' as const,
    text: `${entry.term}: ${entry.meaning}`,
    source: t.chat.sources.glossary(entry.term),
  }));
  return [...terms, ...topics];
}

function noteFacts(snapshot: Snapshot, question: string): ChatFact[] {
  const read = answerRead(snapshot, 'buscar_no_cerebro', { texto: question.slice(0, 200) });
  if (!read || read.isError || !read.text.trim()) return [];
  return [{ id: 'brain', kind: 'note', text: short(read.text, 1500), source: t.chat.sources.brain }];
}

/** As tarefas que a pergunta cita pelo número: o que falta em cada uma, inteiro. */
function citedTaskFacts(snapshot: Snapshot, question: string): ChatFact[] {
  const cards = [...new Set([...question.matchAll(/#\s?(\d{2,})|\b(\d{3,})\b/g)].map((match) => match[1] ?? match[2]!))];
  return cards.flatMap((card) => {
    const read = answerRead(snapshot, 'ver_tarefa', { tarefa: card });
    const task = snapshot.tasks.find((each) => String(each.cardId) === card);
    if (!read || read.isError || !task) return [];
    return [{ id: `card:${card}`, kind: 'task' as const, text: short(read.text, 1500), source: `#${card}`, ref: { kind: 'task', taskId: task.id } as ChatCardRef }];
  });
}

/** Quanto um fato tem a ver com a pergunta: as palavras dela, o tipo que ela pede e a tela de agora. */
function score(fact: ChatFact, stems: readonly string[], numbers: readonly string[], wanted: ReadonlySet<ChatFact['kind']>): number {
  const words = plainWords(fact.text);
  let points = 0;
  for (const want of stems) if (words.some((word) => word.startsWith(want))) points += 2;
  for (const number of numbers) if (fact.text.includes(number)) points += 6;
  if (wanted.has(fact.kind)) points += 3;
  return points;
}

/** Os fatos para a pergunta, os que mais têm a ver primeiro. A tela e o assunto vão sempre. */
export function chatFacts(snapshot: Snapshot, context: ChatContext, question: string, now: Date, limit = CHAT_FACTS_FOR_AI): ChatFact[] {
  const asked = ` ${plainWords(question).join(' ')} `;
  const words = plainWords(question).filter((word) => !IGNORE.has(word) && word.length > 1);
  const stems = [...new Set(words.map(stem))];
  const numbers = [...question.matchAll(/#?(\d{3,})/g)].map((match) => match[1]!);
  const wanted = new Set(WANTS.filter((want) => want.words.test(asked)).flatMap((want) => want.kinds));

  const fixed: ChatFact[] = [];
  if (context.subject) {
    fixed.push({ id: 'subject', kind: 'subject', text: context.subject.detail ? `${context.subject.label}: ${short(context.subject.detail, 1500)}` : context.subject.label, source: context.subject.label });
    // Uma tarefa escolhida no botão direito: o que o app sabe dela vai junto.
    const subjectTask = context.subject.kind === 'task' ? snapshot.tasks.find((task) => task.id === context.subject?.id) : undefined;
    const read = subjectTask ? answerRead(snapshot, 'ver_tarefa', { tarefa: String(subjectTask.cardId ?? subjectTask.id) }) : null;
    if (subjectTask && read && !read.isError) fixed.push({ id: `card:${subjectTask.cardId ?? subjectTask.id}`, kind: 'task', text: short(read.text, 1500), source: subjectTask.cardId ? `#${subjectTask.cardId}` : subjectTask.title, ref: { kind: 'task', taskId: subjectTask.id } });
  }
  fixed.push(...screenFacts(snapshot, context, now), ...citedTaskFacts(snapshot, question));

  const history = rankFacts(historyFacts(snapshot, (id) => t.environment[id]), question, now, 12).facts.map(
    (fact): ChatFact => ({
      id: `history:${fact.id}`,
      kind: 'history',
      text: fact.text,
      source: t.chat.sources.history,
      at: fact.at,
      ...(fact.taskId ? { ref: { kind: 'task', taskId: fact.taskId } as ChatCardRef } : fact.releaseId ? { ref: { kind: 'release', releaseId: fact.releaseId } as ChatCardRef } : {}),
    }),
  );

  const pool: ChatFact[] = [
    ...taskFacts(snapshot),
    ...releaseFacts(snapshot),
    ...pipelineFacts(snapshot),
    ...incidentFacts(snapshot),
    ...costFacts(snapshot, now),
    ...connectionFacts(snapshot),
    ...approvalFacts(snapshot, now),
    ...noteFacts(snapshot, question),
    ...helpFacts(),
  ];
  const ranked = pool
    .map((fact, index) => ({ fact, index, points: score(fact, stems, numbers, wanted) }))
    .filter((each) => each.points > 0)
    .sort((a, b) => b.points - a.points || a.index - b.index)
    .map((each) => each.fact);
  const seen = new Set<string>();
  const out: ChatFact[] = [];
  for (const fact of [...fixed, ...ranked.slice(0, Math.max(0, limit - fixed.length - Math.min(history.length, 8))), ...history.slice(0, 8)]) {
    if (seen.has(fact.id)) continue;
    seen.add(fact.id);
    out.push(fact);
  }
  return out.slice(0, limit);
}

/* -------------------------------------------------------------- a resposta */

/** As fontes e os cartões de uma resposta, a partir dos fatos que ela usou. */
export function sourcesOf(used: readonly ChatFact[]): Pick<ChatReply, 'sources' | 'cards'> {
  const sources = used
    .filter((fact) => fact.kind !== 'screen' || used.length === 1)
    .map((fact) => ({ id: fact.id, label: fact.source, ...(fact.ref ? { ref: fact.ref } : {}) }))
    .filter((source, index, all) => all.findIndex((other) => other.label === source.label) === index)
    .slice(0, 5);
  const cards: ChatCardRef[] = [];
  for (const fact of used) {
    if (!fact.ref || fact.ref.kind === 'connections' || cards.some((card) => JSON.stringify(card) === JSON.stringify(fact.ref))) continue;
    cards.push(fact.ref);
    if (cards.length === 3) break;
  }
  return { sources, cards };
}

/** O que a IA respondeu, conferido: o texto e os fatos de onde saiu. `null` quando não veio uma resposta. */
export function readChatAnswer(
  raw: unknown,
  facts: readonly ChatFact[],
  systems: readonly string[] = [],
): { text: string; used: ChatFact[]; show: ChatFact[]; remember: ChatIdea[] } | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return null;
  const record = answer as Record<string, unknown>;
  const text = redactSecrets(cleanText(record['answer'], 1500));
  if (!text) return null;
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const ids = (key: string): ChatFact[] =>
    (Array.isArray(record[key]) ? record[key] : []).flatMap((id) => (typeof id === 'string' && byId.has(id) ? [byId.get(id)!] : [])).filter((fact, index, all) => all.indexOf(fact) === index);
  return { text, used: ids('sources').slice(0, 6), show: ids('show').slice(0, 3), remember: readChatIdeas(record['remember'], systems) };
}

/** A resposta sem IA: os fatos que mais têm a ver, em poucas linhas, e onde ver mais. */
export function plainChatAnswer(facts: readonly ChatFact[], why: NonNullable<ChatReply['noAi']>): Pick<ChatReply, 'text' | 'sources' | 'cards'> {
  const useful = facts.filter((fact) => fact.kind !== 'screen' || facts.length === 1).slice(0, 3);
  if (useful.length === 0) return { text: t.chat.noFacts, sources: [], cards: [] };
  const text = [t.chat.plainIntro[why], ...useful.map((fact) => `• ${short(fact.text, 260)}`)].join('\n');
  return { text, ...sourcesOf(useful) };
}
