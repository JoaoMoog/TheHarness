import type { BrainNote } from './model';
import type { RepositoryDef, SystemDef } from '../model';
import type { TeamActivity } from '../delivery/team';
import type { PlanCard } from '../delivery/week-plan';
import { whoKnows } from '../delivery/week-plan';

/**
 * O primeiro dia de quem chega: um passeio pelo sistema montado a partir do
 * Cérebro (como roda, onde fica cada coisa, regras e armadilhas), de quem sabe
 * o quê (pelo que cada pessoa mexeu nas últimas semanas) e uma primeira
 * tarefa pequena já separada. A IA, quando há, escreve o roteiro do dia com
 * esses fatos e só com eles; sem ela, o guia sai das notas como estão.
 */

export interface FirstDayPerson {
  name: string;
  /** As pastas em que a pessoa mais mexeu (`repositório/pasta`). */
  areas: string[];
}

export interface FirstDayTask {
  cardId: number;
  title: string;
  url: string;
  type: string;
  /** Por que esta é uma boa primeira tarefa. */
  why: string;
}

export interface FirstDayGuide {
  at: string;
  systemId: string;
  /** Para quem é (o nome da pessoa que chega), quando foi dito. */
  newcomer?: string;
  /** Os repositórios do sistema, com a pasta neste computador quando está aqui. */
  repositories: Array<{ name: string; remoteUrl?: string; branch: string }>;
  /** Como rodar, testar e liberar: as notas de "como fazer". */
  howTo: string[];
  /** Onde fica cada coisa: as notas de "onde mexer", com as pastas. */
  where: Array<{ text: string; paths: string[] }>;
  /** Regras do sistema e do negócio. */
  rules: string[];
  /** Armadilhas conhecidas. */
  careful: string[];
  /** Quem sabe o quê: as notas de "quem cuida" e quem mais mexeu em cada parte. */
  whoNotes: string[];
  people: FirstDayPerson[];
  /** Até três cards pequenos, sem ninguém, para começar. O primeiro é o sugerido. */
  firstTasks: FirstDayTask[];
  /** O roteiro do dia, em passos (manhã, depois do almoço...), escrito pela IA. */
  steps?: string[];
  /** Uma frase de boas-vindas, escrita pela IA. */
  welcome?: string;
  by: 'ai' | 'rules';
  credits?: number;
  model?: string;
}

/** Quantas notas de cada tipo o guia mostra, no máximo. */
const PER_KIND = 8;

const usable = (note: BrainNote, systemId: string): boolean => note.status === 'active' && note.trust !== 'low' && (note.systemId === systemId || note.systemId === undefined);

const SMALL_TYPES = /\b(bug|task|tarefa|defeito|issue)\b/i;
const FIRST_WORDS = /\b(texto|mensagem|e-?mail|r[óo]tulo|label|tradu[çc][ãa]o|layout|cor|[íi]cone|ajuste|campo|valida[çc][ãa]o|ordem|filtro)\b/i;

/**
 * As melhores primeiras tarefas: cards do sistema sem ninguém, pequenos (bug
 * ou tarefa, ou uma história curta), com palavras de mudança pequena (texto,
 * mensagem, campo...) e sem prazo apertado.
 */
export function firstTaskCandidates(cards: readonly PlanCard[], systemId: string, today: string): FirstDayTask[] {
  const scored = cards
    .filter((card) => card.systemId === systemId && !card.assignedTo)
    .map((card) => {
      let score = 0;
      const reasons: string[] = [];
      if (SMALL_TYPES.test(card.type)) {
        score += 2;
        reasons.push('small-type');
      }
      if (FIRST_WORDS.test(`${card.title} ${card.summary}`)) {
        score += 2;
        reasons.push('small-change');
      }
      if (card.summary.length < 220) score += 1;
      if (card.dueOn && card.dueOn <= today) score -= 3;
      if ((card.priority ?? 3) <= 1) score -= 1;
      return { card, score, reasons };
    })
    .filter((each) => each.score >= 2)
    .sort((a, b) => b.score - a.score || a.card.id - b.card.id);
  return scored.slice(0, 3).map(({ card, reasons }) => ({
    cardId: card.id,
    title: card.title,
    url: card.url,
    type: card.type,
    why: reasons.includes('small-change') ? 'small-change' : reasons.includes('small-type') ? 'small-type' : 'short',
  }));
}

