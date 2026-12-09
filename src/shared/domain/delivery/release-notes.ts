import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * As notas de versão de uma Subida, em Markdown, prontas para colar no Teams
 * ou no e-mail, em dois textos: um para quem é de negócio (o que muda para
 * quem usa) e um para o time técnico (o que entrou, por card e pull request, e
 * o que conferir na subida). A IA escreve a partir dos cards do Boards, dos
 * pull requests e dos assuntos dos commits (nunca do código); a resposta é
 * conferida aqui antes de aparecer. Sem IA, as notas são a lista das tarefas.
 */

const MAX_HEADLINE = 200;
const MAX_ITEM = 400;
const MAX_ITEMS = 30;
const MAX_ATTENTION = 5;
/** Quantos assuntos de commit de cada tarefa vão para a IA. */
export const NOTES_COMMITS_PER_TASK = 15;
/** Quantos assuntos de commit de cada tarefa entram nas notas técnicas sem IA. */
const PLAIN_COMMITS_PER_TASK = 5;

/** Um pull request que levou a tarefa até aqui (de dev, de homologação ou da correção da IA). */
export interface NotesPullRequest {
  repository: string;
  id: number;
}

/** O que vai para a IA nas notas de versão de uma Subida: os cards, os pull requests e os assuntos dos commits, sem código. */
export interface ReleaseNotesInput {
  name: string;
  tasks: Array<{
    cardId: number | null;
    title: string;
    /** O tipo do card no Boards ("Bug", "User Story"…), quando a tarefa segue um card. */
    kind?: string | null;
    summary: string;
    acceptance: string[];
    system: string | null;
    /** Os repositórios em que a tarefa sobe. */
    repositories?: string[];
    pullRequests?: NotesPullRequest[];
    /** O resumo da revisão da IA do pull request, quando houve. */
    review?: string | null;
    commits: string[];
  }>;
  model: string;
}

type NotesTasks = Pick<ReleaseNotesInput, 'name' | 'tasks'>;

/** Os dois textos: `text` para quem é de negócio, `technical` para o time técnico. */
export interface NotesTexts {
  text: string;
  technical: string;
}

interface NotesItem {
  card: number | null;
  text: string;
  /** As referências já prontas (sem IA, de uma tarefa sem card). */
  refs?: string;
}

const cardRef = (card: number | null): string => (card === null ? '' : ` (#${card})`);
const versionOf = (name: string): string => name.replace(/^release\//, 'Versão ');

function businessMarkdown(name: string, headline: string, items: NotesItem[], attention: string[]): string {
  return [
    `### ${versionOf(name)}`,
    '',
    headline,
    '',
    ...items.map((item) => `- ${item.text}${cardRef(item.card)}`),
    ...(attention.length > 0 ? ['', '**Atenção:**', ...attention.map((line) => `- ${line}`)] : []),
  ].join('\n');
}

/** As referências de uma tarefa: o card e os pull requests, como o Azure DevOps liga (#card, !pr). */
function refsOf(task: ReleaseNotesInput['tasks'][number] | undefined, card: number | null): string {
  const prs = (task?.pullRequests ?? []).map((pr) => `${pr.repository} !${pr.id}`);
  const refs = [...(card === null ? [] : [`#${card}`]), ...prs];
  return refs.length > 0 ? ` (${refs.join(', ')})` : '';
}

function technicalMarkdown(input: NotesTasks, summary: string, items: NotesItem[], deploy: string[]): string {
  const repositories = [...new Set(input.tasks.flatMap((task) => task.repositories ?? []))];
  return [
    `### ${versionOf(input.name)} — notas técnicas`,
    '',
    summary,
    ...(repositories.length > 0 ? ['', `**Repositórios:** ${repositories.join(', ')}`] : []),
    '',
    '**O que entrou:**',
    ...items.map((item) => `- ${item.text}${item.refs ?? refsOf(item.card === null ? undefined : input.tasks.find((task) => task.cardId === item.card), item.card)}`),
    ...(deploy.length > 0 ? ['', '**Na subida, confira:**', ...deploy.map((line) => `- ${line}`)] : []),
  ].join('\n');
}

const line = (value: unknown): string => redactSecrets(cleanText(value, MAX_ITEM, { oneLine: true }));

function itemsOf(raw: unknown, cards: Set<number>): NotesItem[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_ITEMS).flatMap((item): NotesItem[] => {
    if (!isRecord(item)) return [];
    const text = line(item['text']);
    if (!text) return [];
    const card = typeof item['card'] === 'number' && cards.has(item['card']) ? item['card'] : null;
    return [{ card, text }];
  });
}

function linesOf(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_ATTENTION).map(line).filter(Boolean);
}

/**
 * A resposta da IA, conferida: sem um item, ou com um card que não é da
 * Subida, não vale. A parte técnica que não vale dá lugar à lista das tarefas,
 * sem perder o texto de negócio.
 */
export function readReleaseNotesAnswer(raw: unknown, input: NotesTasks): NotesTexts | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const headline = redactSecrets(cleanText(answer['headline'], MAX_HEADLINE, { oneLine: true }));
  const cards = new Set(input.tasks.flatMap((task) => (task.cardId === null ? [] : [task.cardId])));
  const items = itemsOf(answer['items'], cards);
  if (!headline || items.length === 0) return null;
  const text = businessMarkdown(input.name, headline, items, linesOf(answer['attention']));

  const technical = isRecord(answer['technical']) ? answer['technical'] : {};
  const summary = redactSecrets(cleanText(technical['summary'], MAX_HEADLINE, { oneLine: true }));
  const changes = itemsOf(technical['items'], cards);
  return {
    text,
    technical: summary && changes.length > 0 ? technicalMarkdown(input, summary, changes, linesOf(technical['deploy'])) : plainTechnicalNotes(input),
  };
}

/** Sem IA (ou sem resposta dela), para quem é de negócio: a lista das tarefas, que já diz o que sobe. */
export function plainReleaseNotes(input: NotesTasks): string {
  const count = input.tasks.length;
  return businessMarkdown(
    input.name,
    count === 1 ? 'Esta versão leva 1 mudança para produção.' : `Esta versão leva ${count} mudanças para produção.`,
    input.tasks.map((task) => ({ card: task.cardId, text: task.title })),
    [],
  );
}

/** Sem IA, para o time técnico: cada tarefa com o tipo do card, os pull requests e os primeiros commits. */
export function plainTechnicalNotes(input: NotesTasks): string {
  const count = input.tasks.length;
  const items = input.tasks.map((task) => {
    const kind = task.kind ? `[${task.kind}] ` : '';
    const commits = task.commits.slice(0, PLAIN_COMMITS_PER_TASK);
    const more = task.commits.length - commits.length;
    const tail = commits.length > 0 ? `: ${commits.join('; ')}${more > 0 ? ` (e mais ${more})` : ''}` : '';
    return { card: task.cardId, text: `${kind}${task.title}${tail}`, refs: refsOf(task, task.cardId) };
  });
  return technicalMarkdown(input, count === 1 ? '1 tarefa sobe nesta versão.' : `${count} tarefas sobem nesta versão.`, items, []);
}

/** Os dois textos sem IA. */
export function plainNotesTexts(input: NotesTasks): NotesTexts {
  return { text: plainReleaseNotes(input), technical: plainTechnicalNotes(input) };
}
