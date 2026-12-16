import type { Task } from './model';
import { plain } from '../chat/intent';
import { storyText } from './board-pattern';
import type { BoardPattern, CardStory } from './board-pattern';

/**
 * "Criar card falando": a pessoa clica no microfone e diz, do jeito que
 * falaria com alguém ("registra uma atividade para mim de criação de
 * aprovação"). A fala vira texto no próprio computador, e a IA (ou as regras,
 * sem ela) transforma o texto no rascunho de um ou mais cards: tipo, título,
 * descrição, critérios e onde cada um fica na árvore do Azure (debaixo de que
 * Feature ou Épico). Nada vai para o Azure sem a pessoa conferir e clicar em
 * "Criar": o rascunho conferido é a aprovação.
 */

/** Onde um card do rascunho fica na árvore: debaixo de outro card do mesmo rascunho, ou de um card que já existe no Azure. */
export type SpokenParent = { kind: 'draft'; id: string } | { kind: 'card'; id: number };

/** Um card do rascunho. */
export interface SpokenCard {
  /** "c1", "c2"... pela posição: um filho aponta para um card de antes. */
  id: string;
  title: string;
  /** Vira a descrição do card (num Bug, também os passos para reproduzir). */
  summary: string;
  acceptance: string[];
  /** O tipo no processo do projeto ("User Story", "Bug"...). Vazio: o padrão do time. */
  type: string;
  parent?: SpokenParent;
  /** A descrição no padrão: o que foi pedido, o que foi feito e como está (com o andamento). */
  story?: CardStory;
  /** As tags, de preferência as que o time já usa. */
  tags?: string[];
  /** A sprint (o caminho dela). Vazio: a de agora. */
  iteration?: string;
  /** Início e fim previstos, "2026-12-16". */
  start?: string;
  target?: string;
  /** O esforço no campo que o time usa (Story Points, Effort...). */
  effort?: number;
  /** Horas estimadas para a tarefa toda (vai na estimativa original; o que falta, no trabalho restante). */
  hours?: number;
  /** Um card de cima que a IA propõe criar porque nenhum dos que existem serve (uma Feature nova). */
  proposed?: true;
}

/** Um card que já existe e pode ser o pai: uma Feature, um Épico, uma história... */
export interface ParentOption {
  id: number;
  type: string;
  title: string;
  /** O card de cima dele, quando se sabe: para mostrar a trilha. */
  parentId?: number;
}

/** O rascunho dos cards, para conferir antes de criar. */
export interface SpokenDraft {
  /** O que a pessoa disse, como texto. */
  said: string;
  systemId?: string;
  cards: SpokenCard[];
  /** O rascunho partiu de um card já escrito (tarefa, pedido, sessão do VS Code), não de uma fala. */
  known?: true;
  /** `kept`: o card veio pronto do que a tarefa (ou o pedido entendido) já dizia, sem perguntar à IA. */
  by: 'ai' | 'rules' | 'kept';
  /** Por que a IA não ajudou (sem IA, sem orçamento, não respondeu), quando foi pelas regras. */
  noAi?: 'no-ai' | 'budget' | 'failed';
  /** Para onde os cards vão: o board do Azure, ou só "Minhas tarefas" quando o Azure não está ligado. */
  goes: 'azure' | 'inbox';
  /** Os tipos de card do projeto, para a pessoa trocar. Vazio quando não deu para ler. */
  types: string[];
  /** Os cards que podem ser pai, para a pessoa trocar. */
  parents: ParentOption[];
  /** Como o time preenche os cards do board escolhido (tags, sprints, datas, esforço e campos de sempre). */
  board?: BoardPattern;
  /** O sistema de cujo board o padrão foi lido. */
  boardOf?: string;
  credits?: number;
  model?: string;
  /**
   * O pedido de "Minhas tarefas" que está virando card: criado o card (ou os
   * cards), o pedido sai, porque agora ele vive no Azure.
   */
  inboxId?: string;
  /**
   * A tarefa que existe só no Maestro e ganha agora o seu card: o primeiro card
   * criado passa a ser o dela, em vez de virar uma tarefa nova.
   */
  taskId?: string;
}

/** O que foi criado: um por card do rascunho, na mesma ordem. */
export interface SpokenCreated {
  draftId: string;
  title: string;
  /** No Azure: o número e a página do card. Fora dele: o pedido guardado em "Minhas tarefas". */
  cardId?: number;
  url?: string;
  inboxId?: string;
}

