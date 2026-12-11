import type { Snapshot } from '../snapshot';
import type { InboxItem, TaskDraft, TaskEffort } from '../model';
import type { RememberIdea } from '../brain/brain-judge';
import type { SentNote } from '../brain/brain-search';
import { t } from '../../presentation/textos';
import { cleanText as clean, compact, isRecord, jsonIn } from '../checkin/answers';
import { noteLabel, pickNotes } from '../brain/brain-search';
import { readIdeas } from '../brain/brain-judge';
import { WEEKDAY_NAMES, dueFromText, priorityFromText } from './due';
import { plainWords } from './naming';
import { suggestTitle } from './request';
import { dayOf } from './usage';
import { modelFor } from '../ai/ai-provider';

/**
 * Transformar um pedido em tarefa: o que se diz à IA, como o que ela responde é
 * conferido antes que algo o use, e o rascunho que as regras simples fazem
 * quando a IA não está lá. Nada aqui fala com a IA.
 */

/** Uma conversa colada pode ser longa; isto já basta para entender um pedido. */
const MAX_REQUEST = 8000;
/** Tarefas mostradas à IA, as mexidas mais recentemente primeiro. */
const MAX_OPEN_TASKS = 30;
const MAX_TITLE = 120;
const MAX_SUMMARY = 2000;
const MAX_ACCEPTANCE = 8;
const MAX_LINE = 300;
const MAX_NAME = 80;
/** Um prazo mais longe do que isto não é aceito. */
const MAX_DAYS_AHEAD = 366;

/** O que um pedido acabou sendo. */
export type Organized =
  | { kind: 'new'; draft: TaskDraft; requestedBy?: string; remember?: RememberIdea[] }
  | { kind: 'follow-up'; taskId: string; remember?: RememberIdea[] }
  | { kind: 'not-a-request'; why: string };

/** As tarefas a que uma mensagem pode pertencer: qualquer uma não terminada, as mexidas mais recentemente primeiro. */
function openTasks(snapshot: Pick<Snapshot, 'tasks'>) {
  return snapshot.tasks
    .filter((task) => task.stage !== 'done')
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .slice(0, MAX_OPEN_TASKS);
}

/** O que um pedido diz, para achar as notas sobre ele: as palavras dele, e quem pediu. */
export function organizeTextOf(item: InboxItem): string {
  return [item.text, item.from].filter(Boolean).join('\n');
}

/**
 * Tudo o que se diz à IA sobre um pedido. `meaning` diz o quanto cada nota se
 * parece com o pedido, quando a busca da IA local está ligada.
 */
export function organizeInputOf(
  snapshot: Snapshot,
  item: InboxItem,
  now: Date,
  meaning?: ReadonlyMap<string, number>,
  extra: { cardTypes?: readonly string[]; model?: string } = {},
): OrganizeInput {
  // Quem pediu também conta: o que a pessoa ensinou sobre quem pediu (quem cuida do quê) vai junto.
  const notes = pickNotes(snapshot.brain, { systemId: item.systemId, repositoryIds: [], text: organizeTextOf(item), ...(meaning ? { meaning } : {}) });
  return {
    request: compact({ text: item.text.slice(0, MAX_REQUEST), from: item.from, receivedAt: item.receivedAt, systemId: item.systemId }),
    today: { date: dayOf(now), weekday: WEEKDAY_NAMES[now.getDay()]! },
    systems: snapshot.systems.map((system) => ({
      id: system.id,
      name: system.name,
      repositories: snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name),
    })),
    openTasks: openTasks(snapshot).map((task) => compact({ id: task.id, title: task.title, requestedBy: task.requestedBy, systemId: task.systemId })),
    notes: notes.map((note) => ({ id: note.id, text: note.text, label: noteLabel(note) })),
    // Fatos da mensagem de outra pessoa só são guardados quando a pessoa permite.
    remember: snapshot.settings.learnAlone && snapshot.settings.learnFromMessages,
    cardTypes: [...(extra.cardTypes ?? [])],
    model: extra.model ?? modelFor(snapshot, 'organizer'),
  };
}

/* ----------------------------------------------------------- a resposta */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Um prazo que a IA deu, aceito só se for um dia que existe, de hoje em diante, e não muito longe. */
function believableDay(value: unknown, now: Date): string | undefined {
  if (typeof value !== 'string') return undefined;
  const parts = ISO_DAY.exec(value.trim());
  if (!parts) return undefined;
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  if (dayOf(date) !== value.trim()) return undefined;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  return days >= 0 && days <= MAX_DAYS_AHEAD ? value.trim() : undefined;
}

/**
 * O que a IA respondeu, conferido com o que o app sabe. Uma tarefa ou um
 * sistema que ela inventou não é aceito; o que falta vem das regras. `null`
 * quando a resposta não pode ser lida de jeito nenhum.
 */
