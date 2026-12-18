import type { DraftPick } from './pilot';
import type { AttachedFile, CapturedImage, Task } from './model';
import { readFiles } from './attachments';
import { plain } from '../chat/intent';
import { cardLevel, storyText } from './board-pattern';
import type { BoardPattern, CardStory } from './board-pattern';
import { dueFromText, priorityFromText } from './due';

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
  /** 1 é a mais urgente (produção parada); 2 normal; 3 pode esperar. Ausente: 2. */
  priority?: 1 | 2 | 3;
  /** Quem pediu, quando se sabe (a mensagem do Teams, a reunião, a fala). */
  requester?: string;
  /** O prazo que o pedido disse ("até sexta"), "2026-12-19". */
  due?: string;
  /** As tarefas técnicas de dentro (ideia 8, 17/12): criadas como Task, filhas deste card. */
  tasks?: SpokenTask[];
  /** O que o agente achou e a pessoa deixou ir no card (onde mexer, banco, erro, parecidos), uma linha cada. */
  found?: string[];
  /** O que faltou no pedido (ideia 11): até 3 perguntas, com respostas prontas para clicar. */
  questions?: SpokenQuestion[];
  /** O costume da pessoa que o Maestro aplicou neste card (ideia 8 do piloto): o tipo ou o card de cima de sempre. */
  learned?: { habitId: string; text: string };
}

/** Uma tarefa técnica dentro do card: vira um card do tipo Task, filho dele. */
export interface SpokenTask {
  title: string;
  /** Horas, sempre em número par (regra do João). */
  hours: number;
  /** `db-h` e `db-n`: os pacotes de script de homologação e de produção; `sre`: o pedido ao SRE. */
  kind: SpokenTaskKind;
  /** O texto pronto (o pedido ao SRE, o que o script faz). */
  note?: string;
}

export type SpokenTaskKind = 'dev' | 'test' | 'db-h' | 'db-n' | 'sre' | 'other';
export const SPOKEN_TASK_KINDS: readonly SpokenTaskKind[] = ['dev', 'test', 'db-h', 'db-n', 'sre', 'other'];

/** Uma pergunta do que faltou no pedido, com respostas prontas. A escolhida vai para a descrição. */
export interface SpokenQuestion {
  text: string;
  options: string[];
  /** O que a pessoa respondeu (uma das opções ou escrita). Sem resposta: vira comentário para quem pediu. */
  answer?: string;
}

/** Um card que já existe e pode ser o pai: uma Feature, um Épico, uma história... */
export interface ParentOption {
  id: number;
  type: string;
  title: string;
  /** O card de cima dele, quando se sabe: para mostrar a trilha. */
  parentId?: number;
  /** Um card de cima já fechado: só para a trilha e o filtro, nunca para escolher. */
  closed?: true;
}

/** O rascunho dos cards, para conferir antes de criar. */
export interface SpokenDraft {
  /** O que a pessoa disse, como texto. */
  said: string;
  systemId?: string;
  cards: SpokenCard[];
  /** O que a IA (e os costumes) escolheram em cada card antes de a pessoa mexer: comparado no "Criar", vira costume (`domain/tasks/pilot`). */
  picked?: DraftPick;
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
  /** Os prints que vieram com o pedido (ideia 3): vão anexados ao primeiro card criado. */
  images?: CapturedImage[];
  /** Os outros anexos do pedido (17/12): vão anexados ao primeiro card, com o nome que tinham; sem arquivo, o link. */
  files?: AttachedFile[];
  /**
   * Os pedidos repetidos que a pessoa juntou a este (ideia 4): criado o card,
   * eles saem de "Minhas tarefas" também, e quem pediu entra em "O que foi pedido".
   */
  joined?: string[];
  /** De onde o rascunho veio, quando foi o Maestro que o deixou pronto (ideia 1). */
  from?: DraftSource;
  /** O pedido do "Para aprovar" de onde o rascunho saiu: criado o card, ele fica resolvido. */
  requestId?: string;
}

/** De onde veio um rascunho que o Maestro deixou pronto: um pedido do Teams, uma sessão grande do VS Code, um erro em produção ou uma reunião. */
export type DraftSource = 'teams' | 'vscode' | 'incident' | 'meeting' | 'request';