/**
 * A estimativa de um card (regra do João, 16/12): sempre em horas, em número
 * par (8, 10, 12, 16, 24...), como uma pessoa faria sem IA, com folga. Um
 * valor ímpar ou quebrado sobe para o par de cima.
 */
export const HOURS_MIN = 2;
export const HOURS_MAX = 400;
/** Sem a IA (ou quando ela não estimou): um dia, que a pessoa muda no rascunho. */
export const HOURS_DEFAULT = 8;
export const snapHours = (hours: number): number => Math.min(HOURS_MAX, Math.max(HOURS_MIN, Math.ceil(hours / 2 - 1e-9) * 2));

/** Quantos cards uma fala vira, no máximo: mais que isso é planejamento, não um registro rápido. */
export const MAX_SPOKEN_CARDS = 6;
/** Quantos cards de cima a IA e a lista mostram. */
export const MAX_PARENT_OPTIONS = 40;

/* ------------------------------------------------------- os pais possíveis */

const CONTAINER_TYPES = /\b(initiative|iniciativa|epic|épico|epico|feature|user story|história|historia|product backlog item|requirement|requisito)\b/i;

/**
 * Os cards que podem receber um card novo debaixo: o que está acima das tarefas
 * da pessoa (a trilha Iniciativa → Épico → Feature) e as tarefas dela que são
 * Feature, Épico ou história. Os de mais perto do trabalho vêm antes.
 */
export function parentOptions(tasks: readonly Task[], systemId?: string): ParentOption[] {
  const found = new Map<number, ParentOption>();
  const open = tasks.filter((task) => task.stage !== 'done' && !task.archivedAt && (!systemId || !task.systemId || task.systemId === systemId));
  for (const task of open) {
    const path = task.card?.path ?? [];
    for (let index = path.length - 1; index >= 0; index--) {
      const ancestor = path[index]!;
      const above = path[index - 1]?.id;
      if (!found.has(ancestor.id)) found.set(ancestor.id, { id: ancestor.id, type: ancestor.type, title: ancestor.title, ...(above !== undefined ? { parentId: above } : {}) });
    }
  }
  for (const task of open) {
    const type = task.card?.type ?? task.cardType ?? '';
    if (task.cardId === undefined || found.has(task.cardId) || !CONTAINER_TYPES.test(type)) continue;
    found.set(task.cardId, { id: task.cardId, type, title: task.title });
  }
  return [...found.values()].slice(0, MAX_PARENT_OPTIONS);
}

/**
 * Os pais possíveis com os cards de cima do board escolhido (Iniciativas,
 * Épicos e Features abertos na área do time) na frente: é lá que o card vai
 * morar. Os que vêm das tarefas da pessoa completam a lista.
 */
export function withBoardParents(parents: readonly ParentOption[], containers: readonly ParentOption[] | undefined): ParentOption[] {
  const found = new Map<number, ParentOption>();
  for (const container of containers ?? []) found.set(container.id, container);
  for (const parent of parents) if (!found.has(parent.id)) found.set(parent.id, parent);
  return [...found.values()].slice(0, MAX_BOARD_PARENTS);
}

/** Quantos cards de cima vão para a IA escolher, somando o board e as tarefas. */
export const MAX_BOARD_PARENTS = 80;

/* ---------------------------------------------------------- pelas regras */

/** O começo de quem fala com alguém, que não é o card: "registra uma atividade para mim de...". */
const LEAD_IN = new RegExp(
  [
    '^(?:(?:oi|ola|ei|e ai|po|pois e|maestro|por favor|pfv|entao|bom|olha|ok|beleza|tipo)\\s+)*',
    '(?:(?:voce\\s+)?(?:pode|consegue|poderia)\\s+)?(?:me\\s+)?',
    '(?:registra|registrar|registre|cria|criar|crie|abre|abrir|abra|anota|anotar|anote|coloca|colocar|coloque|adiciona|adicionar|adicione|faz|fazer|faca|bota|botar|gera|gerar|gere|cadastra|cadastrar|cadastre)\\s+',
    '(?:(?:ai|la|pra mim|para mim)\\s+)*',
    '(?:(?:uma|um|o|a)\\s+)?(?:nov[oa]\\s+)?',
    '(?:(?:atividade|tarefa|card|cartao|item|historia|user story|feature|bug|demanda|task)\\s+)?',
    '(?:nov[oa]\\s+)?(?:(?:ai|la|pra mim|para mim|no azure|no board)\\s+)*',
    '(?:(?:de|da|do|pra|para|sobre|com)\\s+)?',
  ].join(''),
);