export function readOrganizeAnswer(raw: unknown, snapshot: Snapshot, item: InboxItem, now: Date, cardTypes: readonly string[] = []): Organized | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const kind = answer['kind'];

  if (kind === 'not-a-request') return { kind, why: clean(answer['why'], 200, { oneLine: true }) || t.auto.notARequest };
  const remember = readIdeas(answer['remember']);
  if (kind === 'follow-up') {
    const task = openTasks(snapshot).find((candidate) => candidate.id === answer['taskId']);
    if (task) return compact({ kind: 'follow-up' as const, taskId: task.id, remember: remember.length > 0 ? remember : undefined });
    // Uma tarefa que ela inventou, ou uma já terminada: o pedido é trabalho novo.
  } else if (kind !== 'new') {
    return null;
  }

  const rules = rulesDraft(item, snapshot, now);
  const system = snapshot.systems.find((candidate) => candidate.id === answer['systemId']);
  const priority = answer['priority'];
  const acceptance = Array.isArray(answer['acceptance'])
    ? answer['acceptance']
        .map((line) => clean(line, MAX_LINE, { oneLine: true }))
        .filter(Boolean)
        .slice(0, MAX_ACCEPTANCE)
    : [];
  const requestedBy = clean(answer['requestedBy'], MAX_NAME, { oneLine: true }) || item.from;
  // Só um tipo que o processo do projeto tem; um inventado fica de fora, e o card sai com o tipo padrão do time.
  const typeSaid = typeof answer['cardType'] === 'string' ? answer['cardType'].trim().toLowerCase() : '';
  const cardType = typeSaid ? cardTypes.find((type) => type.toLowerCase() === typeSaid) : undefined;
  const effort: TaskEffort | undefined = answer['effort'] === 'quick' || answer['effort'] === 'long' ? answer['effort'] : undefined;
  return compact({
    kind: 'new' as const,
    draft: compact({
      title: clean(answer['title'], MAX_TITLE, { oneLine: true }) || rules.title,
      summary: clean(answer['summary'], MAX_SUMMARY) || rules.summary,
      acceptance,
      systemId: system?.id ?? rules.systemId,
      priority: priority === 1 || priority === 2 || priority === 3 ? priority : rules.priority,
      // Não ter prazo também é resposta; só um prazo inaceitável é trocado pelo que as regras acham.
      dueOn: answer['dueOn'] === null || answer['dueOn'] === undefined ? undefined : (believableDay(answer['dueOn'], now) ?? rules.dueOn),
      cardType,
      effort,
    }),
    requestedBy,
    remember: remember.length > 0 ? remember : undefined,
  });
}

/* ------------------------------------------------------------ as regras */

/** O sistema que um pedido cita, quando exatamente um serve: pelo nome dele, ou por um dos repositórios dele. */
function systemNamedIn(text: string, snapshot: Pick<Snapshot, 'systems' | 'repositories'>): string | undefined {
  const said = ` ${plainWords(text).join(' ')} `;
  const named = snapshot.systems.filter((system) => {
    const names = [system.name, ...snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name)];
    return names.some((name) => {
      const words = plainWords(name).join(' ');
      return words.length >= 3 && said.includes(` ${words} `);
    });
  });
  return named.length === 1 ? named[0]!.id : undefined;
}

/**
 * O rascunho que as regras simples fazem, quando a IA não está lá ou não deve
 * ser usada: a primeira frase como título, o pedido como descrição, o sistema
 * quando está claro, e o prazo e a urgência que as palavras dão.
 */
export function rulesDraft(item: InboxItem, snapshot: Pick<Snapshot, 'systems' | 'repositories'>, now: Date): TaskDraft {
  const only = snapshot.systems.length === 1 ? snapshot.systems[0]!.id : undefined;
  return compact({
    title: suggestTitle(item.text),
    summary: item.text,
    acceptance: [],
    systemId: item.systemId ?? only ?? systemNamedIn(item.text, snapshot),
    priority: priorityFromText(item.text),
    dueOn: dueFromText(item.text, now),
  });
}

/**
 * O que vai para a IA para transformar um pedido em tarefa. Nada mais sai do
 * computador: nenhum código, nenhum print, nenhum outro pedido.
 */
export interface OrganizeInput {
  /** O pedido nas palavras em que chegou; quem disse cada linha está nele. */
  request: { text: string; from?: string; receivedAt: string; systemId?: string };
  /** Hoje, para "sexta" ou "amanhã" poderem virar uma data. */
  today: { date: string; weekday: string };
  /** Os sistemas em que a pessoa trabalha, para dizer de qual deles se trata. */
  systems: Array<{ id: string; name: string; repositories: string[] }>;
  /** Tarefas em andamento, para que uma mensagem sobre uma delas vire pendência dela. */
  openTasks: Array<{ id: string; title: string; requestedBy?: string; systemId?: string }>;
  /** Do Cérebro: o que combina com este pedido. */
  notes: SentNote[];
  /** Pede os fatos de trabalho que a mensagem traz e que vale lembrar, quando a pessoa permite. */
  remember: boolean;
  /**
   * Os tipos de card que o processo dos projetos tem ("Bug", "User Story",
   * "Epic"...), como o Azure DevOps os chama. Vazio: a IA não escolhe tipo.
   */
  cardTypes?: string[];
  /** "auto" deixa o serviço escolher. */
  model: string;
}
