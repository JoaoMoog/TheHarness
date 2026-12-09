import type { CardChangeAi, CardSaid, Task } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * "O card mudou": quando alguém mexe no card no Azure (o PO troca um critério,
 * o prazo muda, o QA reabre), o app guarda o que o card dizia quando a pessoa
 * viu da última vez e mostra a diferença até ela dizer "Entendi". Uma mudança
 * que o próprio app fez (mover o card, escrever um critério) não conta: ela já
 * atualiza a revisão guardada, então a leitura seguinte não a vê como nova.
 */

/** O que mudou num card, campo por campo. */
export interface CardDiff {
  title?: { from: string; to: string };
  /** A descrição mudou: o texto de antes, para comparar. */
  summary?: { from: string; to: string };
  added: string[];
  removed: string[];
  dueOn?: { from?: string; to?: string };
  priority?: { from: 1 | 2 | 3; to: 1 | 2 | 3 };
  state?: { from: string; to: string };
}

export type CardField = 'title' | 'summary' | 'acceptance' | 'dueOn' | 'priority' | 'state';

/** O que o card de uma tarefa diz agora. */
export function cardSaidOf(task: Task): CardSaid {
  return {
    title: task.title,
    summary: task.summary,
    acceptance: [...task.acceptance],
    priority: task.priority,
    ...(task.dueOn ? { dueOn: task.dueOn } : {}),
    ...(task.card?.state ? { state: task.card.state } : {}),
  };
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** A diferença entre o que a pessoa viu e o que o card diz agora; `null` quando, no fim, nada mudou. */
export function cardDiff(before: CardSaid, now: CardSaid): CardDiff | null {
  const was = new Set(before.acceptance.map((line) => line.trim()));
  const is = new Set(now.acceptance.map((line) => line.trim()));
  const diff: CardDiff = {
    added: now.acceptance.filter((line) => !was.has(line.trim())),
    removed: before.acceptance.filter((line) => !is.has(line.trim())),
  };
  if (!same(before.title, now.title)) diff.title = { from: before.title, to: now.title };
  if (!same(before.summary, now.summary)) diff.summary = { from: before.summary, to: now.summary };
  if ((before.dueOn ?? '') !== (now.dueOn ?? '')) diff.dueOn = { ...(before.dueOn ? { from: before.dueOn } : {}), ...(now.dueOn ? { to: now.dueOn } : {}) };
  if (before.priority !== now.priority) diff.priority = { from: before.priority, to: now.priority };
  if (before.state && now.state && before.state !== now.state) diff.state = { from: before.state, to: now.state };
  return fieldsOf(diff).length > 0 ? diff : null;
}

/** Os campos que mudaram, na ordem em que a tela os mostra. */
export function fieldsOf(diff: CardDiff): CardField[] {
  const fields: CardField[] = [];
  if (diff.title) fields.push('title');
  if (diff.summary) fields.push('summary');
  if (diff.added.length > 0 || diff.removed.length > 0) fields.push('acceptance');
  if (diff.dueOn) fields.push('dueOn');
  if (diff.priority) fields.push('priority');
  if (diff.state) fields.push('state');
  return fields;
}

/** O que mudou no card da tarefa desde que a pessoa viu; `null` sem mudança por ver. */
export function cardChangeOf(task: Task): CardDiff | null {
  return task.cardChange ? cardDiff(task.cardChange.before, cardSaidOf(task)) : null;
}

/** Só o texto pede uma explicação da IA: prazo, prioridade e estado se explicam sozinhos. */
export const textChanged = (diff: CardDiff): boolean => Boolean(diff.title || diff.summary || diff.added.length > 0 || diff.removed.length > 0);

/**
 * Uma leitura do Azure trouxe o card mudado: a tarefa passa a guardar o que ele
 * dizia antes (o da primeira mudança ainda não vista, quando já há uma). Uma
 * mudança que voltou atrás some sozinha. A explicação da IA vale enquanto o
 * texto não muda de novo.
 */
export function noteCardChange(before: Task, after: Task, now: string): Task {
  // Uma tarefa fechada dos dois lados não é mais trabalho: mudar o card dela não é novidade.
  if (before.stage === 'done' && after.stage === 'done') return after;
  const seen = before.cardChange?.before ?? cardSaidOf(before);
  const diff = cardDiff(seen, cardSaidOf(after));
  if (!diff) {
    const { cardChange: _gone, ...rest } = after;
    return rest;
  }
  const textAgain = !same(before.summary, after.summary) || !same(before.title, after.title) || before.acceptance.join('\n') !== after.acceptance.join('\n');
  const ai = before.cardChange?.ai && !textAgain && before.cardChange.ai.status !== 'running' ? before.cardChange.ai : undefined;
  return { ...after, cardChange: { since: before.cardChange?.since ?? now, at: now, before: seen, ...(ai ? { ai } : {}) } };
}

/** "Entendi": a pessoa viu a mudança. */
export function withCardChangeSeen(task: Task): Task {
  if (!task.cardChange) return task;
  const { cardChange: _seen, ...rest } = task;
  return rest;
}

const MAX_SUMMARY = 400;
const MAX_ACTION = 300;

/** A resposta da IA sobre a mudança, conferida: o resumo é obrigatório. */
export function readCardChangeAnswer(raw: unknown): Pick<CardChangeAi, 'summary' | 'action'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const summary = redactSecrets(cleanText(answer['summary'], MAX_SUMMARY, { oneLine: true }));
  if (!summary) return null;
  const action = redactSecrets(cleanText(answer['action'], MAX_ACTION, { oneLine: true }));
  return { summary, ...(action ? { action } : {}) };
}