/** Um tipo do projeto que a fala diz qual é: "um bug de...", "uma feature de...". */
function typeSaid(words: string, types: readonly string[]): string {
  const want = (pattern: RegExp): string => types.find((type) => pattern.test(plain(type))) ?? '';
  if (/\b(bug|erro|defeito|quebr|nao funciona|falha)/.test(words)) return want(/\b(bug|defeito|issue)\b/);
  if (/\bepico\b|\bepic\b/.test(words)) return want(/\bepic|epico\b/);
  if (/\bfeature\b|\bfuncionalidade\b/.test(words)) return want(/\bfeature\b/);
  if (/\bhistoria\b|\buser story\b/.test(words)) return want(/\buser story|historia|product backlog item|requirement\b/);
  if (/\btask\b/.test(words)) return want(/^task$|^tarefa$/);
  return '';
}

/** A primeira letra em maiúscula, o resto como foi dito. */
const sentence = (text: string): string => (text ? text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1) : text);

/**
 * O título que a fala dá, sem o "registra uma atividade para mim de": o começo
 * é achado na versão sem acentos, que tem o mesmo tamanho (cada letra acentuada
 * perde só o acento), e cortado da fala original.
 */
export function titleFromSpeech(said: string): string {
  const clean = said.normalize('NFC').replace(/\s+/g, ' ').trim();
  const lower = clean
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    // A pontuação entre as palavras ("pô, registra aí, para mim") vira espaço: o tamanho continua o mesmo.
    .replace(/[,;:!?.]/g, ' ');
  const cut = lower.length === clean.length ? (LEAD_IN.exec(lower)?.[0].length ?? 0) : 0;
  const rest = clean.slice(cut).trim() || clean;
  const first = rest.split(/(?<=[.!?])\s+/)[0] ?? rest;
  return sentence(first.replace(/[.!?,;:\s]+$/, '').trim()).slice(0, 160);
}

/** Sem a IA: um card só, com o título tirado da fala e o tipo que ela disser. */
export function plainSpokenCards(said: string, types: readonly string[]): SpokenCard[] {
  const title = titleFromSpeech(said);
  if (!title) return [];
  const words = plain(said);
  return [{ id: 'c1', title, summary: said.trim(), acceptance: [], type: typeSaid(words, types), hours: HOURS_DEFAULT }];
}

/* ----------------------------------------------------- a resposta da IA */

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * A resposta da IA, conferida: só tipos que o projeto tem, pais que existem (ou
 * um card de antes no próprio rascunho) e no máximo `MAX_SPOKEN_CARDS`.
 * `null` quando não dá para aproveitar nada.
 */
export function readSpokenAnswer(value: unknown, types: readonly string[], parents: readonly ParentOption[], board?: BoardPattern): { cards: SpokenCard[] } | null {
  if (!value || typeof value !== 'object') return null;
  const list = (value as { cards?: unknown }).cards;
  if (!Array.isArray(list)) return null;
  const known = new Map(types.map((type) => [type.toLowerCase(), type]));
  const parentIds = new Set(parents.map((parent) => parent.id));
  const cards: SpokenCard[] = [];
  for (const raw of list.slice(0, MAX_SPOKEN_CARDS)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const title = text(entry['title'], 160);
    if (!title) continue;
    const id = `c${cards.length + 1}`;
    const typeName = typeof entry['type'] === 'string' ? (known.get(entry['type'].toLowerCase()) ?? '') : '';
    const acceptance = Array.isArray(entry['acceptance'])
      ? entry['acceptance']
          .map((line) => text(line, 300))
          .filter(Boolean)
          .slice(0, 10)
      : [];
    const under = entry['parent'];
    const card = entry['parentCard'];
    // O pai do próprio rascunho conta pela posição (de 1), e só vale um card de antes.
    const parent: SpokenParent | undefined =
      typeof under === 'number' && Number.isInteger(under) && under >= 1 && under <= cards.length
        ? { kind: 'draft', id: `c${under}` }
        : typeof card === 'number' && parentIds.has(card)
          ? { kind: 'card', id: card }
          : undefined;
    cards.push({
      id,
      title,
      summary: typeof entry['summary'] === 'string' ? entry['summary'].trim().slice(0, 4000) : '',
      acceptance,
      type: typeName,
      ...(parent ? { parent } : {}),
      ...withHours(extrasOf(entry, board)),
    });
  }
  return cards.length > 0 ? { cards } : null;
}

