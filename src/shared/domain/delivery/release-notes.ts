import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * As notas de versão de uma Subida: o que muda para quem usa o sistema, em
 * Markdown, prontas para colar no Teams ou no e-mail. A IA escreve a partir
 * das tarefas e dos assuntos dos commits (nunca do código); a resposta é
 * conferida aqui antes de aparecer. Sem IA, as notas são a lista das tarefas.
 */

const MAX_HEADLINE = 200;
const MAX_ITEM = 400;
const MAX_ITEMS = 30;
const MAX_ATTENTION = 5;
/** Quantos assuntos de commit de cada tarefa vão para a IA. */
export const NOTES_COMMITS_PER_TASK = 15;

interface NotesItem {
  card: number | null;
  text: string;
}

const cardRef = (card: number | null): string => (card === null ? '' : ` (#${card})`);

function markdown(name: string, headline: string, items: NotesItem[], attention: string[]): string {
  return [
    `### ${name.replace(/^release\//, 'Versão ')}`,
    '',
    headline,
    '',
    ...items.map((item) => `- ${item.text}${cardRef(item.card)}`),
    ...(attention.length > 0 ? ['', '**Atenção:**', ...attention.map((line) => `- ${line}`)] : []),
  ].join('\n');
}

/** A resposta da IA, conferida: sem um item, ou com um card que não é da Subida, não vale. */
export function readReleaseNotesAnswer(raw: unknown, input: Pick<ReleaseNotesInput, 'name' | 'tasks'>): string | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const headline = redactSecrets(cleanText(answer['headline'], MAX_HEADLINE, { oneLine: true }));
  const cards = new Set(input.tasks.flatMap((task) => (task.cardId === null ? [] : [task.cardId])));
  const items = (Array.isArray(answer['items']) ? answer['items'] : []).slice(0, MAX_ITEMS).flatMap((item): NotesItem[] => {
    if (!isRecord(item)) return [];
    const text = redactSecrets(cleanText(item['text'], MAX_ITEM, { oneLine: true }));
    if (!text) return [];
    const card = typeof item['card'] === 'number' && cards.has(item['card']) ? item['card'] : null;
    return [{ card, text }];
  });
  if (!headline || items.length === 0) return null;
  const attention = (Array.isArray(answer['attention']) ? answer['attention'] : [])
    .slice(0, MAX_ATTENTION)
    .map((line) => redactSecrets(cleanText(line, MAX_ITEM, { oneLine: true })))
    .filter(Boolean);
  return markdown(input.name, headline, items, attention);
}

/** Sem IA (ou sem resposta dela): a lista das tarefas, que já diz o que sobe. */
export function plainReleaseNotes(input: Pick<ReleaseNotesInput, 'name' | 'tasks'>): string {
  const count = input.tasks.length;
  return markdown(
    input.name,
    count === 1 ? 'Esta versão leva 1 mudança para produção.' : `Esta versão leva ${count} mudanças para produção.`,
    input.tasks.map((task) => ({ card: task.cardId, text: task.title })),
    [],
  );
}

/** O que vai para a IA nas notas de versão de uma Subida: as tarefas e os assuntos dos commits, sem código. */
export interface ReleaseNotesInput {
  name: string;
  tasks: Array<{ cardId: number | null; title: string; summary: string; acceptance: string[]; system: string | null; commits: string[] }>;
  model: string;
}