/** O que foi criado: um por card do rascunho, na mesma ordem. */
export interface SpokenCreated {
  draftId: string;
  title: string;
  /** No Azure: o número e a página do card. Fora dele: o pedido guardado em "Minhas tarefas". */
  cardId?: number;
  url?: string;
  inboxId?: string;
  /** Uma tarefa técnica de dentro de um card do rascunho (ideia 8). */
  child?: true;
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

/**
 * Quantos cards de cima o rascunho guarda, somando o board e as tarefas: a
 * lista do "Fica dentro de" tem paginação e busca, então cabe o board todo.
 * Para a IA vai só um pedaço (`parentsForAi`).
 */
export const MAX_BOARD_PARENTS = 1500;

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
  // Pelo nome do nível, ou pelo tamanho que a pessoa diz (17/12): projeto grande demais é Iniciativa, projeto grande é Épico.
  if (/\biniciativa\b|\binitiative\b|projeto (muito|enorme|gigante|grande demais)|grande demais/.test(words)) return want(/initiative|iniciativa/) || want(/\bepic|epico\b/);
  if (/\bepico\b|\bepic\b|projeto grande/.test(words)) return want(/\bepic|epico\b/);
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
  const parentIds = new Set(parents.filter((parent) => !parent.closed).map((parent) => parent.id));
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
  const priority = entry['priority'];
  if (priority === 1 || priority === 2 || priority === 3) out.priority = priority;
  const requester = text(entry['requester'], 80);
  if (requester) out.requester = requester;
  const due = typeof entry['due'] === 'string' && DAY.test(entry['due']) ? entry['due'] : undefined;
  if (due) out.due = due;
  const tasks = readTasks(entry['tasks']);
  if (tasks.length > 0 && !out.proposed) out.tasks = tasks;
  const questions = readQuestions(entry['questions']);
  if (questions.length > 0) out.questions = questions;
  return out;
}

/** As tarefas técnicas que a IA propôs: com título, em horas pares, no máximo `MAX_SPOKEN_TASKS`. */
function readTasks(value: unknown): SpokenTask[] {
  if (!Array.isArray(value)) return [];
  const out: SpokenTask[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const title = text(entry['title'], 160);
    if (!title) continue;
    const hours = typeof entry['hours'] === 'number' && Number.isFinite(entry['hours']) && entry['hours'] > 0 ? snapHours(entry['hours']) : HOURS_MIN * 2;
    const kind = SPOKEN_TASK_KINDS.includes(entry['kind'] as SpokenTaskKind) ? (entry['kind'] as SpokenTaskKind) : 'other';
    const note = longText(entry['note'], 1200);
    out.push({ title, hours, kind, ...(note ? { note } : {}) });
    if (out.length >= MAX_SPOKEN_TASKS) break;
  }
  return out;
}