/** O guia pelas regras, só com o que o Cérebro, o time e os cards dizem. */
export function plainFirstDay(input: {
  system: SystemDef;
  repositories: readonly RepositoryDef[];
  notes: readonly BrainNote[];
  team: TeamActivity | undefined;
  cards: readonly PlanCard[];
  at: string;
  newcomer?: string;
}): FirstDayGuide {
  const { system } = input;
  const notes = input.notes.filter((note) => usable(note, system.id));
  const byKind = (kind: BrainNote['kind']): BrainNote[] =>
    notes
      .filter((note) => note.kind === kind)
      .sort((a, b) => (a.trust === b.trust ? b.uses - a.uses : a.trust === 'high' ? -1 : 1))
      .slice(0, PER_KIND);
  const repositories = input.repositories.filter((repository) => system.repositoryIds.includes(repository.id));
  const names = new Set(repositories.map((repository) => repository.name));
  // Quem mexeu em cada pasta dos repositórios do sistema: as três pastas mais mexidas de cada pessoa.
  const perPerson = new Map<string, Map<string, number>>();
  for (const [area, counts] of whoKnows(input.team)) {
    if (!names.has(area.split('/')[0]!)) continue;
    for (const [name, count] of counts) {
      const areas = perPerson.get(name) ?? new Map<string, number>();
      areas.set(area, count);
      perPerson.set(name, areas);
    }
  }
  const people = [...perPerson.entries()]
    .map(([name, areas]) => ({
      name,
      total: [...areas.values()].reduce((sum, count) => sum + count, 0),
      areas: [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([area]) => area),
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6)
    .map(({ name, areas }) => ({ name, areas }));
  return {
    at: input.at,
    systemId: system.id,
    ...(input.newcomer ? { newcomer: input.newcomer } : {}),
    repositories: repositories.map((repository) => ({ name: repository.name, branch: repository.environmentBranches.dev || repository.baseBranch, ...(repository.remoteUrl ? { remoteUrl: repository.remoteUrl } : {}) })),
    howTo: byKind('how-to').map((note) => note.text),
    where: byKind('where').map((note) => ({ text: note.text, paths: note.paths })),
    rules: [...byKind('how-it-works'), ...byKind('preference')].slice(0, PER_KIND).map((note) => note.text),
    careful: byKind('careful').map((note) => note.text),
    whoNotes: byKind('who').map((note) => note.text),
    people,
    firstTasks: firstTaskCandidates(input.cards, system.id, input.at.slice(0, 10)),
    by: 'rules',
  };
}

/** Lê o que a IA escreveu: boas-vindas, os passos do dia e qual primeira tarefa (só entre as candidatas). */
export function readFirstDayAnswer(raw: unknown, guide: FirstDayGuide): FirstDayGuide | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const welcome = typeof value['welcome'] === 'string' ? value['welcome'].trim().slice(0, 600) : '';
  const steps = (Array.isArray(value['steps']) ? value['steps'] : []).flatMap((step) => (typeof step === 'string' && step.trim() ? [step.trim().slice(0, 400)] : [])).slice(0, 10);
  if (!welcome && steps.length === 0) return null;
  const chosen = typeof value['firstTask'] === 'number' ? value['firstTask'] : Number(value['firstTask']);
  const why = typeof value['firstTaskWhy'] === 'string' ? value['firstTaskWhy'].trim().slice(0, 300) : '';
  const index = guide.firstTasks.findIndex((task) => task.cardId === chosen);
  const firstTasks =
    index >= 0
      ? [{ ...guide.firstTasks[index]!, ...(why ? { why } : {}) }, ...guide.firstTasks.filter((_, position) => position !== index)]
      : guide.firstTasks;
  return { ...guide, firstTasks, ...(welcome ? { welcome } : {}), ...(steps.length > 0 ? { steps } : {}), by: 'ai' };
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);

/** Lê o guia guardado: o que não tem forma de guia fica de fora. */
export function readFirstDay(value: unknown): FirstDayGuide | undefined {
  if (!isObject(value) || typeof value['at'] !== 'string' || typeof value['systemId'] !== 'string') return undefined;
  const objects = (key: string): Array<Record<string, unknown>> => (Array.isArray(value[key]) ? (value[key] as unknown[]).filter(isObject) : []);
  return {
    at: value['at'],
    systemId: value['systemId'],
    ...(typeof value['newcomer'] === 'string' ? { newcomer: value['newcomer'] } : {}),
    repositories: objects('repositories').flatMap((each) =>
      typeof each['name'] === 'string' && typeof each['branch'] === 'string' ? [{ name: each['name'], branch: each['branch'], ...(typeof each['remoteUrl'] === 'string' ? { remoteUrl: each['remoteUrl'] } : {}) }] : [],
    ),
    howTo: strings(value['howTo']),
    where: objects('where').flatMap((each) => (typeof each['text'] === 'string' ? [{ text: each['text'], paths: strings(each['paths']) }] : [])),
    rules: strings(value['rules']),
    careful: strings(value['careful']),
    whoNotes: strings(value['whoNotes']),
    people: objects('people').flatMap((each) => (typeof each['name'] === 'string' ? [{ name: each['name'], areas: strings(each['areas']) }] : [])),
    firstTasks: objects('firstTasks').flatMap((each) =>
      typeof each['cardId'] === 'number' && typeof each['title'] === 'string' && typeof each['url'] === 'string'
        ? [{ cardId: each['cardId'], title: each['title'], url: each['url'], type: typeof each['type'] === 'string' ? each['type'] : '', why: typeof each['why'] === 'string' ? each['why'] : '' }]
        : [],
    ),
    ...(strings(value['steps']).length > 0 ? { steps: strings(value['steps']) } : {}),
    ...(typeof value['welcome'] === 'string' ? { welcome: value['welcome'] } : {}),
    by: value['by'] === 'ai' ? 'ai' : 'rules',
  };
}

/** O guia em Markdown, para mandar a quem chega (ou pôr na wiki). */
export function firstDayMarkdown(guide: FirstDayGuide, systemName: string, labels: Record<'title' | 'steps' | 'repositories' | 'howTo' | 'where' | 'rules' | 'careful' | 'who' | 'firstTask', string> & { whyOf: (why: string) => string }): string {
  const lines = [`# ${labels.title} ${systemName}`, ''];
  if (guide.welcome) lines.push(guide.welcome, '');
  const section = (title: string, items: readonly string[]): void => {
    if (items.length === 0) return;
    lines.push(`## ${title}`, '', ...items.map((item) => `- ${item}`), '');
  };
  if (guide.steps) lines.push(`## ${labels.steps}`, '', ...guide.steps.map((step, index) => `${index + 1}. ${step}`), '');
  section(labels.repositories, guide.repositories.map((repository) => `${repository.name} (branch ${repository.branch})${repository.remoteUrl ? `: ${repository.remoteUrl}` : ''}`));
  section(labels.howTo, guide.howTo);
  section(labels.where, guide.where.map((each) => (each.paths.length > 0 ? `${each.text} (${each.paths.join(', ')})` : each.text)));
  section(labels.rules, guide.rules);
  section(labels.careful, guide.careful);
  section(labels.who, [...guide.whoNotes, ...guide.people.map((person) => `${person.name}: ${person.areas.join(', ')}`)]);
  section(labels.firstTask, guide.firstTasks.slice(0, 1).map((task) => `#${task.cardId} ${task.title} (${task.url}). ${labels.whyOf(task.why)}`));
  return lines.join('\n').trim();
}
