import type { CardMessageKind } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * As respostas curtas dos agentes automáticos, conferidas antes de valerem:
 * o que vier fora do combinado fica de fora, e nada que pareça um segredo
 * passa.
 */

const said = (value: unknown, max: number, oneLine = false): string => redactSecrets(cleanText(value, max, { oneLine }));
const asJson = (raw: unknown): unknown => (typeof raw === 'string' ? jsonIn(raw) : raw);

const KINDS: readonly CardMessageKind[] = ['answer', 'request', 'question', 'info'];

/** O que a IA entendeu de um comentário do card. */
export interface ReadCardMessage {
  id: number;
  kind: CardMessageKind;
  summary: string;
  acceptance?: string[];
  pending?: string;
  reply?: string;
}

/** Os comentários do card, um por um: só os que foram mandados, e cada um com o que o tipo dele pede. */
export function readCardMessagesAnswer(raw: unknown, ids: readonly number[]): ReadCardMessage[] | null {
  const answer = asJson(raw);
  if (!isRecord(answer) || !Array.isArray(answer['messages'])) return null;
  const known = new Set(ids);
  const seen = new Set<number>();
  const out: ReadCardMessage[] = [];
  for (const entry of answer['messages']) {
    if (!isRecord(entry)) continue;
    const id = Number(entry['id']);
    if (!known.has(id) || seen.has(id)) continue;
    const kind = KINDS.find((each) => each === entry['kind']) ?? 'info';
    const summary = said(entry['summary'], 300, true);
    if (!summary) continue;
    seen.add(id);
    const acceptance = (Array.isArray(entry['acceptance']) ? entry['acceptance'] : []).map((line) => said(line, 300, true)).filter(Boolean).slice(0, 8);
    const pending = said(entry['pending'], 400, true);
    const reply = said(entry['reply'], 1200);
    out.push({
      id,
      kind,
      summary,
      ...(kind === 'answer' && acceptance.length > 0 ? { acceptance } : {}),
      ...(kind === 'request' && pending ? { pending } : {}),
      ...(kind === 'question' && reply ? { reply } : {}),
    });
  }
  return out;
}

/** "Onde parei": duas ou três frases, sem marcação. */
export function readStoppedNoteAnswer(raw: unknown): string | null {
  const answer = asJson(raw);
  if (!isRecord(answer)) return null;
  const note = said(answer['note'], 500);
  return note || null;
}

/** A mensagem de commit: a primeira linha curta, e um corpo opcional. O card vai na frente, como o Azure liga os dois. */
export function readCommitMessageAnswer(raw: unknown, cardId?: number): string | null {
  const answer = asJson(raw);
  if (!isRecord(answer)) return null;
  let subject = said(answer['subject'], 100, true).replace(/^#\d+\s*/, '');
  if (!subject) return null;
  if (cardId !== undefined) subject = `#${cardId} ${subject}`;
  const body = said(answer['body'], 1500);
  return body ? `${subject}\n\n${body}` : subject;
}