/** Todo card que não é um card de cima proposto leva horas: sem a estimativa da IA, o padrão. */
const withHours = (extras: Partial<SpokenCard>): Partial<SpokenCard> => (extras.proposed || extras.hours !== undefined ? extras : { ...extras, hours: HOURS_DEFAULT });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const longText = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/**
 * O que a IA preencheu além do texto, conferido com o board: a descrição no
 * padrão, só tags (novas ou do time), uma sprint que o time tem, datas válidas
 * (o fim nunca antes do início) e um esforço positivo.
 */
function extrasOf(entry: Record<string, unknown>, board: BoardPattern | undefined): Partial<SpokenCard> {
  const out: Partial<SpokenCard> = {};
  const asked = longText(entry['asked'], 1500);
  const done = longText(entry['done'], 1500);
  const next = longText(entry['next'], 600);
  const rawProgress = entry['progress'];
  const progress = typeof rawProgress === 'number' && Number.isFinite(rawProgress) ? Math.max(0, Math.min(100, Math.round(rawProgress))) : 0;
  if (asked || done || next) out.story = { asked, done, next, progress };
  if (Array.isArray(entry['tags'])) {
    const known = new Map((board?.tags ?? []).map((tag) => [tag.toLowerCase(), tag]));
    const tags = entry['tags']
      .map((tag) => text(tag, 60).replace(/;/g, ' '))
      .filter(Boolean)
      .map((tag) => known.get(tag.toLowerCase()) ?? tag);
    const unique = [...new Set(tags)].slice(0, 6);
    if (unique.length > 0) out.tags = unique;
  }
  const iteration = typeof entry['iteration'] === 'string' ? board?.iterations.find((each) => each.path === entry['iteration'] || each.name === entry['iteration']) : undefined;
  if (iteration) out.iteration = iteration.path;
  const start = typeof entry['start'] === 'string' && DAY.test(entry['start']) ? entry['start'] : undefined;
  const target = typeof entry['target'] === 'string' && DAY.test(entry['target']) ? entry['target'] : undefined;
  if (start) out.start = start;
  if (target && (!start || target >= start)) out.target = target;
  const hours = entry['hours'];
  // Regra do João (16/12): sempre em horas, em número par (8, 10, 12, 16, 24...), como uma pessoa faria sem IA, com folga.
  if (typeof hours === 'number' && Number.isFinite(hours) && hours > 0) out.hours = snapHours(hours);
  if (entry['proposed'] === true) out.proposed = true;
  const effort = entry['effort'];
  if (typeof effort === 'number' && Number.isFinite(effort) && effort > 0 && effort <= 1000) out.effort = Math.round(effort * 10) / 10;
  return out;
}

/* ------------------------------------------------- o rascunho conferido */

/**
 * O rascunho como a pessoa deixou, pronto para criar: sem cards sem título,
 * com os ids pela posição e cada pai apontando para um card de antes (um pai
 * que saiu, ou que ficou depois, deixa o card solto no board).
 */
export function cleanSpokenCards(cards: readonly SpokenCard[]): SpokenCard[] {
  const kept = cards
    .map((card) => ({
      ...card,
      title: card.title.replace(/\s+/g, ' ').trim().slice(0, 160),
      summary: card.summary.trim(),
      acceptance: card.acceptance.map((line) => line.trim()).filter(Boolean),
      ...(card.tags ? { tags: [...new Set(card.tags.map((tag) => tag.replace(/;/g, ' ').trim()).filter(Boolean))] } : {}),
      ...(card.hours !== undefined ? { hours: snapHours(card.hours) } : {}),
    }))
    .filter((card) => card.title)
    .slice(0, MAX_SPOKEN_CARDS);
  const ids = new Map(kept.map((card, index) => [card.id, `c${index + 1}`]));
  return kept.map((card, index) => {
    const id = `c${index + 1}`;
    const { parent, ...rest } = card;
    if (!parent) return { ...rest, id };
    if (parent.kind === 'card') return { ...rest, id, parent };
    const to = ids.get(parent.id);
    const before = to && Number(to.slice(1)) - 1 < index;
    return before ? { ...rest, id, parent: { kind: 'draft', id: to } } : { ...rest, id };
  });
}

/** O texto que vai para "Minhas tarefas" quando o Azure não está ligado: o título e o resto. */
export function inboxTextOf(card: SpokenCard, parentTitle?: string): string {
  return [
    card.title,
    card.summary && card.summary !== card.title ? storyText(card.summary, card.story) : card.story ? storyText('', card.story) : '',
    card.acceptance.length > 0 ? card.acceptance.map((line) => `- ${line}`).join('\n') : '',
    parentTitle ? `(dentro de: ${parentTitle})` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