/** As perguntas do que faltou: com texto, de duas a quatro respostas curtas, no máximo três. */
function readQuestions(value: unknown): SpokenQuestion[] {
  if (!Array.isArray(value)) return [];
  const out: SpokenQuestion[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const question = text(entry['text'], 200);
    const options = Array.isArray(entry['options'])
      ? [...new Set(entry['options'].map((option) => text(option, 60)).filter(Boolean))].slice(0, 4)
      : [];
    if (!question || options.length < 2) continue;
    out.push({ text: question, options });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

/* ------------------------------------------ o que as regras completam */

/** Quantas tarefas técnicas um card leva, no máximo. */
export const MAX_SPOKEN_TASKS = 8;
/** Quantas perguntas o rascunho faz, no máximo: mais que isso cansa. */
export const MAX_QUESTIONS = 3;

/** Fala de mudança no banco (tabela, coluna, script, dados): pede pacote H (homologação) e N (produção). */
const DB_WORDS = /\b(banco( de dados)?|tabela|tabelas|coluna|colunas|script|migration|migracao|indice|procedure|trigger|view|insert|update|delete|alter table|dados)\b/;
/** Fala de infraestrutura (servidor, fila, DNS, AWS...): pede um SRE. */
const INFRA_WORDS = /\b(infra|infraestrutura|servidor|servidores|dns|certificado|fila|sqs|sns|lambda|api gateway|cloudformation|vpc|load balancer|balanceador|kubernetes|cluster|permissao (na|da) aws|iam|bucket|s3|cloudfront|rede|firewall|security group|porta liberada|liberar (a )?porta|vpn)\b/;

export const touchesDatabase = (text: string): boolean => DB_WORDS.test(plain(text));
export const touchesInfra = (text: string): boolean => INFRA_WORDS.test(plain(text));

/**
 * As tarefas que as regras do time pedem, mesmo sem a IA: mudança de banco
 * sobe em pacote de script "H" em homologação e "N" em produção (o dev faz),
 * e coisa de infra precisa chamar um SRE. Só entram as que ainda não estão.
 */
export function teamTasksFor(card: Pick<SpokenCard, 'title' | 'summary' | 'tasks' | 'proposed' | 'type'>, said = ''): SpokenTask[] {
  // Num card de cima (Feature, Épico, Iniciativa) as tarefas técnicas ficam nas histórias de dentro, não nele.
  if (card.proposed || /^(task|tarefa)$/i.test(card.type.trim()) || cardLevel(card.type) >= 2) return card.tasks ?? [];
  const words = `${card.title} ${card.summary} ${said}`;
  const have = card.tasks ?? [];
  const has = (kind: SpokenTaskKind): boolean => have.some((task) => task.kind === kind);
  const add: SpokenTask[] = [];
  if (touchesDatabase(words)) {
    if (!has('db-h')) add.push({ title: `Script H (homologação): ${card.title}`, hours: 2, kind: 'db-h', note: 'Pacote de script "H" para subir em homologação (OAT), com o script revisado e a volta.' });
    if (!has('db-n')) add.push({ title: `Script N (produção): ${card.title}`, hours: 2, kind: 'db-n', note: 'Pacote de script "N" para subir em produção, igual ao que passou em homologação.' });
  }
  if (touchesInfra(words) && !has('sre')) {
    add.push({
      title: `Pedir ao SRE: ${card.title}`,
      hours: 2,
      kind: 'sre',
      note: `Olá! Preciso de apoio de infraestrutura para "${card.title}". ${card.summary.trim().slice(0, 300)}`.trim(),
    });
  }
  return [...have, ...add].slice(0, MAX_SPOKEN_TASKS);
}

/** As horas de todas as tarefas de dentro. */
export const tasksHours = (tasks: readonly SpokenTask[] | undefined): number => (tasks ?? []).reduce((sum, task) => sum + task.hours, 0);

/**
 * Quem pediu, o prazo e a prioridade pelas regras (ideia 9), quando a IA não
 * disse: a prioridade pelas palavras ("urgente", "parado em produção"), o
 * prazo pela data que o texto cita ("até sexta").
 */
export function rulesPeople(card: SpokenCard, said: string, now: Date, known: { requester?: string; due?: string; priority?: 1 | 2 | 3 } = {}): SpokenCard {
  const words = `${said} ${card.title} ${card.summary}`;
  const priority = card.priority ?? known.priority ?? priorityFromText(words);
  const due = card.due ?? known.due ?? dueFromText(said, now);
  const requester = card.requester ?? known.requester;
  return { ...card, priority, ...(due ? { due } : {}), ...(requester ? { requester } : {}) };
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
      ...(card.tasks
        ? { tasks: card.tasks.map((task) => ({ ...task, title: task.title.replace(/\s+/g, ' ').trim().slice(0, 160), hours: snapHours(task.hours) })).filter((task) => task.title).slice(0, MAX_SPOKEN_TASKS) }
        : {}),
      ...(card.found ? { found: card.found.map((line) => line.trim()).filter(Boolean) } : {}),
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

/* ------------------------------------------- rascunho guardado (ideia 1) */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown, max: number): string | undefined => (typeof value === 'string' ? value.slice(0, max) : undefined);
const strings = (value: unknown, max: number, count: number): string[] | undefined =>
  Array.isArray(value)
    ? value
        .filter((each): each is string => typeof each === 'string')
        .map((each) => each.slice(0, max))
        .slice(0, count)
    : undefined;
const STORED_DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (value: unknown): string | undefined => (typeof value === 'string' && STORED_DAY.test(value) ? value : undefined);
const positive = (value: unknown, max: number): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? value : undefined);

function storedCard(value: unknown): SpokenCard | null {
  if (!isObject(value)) return null;
  const id = str(value['id'], 20);
  const title = str(value['title'], 160);
  if (!id || !title) return null;
  const parentRaw = value['parent'];
  const parent: SpokenParent | undefined = isObject(parentRaw)
    ? parentRaw['kind'] === 'draft' && typeof parentRaw['id'] === 'string'
      ? { kind: 'draft', id: parentRaw['id'].slice(0, 20) }
      : parentRaw['kind'] === 'card' && typeof parentRaw['id'] === 'number' && Number.isInteger(parentRaw['id']) && parentRaw['id'] > 0
        ? { kind: 'card', id: parentRaw['id'] }
        : undefined
    : undefined;
  const storyRaw = value['story'];
  const story: CardStory | undefined = isObject(storyRaw)
    ? { asked: str(storyRaw['asked'], 4000) ?? '', done: str(storyRaw['done'], 4000) ?? '', next: str(storyRaw['next'], 4000) ?? '', progress: positive(storyRaw['progress'], 100) ?? 0 }
    : undefined;
  const priority = value['priority'] === 1 || value['priority'] === 2 || value['priority'] === 3 ? value['priority'] : undefined;
  const tasks = Array.isArray(value['tasks'])
    ? value['tasks'].flatMap((raw): SpokenTask[] => {
        if (!isObject(raw)) return [];
        const taskTitle = str(raw['title'], 160);
        const kind = SPOKEN_TASK_KINDS.find((each) => each === raw['kind']) ?? 'other';
        const note = str(raw['note'], 2000);
        return taskTitle ? [{ title: taskTitle, hours: snapHours(positive(raw['hours'], HOURS_MAX) ?? HOURS_MIN), kind, ...(note ? { note } : {}) }] : [];
      })
    : undefined;
  const questions = Array.isArray(value['questions'])
    ? value['questions'].flatMap((raw): SpokenQuestion[] => {
        if (!isObject(raw)) return [];
        const question = str(raw['text'], 300);
        const answer = str(raw['answer'], 300);
        return question ? [{ text: question, options: strings(raw['options'], 120, 4) ?? [], ...(answer ? { answer } : {}) }] : [];
      })
    : undefined;
  const tags = strings(value['tags'], 80, 20);
  const found = strings(value['found'], 400, 12);
  const iteration = str(value['iteration'], 300);
  const requester = str(value['requester'], 120);
  const effort = positive(value['effort'], 1000);
  const hours = positive(value['hours'], HOURS_MAX);
  return {
    id,
    title,
    summary: str(value['summary'], 8000) ?? '',
    acceptance: strings(value['acceptance'], 300, 10) ?? [],
    type: str(value['type'], 120) ?? '',
    ...(parent ? { parent } : {}),
    ...(story ? { story } : {}),
    ...(tags ? { tags } : {}),
    ...(iteration ? { iteration } : {}),
    ...(day(value['start']) ? { start: day(value['start'])! } : {}),
    ...(day(value['target']) ? { target: day(value['target'])! } : {}),
    ...(effort !== undefined ? { effort } : {}),
    ...(hours !== undefined ? { hours } : {}),
    ...(value['proposed'] === true ? { proposed: true as const } : {}),
    ...(priority ? { priority } : {}),
    ...(requester ? { requester } : {}),
    ...(day(value['due']) ? { due: day(value['due'])! } : {}),
    ...(tasks && tasks.length > 0 ? { tasks: tasks.slice(0, MAX_SPOKEN_TASKS) } : {}),
    ...(found && found.length > 0 ? { found } : {}),
    ...(questions && questions.length > 0 ? { questions: questions.slice(0, MAX_QUESTIONS) } : {}),
  };
}

const DRAFT_SOURCES: readonly DraftSource[] = ['teams', 'vscode', 'incident', 'meeting', 'request'];

/**
 * O rascunho que o Maestro deixou pronto e guardou no "Para aprovar" (ideia 1),
 * lido de volta do disco. Vai sem as listas grandes (pais, tipos, padrão do
 * board): o modal lê de novo ao abrir, e o "Criar" lê o padrão se faltar.
 */
export function readStoredDraft(value: unknown): SpokenDraft | null {
  if (!isObject(value)) return null;
  const said = str(value['said'], 2000);
  const cards = Array.isArray(value['cards']) ? value['cards'].map(storedCard).filter((card): card is SpokenCard => card !== null).slice(0, MAX_SPOKEN_CARDS) : [];
  if (said === undefined || cards.length === 0) return null;
  const goes = value['goes'] === 'inbox' ? 'inbox' : 'azure';
  const by = value['by'] === 'rules' || value['by'] === 'kept' ? value['by'] : 'ai';
  const systemId = str(value['systemId'], 200);
  const inboxId = str(value['inboxId'], 200);
  const taskId = str(value['taskId'], 200);
  const from = DRAFT_SOURCES.find((each) => each === value['from']);
  const images = Array.isArray(value['images'])
    ? value['images'].flatMap((raw): CapturedImage[] => (isObject(raw) && typeof raw['src'] === 'string' && raw['src'].startsWith('harness-img://') ? [{ src: raw['src'].slice(0, 300), width: positive(raw['width'], 20_000) ?? 0, height: positive(raw['height'], 20_000) ?? 0 }] : [])).slice(0, 3)
    : [];
  const files = readFiles(value['files'])?.filter((file) => !file.src || file.src.startsWith('harness-img://'));
  return {
    said,
    cards,
    by,
    goes,
    types: [],
    parents: [],
    ...(files?.length ? { files } : {}),
    ...(systemId ? { systemId } : {}),
    ...(value['known'] === true ? { known: true as const } : {}),
    ...(inboxId ? { inboxId } : {}),
    ...(taskId ? { taskId } : {}),
    ...(from ? { from } : {}),
    ...(images.length > 0 ? { images } : {}),
  };
}

/** O rascunho para guardar: sem as listas grandes, que se leem de novo. */
export function storableDraft(draft: SpokenDraft): SpokenDraft {
  const { board: _board, boardOf: _boardOf, parents: _parents, types: _types, credits: _credits, model: _model, ...rest } = draft;
  return { ...rest, parents: [], types: [] };
}
