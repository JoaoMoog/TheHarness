import type { CardFieldChange } from './cards';
import { escapeHtml } from './cards';

/**
 * O padrão do board: como o time preenche os cards que cria. O Maestro lê os
 * cards mais novos da área do time (só leitura) e as sprints dele, e tira daí
 * o que um card novo precisa ter para ficar igual aos outros: as tags que o
 * time usa, a sprint de agora, se o time põe datas de início e fim, onde fica
 * o esforço (Story Points, Effort...) e os campos que quase todo card tem com
 * o mesmo valor (um "Sistema" ou "Value Area" da empresa, por exemplo).
 */

/** Um card do time como o Azure guarda: só os campos que vieram preenchidos. */
export interface BoardSample {
  type: string;
  title: string;
  fields: Readonly<Record<string, unknown>>;
}

/** Uma sprint do time. */
export interface BoardIteration {
  /** "Pagamentos\\Sprint 42", como vai no card. */
  path: string;
  name: string;
  /** "2026-12-08". */
  start?: string;
  finish?: string;
  /** `current` é a de agora; `future` as próximas. */
  when: 'current' | 'future';
}

/** Um campo que quase todo card do time tem com o mesmo valor. */
export interface BoardHabit {
  field: string;
  /** Como a pessoa lê: "Value Area", "Sistema". */
  label: string;
  value: string | number;
  /** Em quantos dos cards lidos ele aparece com esse valor (0–1). */
  share: number;
}

export interface BoardPattern {
  /** Quantos cards do time foram lidos para tirar o padrão. */
  read: number;
  /** As tags do time, das mais usadas para as menos. */
  tags: string[];
  /** A sprint de agora e as próximas. */
  iterations: BoardIteration[];
  /** Se o time costuma pôr início e fim nos cards. */
  dates: boolean;
  /** O campo de esforço que o time preenche, e o valor mais comum. */
  effort?: { field: string; label: string; typical: number };
  /** Os campos que vão sempre iguais (preenchidos sozinhos, sem a IA). */
  habits: BoardHabit[];
  /** Títulos de cards do time: para a IA escrever no mesmo jeito. */
  titles: string[];
  /**
   * Os cards de cima abertos no board (Iniciativas, Épicos, Features), com o
   * pai de cada um: onde um card novo pode ficar. Ausente quando não foi lido.
   */
  containers?: BoardContainer[];
}

/** Um card de cima do board: onde outro card pode ficar. */
export interface BoardContainer {
  id: number;
  type: string;
  title: string;
  parentId?: number;
  /** Um pai já fechado, lido só para a trilha e o filtro: não aparece para escolher. */
  closed?: true;
}

/* ------------------------------------------------- os níveis da árvore */

/**
 * Em que nível da árvore um tipo de card fica: Iniciativa (4) › Épico (3) ›
 * Feature (2) › História, Bug, Quick Win, PBI (1) › Task (0). Um tipo que a
 * empresa inventou fica no nível das histórias.
 */
export function cardLevel(type: string): number {
  const name = type
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  if (/initiative|iniciativa|theme|tema/.test(name)) return 4;
  if (/\bepic|\bepico/.test(name)) return 3;
  if (/feature|funcionalidade/.test(name)) return 2;
  if (/^(task|tarefa)$/.test(name)) return 0;
  return 1;
}

/**
 * Os cards de cima que servem para um card deste tipo: os do nível logo
 * acima (um Bug fica numa Feature), e só sem nenhum desses os de mais acima.
 * Os mais parecidos com o título vêm antes.
 */
export function parentsThatFit<T extends { type: string; title: string; id?: number; parentId?: number }>(type: string, title: string, options: readonly T[]): T[] {
  const level = cardLevel(type || 'User Story');
  const above = options.filter((option) => cardLevel(option.type) > level && !(option as { closed?: true }).closed);
  const next = above.filter((option) => cardLevel(option.type) === level + 1);
  const pool = next.length > 0 ? next : above;
  const words = wordsOf(title);
  // Correção, bug, coisa temporária (RTB) vai para baixo do Épico de RTB: os de RTB ganham dois pontos.
  const rtb = isRtbWork(title);
  const score = (option: T): number =>
    wordsOf(option.title).filter((word) => words.includes(word)).length + (rtb && insideRtb(option, options) ? 2 : 0);
  return pool
    .map((option, index) => ({ option, index, score: score(option) }))
    .sort((a, b) => b.score - a.score || cardLevel(a.option.type) - cardLevel(b.option.type) || a.index - b.index)
    .map((entry) => entry.option);
}

/**
 * Os cards debaixo de um card de cima (filhos, netos...), pelo `parentId` de
 * cada um: para o "Fica dentro de" filtrar por Iniciativa ou Épico.
 */
export function parentsUnder<T extends { id: number; parentId?: number }>(options: readonly T[], ancestorId: number): T[] {
  const byId = new Map(options.map((option) => [option.id, option]));
  const under = (option: T): boolean => {
    const seen = new Set<number>();
    for (let up = option.parentId; up !== undefined && !seen.has(up); up = byId.get(up)?.parentId) {
      if (up === ancestorId) return true;
      seen.add(up);
    }
    return false;
  };
  return options.filter(under);
}

/**
 * Os cards de cima por onde dá para filtrar a lista: as Iniciativas e os
 * Épicos (ou o que estiver acima dos candidatos) que têm algum candidato
 * debaixo. Os de mais acima primeiro, depois pelo nome.
 */
export function parentScopes<T extends { id: number; type: string; title: string; parentId?: number }>(options: readonly T[], candidates: readonly T[]): T[] {
  const floor = Math.min(...candidates.map((each) => cardLevel(each.type)));
  return options
    .filter((option) => cardLevel(option.type) > floor && cardLevel(option.type) >= 3 && candidates.some((each) => parentsUnder([...options], option.id).includes(each)))
    .sort((a, b) => cardLevel(b.type) - cardLevel(a.type) || a.title.localeCompare(b.title, 'pt-BR'));
}

/** Quantos cards de cima vão para a IA escolher: o resto fica na lista para a pessoa. */
export const PARENTS_FOR_AI = 80;

/**
 * Os cards de cima que vão para a IA: só os abertos, primeiro os que dividem
 * palavras com o pedido, depois as Iniciativas e os Épicos (para ela poder
 * encaixar um card grande), e o resto pela ordem do board. Os pais de cada
 * escolhido vão junto, para a IA ver a trilha.
 */
export function parentsForAi<T extends { id: number; type: string; title: string; parentId?: number; closed?: true }>(options: readonly T[], said: string, max = PARENTS_FOR_AI): T[] {
  const open = options.filter((option) => !option.closed);
  if (open.length <= max) return open;
  const words = wordsOf(said);
  // Correção e coisa temporária: os cards de RTB vão junto, para a IA reaproveitar.
  const rtb = isRtbWork(said);
  const scored = open.map((option, index) => ({
    option,
    index,
    score: wordsOf(option.title).filter((word) => words.includes(word)).length + (rtb && insideRtb(option, open) ? 2 : 0),
  }));
  const byScore = scored.filter((each) => each.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  const high = scored.filter((each) => each.score === 0 && cardLevel(each.option.type) >= 3);
  const rest = scored.filter((each) => each.score === 0 && cardLevel(each.option.type) < 3);
  const chosen = new Map<number, T>();
  for (const each of [...byScore.slice(0, Math.ceil(max * 0.6)), ...high, ...byScore, ...rest]) {
    if (chosen.size >= max) break;
    chosen.set(each.option.id, each.option);
  }
  const byId = new Map(open.map((option) => [option.id, option]));
  for (const option of [...chosen.values()]) {
    for (let up = option.parentId, guard = 0; up !== undefined && guard < 6; up = byId.get(up)?.parentId, guard++) {
      const above = byId.get(up);
      if (above && !chosen.has(above.id)) chosen.set(above.id, above);
    }
  }
  return [...chosen.values()];
}

/** Busca no "Fica dentro de": pelo número do card ou por palavras do título, sem acento. */
export function parentMatches(option: { id: number; title: string; type: string }, query: string): boolean {
  const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const words = plain(query).replace(/#/g, ' ').split(/\s+/).filter(Boolean);
  const hay = plain(`${option.id} ${option.type} ${option.title}`);
  return words.every((word) => hay.includes(word));
}

/** As palavras que o título do card e o do card de cima têm em comum: o porquê da sugestão, em poucas palavras. */
export function sharedWords(a: string, b: string, max = 3): string[] {
  const mine = wordsOf(a);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of b.split(/\s+/)) {
    const [word] = wordsOf(raw);
    if (!word || seen.has(word) || !mine.includes(word)) continue;
    seen.add(word);
    out.push(raw.replace(/[^\p{L}\p{N}-]/gu, '').toLowerCase());
    if (out.length >= max) break;
  }
  return out;
}

/* ------------------------------------------------------------ RTB */

/**
 * RTB ("run the business"): correção de bug, ajuste simples, coisa
 * temporária. No board do time fica sempre do mesmo jeito: uma Iniciativa
 * mais genérica › um Épico de RTB › uma Feature por assunto ("RTB: corrigir o
 * fluxo de pagamentos") › as histórias (desenvolvimento, validação,
 * homologação).
 */
const RTB_CARD = /\brtb\b|run the business|sustentacao|manutencao corretiva/;
const RTB_WORK = /\brtb\b|\bbugs?\b|corrig|correc|corret|\berros?\b|ajust|hotfix|tempora|paliativ|quebr|falh|incidente|sustentacao|nao funciona|parou de/;

function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Um card de cima que é de RTB pelo nome ("Épico RTB", "Sustentação", "RTB: ..."). */
export function isRtbCard(title: string): boolean {
  return RTB_CARD.test(plain(title));
}

/** O trabalho é de RTB: correção, bug, erro, ajuste, coisa temporária ou dita como RTB. */
export function isRtbWork(text: string): boolean {
  return RTB_WORK.test(plain(text));
}

/** O card de cima é de RTB, ou fica debaixo de um card de RTB (a Feature dentro do Épico de RTB). */
export function insideRtb<T extends { title: string; id?: number; parentId?: number }>(option: T, options: readonly T[]): boolean {
  if (isRtbCard(option.title)) return true;
  const byId = new Map(options.filter((each) => each.id !== undefined).map((each) => [each.id as number, each]));
  const seen = new Set<number>();
  for (let up = option.parentId; up !== undefined && !seen.has(up); up = byId.get(up)?.parentId) {
    seen.add(up);
    const above = byId.get(up);
    if (!above) break;
    if (isRtbCard(above.title)) return true;
  }
  return false;
}

/**
 * Onde nasce uma Feature de RTB nova: o Épico de RTB aberto que mais divide
 * palavras com o trabalho (ou com a Iniciativa dele). Sem Épico de RTB, nada:
 * aí quem propõe cria "RTB <tema>" dentro da Iniciativa.
 */
export function rtbEpicFor<T extends { id: number; type: string; title: string; parentId?: number; closed?: true }>(title: string, options: readonly T[]): T | undefined {
  const byId = new Map(options.map((each) => [each.id, each]));
  const words = wordsOf(title);
  const score = (option: T): number => {
    const parent = option.parentId !== undefined ? byId.get(option.parentId) : undefined;
    return wordsOf(`${option.title} ${parent?.title ?? ''}`).filter((word) => words.includes(word) && word !== 'rtb').length;
  };
  return options
    .filter((option) => !option.closed && cardLevel(option.type) === 3 && isRtbCard(option.title))
    .map((option, index) => ({ option, index, score: score(option) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)[0]?.option;
}

/**
 * Dois cards de RTB do mesmo assunto: as palavras que dividem (sem contar
 * "rtb" e as de correção). Duas ou mais já contam como parecidos.
 */
export function sameRtbSubject(a: string, b: string): string[] {
  const generic = new Set(['rtb', 'corrigir', 'correcao', 'ajuste', 'ajustar', 'erro', 'bug', 'fluxo']);
  return sharedWords(a, b, 4).filter((word) => !generic.has(plain(word).replace(/s$/, '')));
}

const STOP = new Set(['para', 'com', 'dos', 'das', 'uma', 'que', 'por', 'nos', 'nas', 'sem', 'mais', 'card', 'novo', 'nova']);
function wordsOf(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !STOP.has(word))
    // Plural e singular contam como a mesma palavra ("extrato" e "Extratos").
    .map((word) => (word.length > 4 ? word.replace(/s$/, '') : word));
}

export const START_FIELD = 'Microsoft.VSTS.Scheduling.StartDate';
export const TARGET_FIELD = 'Microsoft.VSTS.Scheduling.TargetDate';
export const TAGS_FIELD = 'System.Tags';
export const ITERATION_FIELD = 'System.IterationPath';

/** Onde cada processo guarda o esforço: Agile (Story Points), Scrum (Effort), CMMI (Size) e horas. */
export const EFFORT_FIELDS: ReadonlyArray<{ field: string; label: string }> = [
  { field: 'Microsoft.VSTS.Scheduling.StoryPoints', label: 'Story Points' },
  { field: 'Microsoft.VSTS.Scheduling.Effort', label: 'Effort' },
  { field: 'Microsoft.VSTS.Scheduling.Size', label: 'Size' },
  { field: 'Microsoft.VSTS.Scheduling.OriginalEstimate', label: 'Estimativa (horas)' },
];

/** Quantos cards do time são lidos, no máximo. */
export const BOARD_SAMPLE_MAX = 40;
/** Um costume só conta quando aparece em tantos dos cards lidos. */
const HABIT_SHARE = 0.6;
const DATES_SHARE = 0.3;
const EFFORT_SHARE = 0.3;
const TAGS_KEPT = 30;
const TITLES_KEPT = 8;
/** Com menos cards que isso, não há padrão: só a sprint. */
const SAMPLE_MIN = 3;

/**
 * Campos que nunca viram costume: os que o Azure preenche sozinho, os que o
 * Maestro já preenche (título, descrição, área, prioridade...) e os que mudam
 * de card para card (datas, pessoas, estado).
 */
const NOT_HABITS = new Set([
  'System.Title',
  'System.Description',
  'System.AreaPath',
  'System.IterationPath',
  'System.Tags',
  'System.State',
  'System.Reason',
  'System.AssignedTo',
  'System.WorkItemType',
  'System.TeamProject',
  'System.Parent',
  'System.BoardColumn',
  'System.BoardColumnDone',
  'System.BoardLane',
  'System.CommentCount',
  'System.History',
  'Microsoft.VSTS.Common.Priority',
  'Microsoft.VSTS.Common.AcceptanceCriteria',
  'Microsoft.VSTS.Common.StackRank',
  'Microsoft.VSTS.Common.BacklogPriority',
  'Microsoft.VSTS.Common.StateChangeDate',
  'Microsoft.VSTS.Common.ActivatedDate',
  'Microsoft.VSTS.Common.ActivatedBy',
  'Microsoft.VSTS.Common.ResolvedDate',
  'Microsoft.VSTS.Common.ResolvedBy',
  'Microsoft.VSTS.Common.ResolvedReason',
  'Microsoft.VSTS.Common.ClosedDate',
  'Microsoft.VSTS.Common.ClosedBy',
  'Microsoft.VSTS.TCM.ReproSteps',
  'Microsoft.VSTS.TCM.SystemInfo',
  'Microsoft.VSTS.Scheduling.RemainingWork',
  'Microsoft.VSTS.Scheduling.CompletedWork',
  START_FIELD,
  TARGET_FIELD,
  'Microsoft.VSTS.Scheduling.DueDate',
  'Microsoft.VSTS.Scheduling.FinishDate',
  ...EFFORT_FIELDS.map((each) => each.field),
]);

/** "Custom.SistemaAfetado" vira "Sistema Afetado"; "Microsoft.VSTS.Common.ValueArea" vira "Value Area". */
export function fieldLabel(field: string): string {
  const last = field.split('.').pop() ?? field;
  return last
    .replace(/_/g, ' ')
    .replace(/([a-zà-ú0-9])([A-Z])/g, '$1 $2')
    .trim();
}

/** Um valor que pode virar costume: texto curto ou número, nunca uma pessoa, data ou HTML. */
function habitValue(value: unknown): string | number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  if (!clean || clean.length > 60 || /[<>]/.test(clean) || /^\d{4}-\d{2}-\d{2}T/.test(clean)) return undefined;
  return clean;
}

const tagsOf = (value: unknown): string[] =>
  typeof value === 'string'
    ? value
        .split(';')
        .map((tag) => tag.trim())
        .filter(Boolean)
    : [];

/** O padrão tirado dos cards do time e das sprints. */
export function boardPatternOf(samples: readonly BoardSample[], iterations: readonly BoardIteration[]): BoardPattern {
  const cards = samples.slice(0, BOARD_SAMPLE_MAX);
  const total = cards.length;
  const upcoming = iterations.filter((each) => each.when === 'current' || each.when === 'future').slice(0, 4);
  const base: BoardPattern = { read: total, tags: [], iterations: upcoming, dates: false, habits: [], titles: cards.slice(0, TITLES_KEPT).map((card) => card.title) };
  if (total < SAMPLE_MIN) return base;

  const tagCount = new Map<string, number>();
  for (const card of cards) for (const tag of new Set(tagsOf(card.fields[TAGS_FIELD]))) tagCount.set(tag, (tagCount.get(tag) ?? 0) + 1);
  const tags = [...tagCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .slice(0, TAGS_KEPT)
    .map(([tag]) => tag);

  const withDates = cards.filter((card) => card.fields[START_FIELD] !== undefined || card.fields[TARGET_FIELD] !== undefined).length;

  let effort: BoardPattern['effort'];
  for (const kind of EFFORT_FIELDS) {
    const values = cards.map((card) => card.fields[kind.field]).filter((value): value is number => typeof value === 'number' && value > 0);
    if (values.length / total < EFFORT_SHARE) continue;
    const counted = new Map<number, number>();
    for (const value of values) counted.set(value, (counted.get(value) ?? 0) + 1);
    const typical = [...counted.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
    effort = { field: kind.field, label: kind.label, typical };
    break;
  }

  const seen = new Map<string, Map<string | number, number>>();
  for (const card of cards) {
    for (const [field, raw] of Object.entries(card.fields)) {
      if (NOT_HABITS.has(field) || /Date$|By$/.test(field)) continue;
      const value = habitValue(raw);
      if (value === undefined) continue;
      const values = seen.get(field) ?? new Map<string | number, number>();
      values.set(value, (values.get(value) ?? 0) + 1);
      seen.set(field, values);
    }
  }
  const habits: BoardHabit[] = [];
  for (const [field, values] of seen) {
    const [value, count] = [...values.entries()].sort((a, b) => b[1] - a[1])[0]!;
    const share = count / total;
    if (share >= HABIT_SHARE) habits.push({ field, label: fieldLabel(field), value, share: Math.round(share * 100) / 100 });
  }
  habits.sort((a, b) => b.share - a.share || a.field.localeCompare(b.field));

  return { ...base, tags, dates: withDates / total >= DATES_SHARE, ...(effort ? { effort } : {}), habits: habits.slice(0, 8) };
}

/** A sprint de agora, quando o time tem. */
export const currentIteration = (pattern: BoardPattern | undefined): BoardIteration | undefined => pattern?.iterations.find((each) => each.when === 'current');

/* -------------------------------------------- o que um card novo ganha */

/** O que o rascunho de um card traz além de título, descrição e critérios. */
export interface CardExtras {
  tags?: readonly string[];
  /** O caminho da sprint. */
  iteration?: string;
  /** "2026-12-16". */
  start?: string;
  target?: string;
  effort?: number;
  /** Horas estimadas para a tarefa toda. */
  hours?: number;
  /** Andamento de 0 a 100: o que falta das horas vai no trabalho restante. */
  progress?: number;
}

export const ORIGINAL_ESTIMATE = 'Microsoft.VSTS.Scheduling.OriginalEstimate';
export const REMAINING_WORK = 'Microsoft.VSTS.Scheduling.RemainingWork';

/** "2026-12-16" para o Azure: meia-noite em UTC. */
const dateValue = (day: string): string | undefined => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T00:00:00Z` : undefined);

/** Junta as tags sem repetir, do jeito que o Azure guarda ("a; b"). */
export function tagsValue(tags: readonly string[]): string {
  const kept: string[] = [];
  for (const tag of tags.map((each) => each.replace(/;/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    if (!kept.some((each) => each.toLowerCase() === tag.toLowerCase())) kept.push(tag.slice(0, 60));
  }
  return kept.join('; ');
}

/**
 * Os campos que um card novo ganha pelo padrão do board: tags, sprint, datas,
 * esforço e os costumes do time. Um campo que o tipo do card não tem fica de
 * fora (`fields` são os do tipo; sem eles, só os System.*); um campo que já
 * está em `already` também.
 */
export function boardFieldsOf(extras: CardExtras, pattern: BoardPattern | undefined, fields: readonly string[] | undefined, already: readonly CardFieldChange[] = []): CardFieldChange[] {
  // Sem a lista de campos do tipo, só os do próprio Azure (System.*): um campo que o tipo não tem faria o Azure recusar o card.
  const has = (field: string): boolean => field.startsWith('System.') || (fields?.includes(field) ?? false);
  const taken = new Set(already.map((change) => change.path));
  const out: CardFieldChange[] = [];
  const put = (field: string, value: string | number | undefined): void => {
    const path = `/fields/${field}`;
    if (value === undefined || value === '' || taken.has(path) || !has(field)) return;
    taken.add(path);
    out.push({ op: 'add', path, value });
  };
  put(TAGS_FIELD, extras.tags ? tagsValue(extras.tags) : undefined);
  put(ITERATION_FIELD, extras.iteration ?? currentIteration(pattern)?.path);
  put(START_FIELD, extras.start ? dateValue(extras.start) : undefined);
  put(TARGET_FIELD, extras.target ? dateValue(extras.target) : undefined);
  if (extras.hours !== undefined && extras.hours > 0) {
    put(ORIGINAL_ESTIMATE, extras.hours);
    put(REMAINING_WORK, Math.round(extras.hours * (1 - Math.max(0, Math.min(100, extras.progress ?? 0)) / 100) * 10) / 10);
  }
  if (extras.effort !== undefined && extras.effort > 0) put(pattern?.effort?.field ?? EFFORT_FIELDS[0]!.field, extras.effort);
  for (const habit of pattern?.habits ?? []) put(habit.field, habit.value);
  return out;
}

/* ------------------------------------------------- a descrição padrão */

/** As partes da descrição padrão de um card criado pelo Maestro. */
export interface CardStory {
  /** O que foi pedido: quem pediu e o quê, em uma a três frases. */
  asked: string;
  /** O que já foi feito (vazio: ainda não começou). */
  done: string;
  /** O que falta, ou o próximo passo. */
  next: string;
  /** Andamento, de 0 a 100. */
  progress: number;
}

export const STORY_HEADINGS = { asked: 'O que foi pedido', done: 'O que foi feito', status: 'Como está', found: 'O que o agente achou', answers: 'Combinado' } as const;

/**
 * O que vai na descrição além das três partes (17/12): quem pediu e o prazo
 * (em "O que foi pedido"), as respostas às perguntas do que faltou
 * ("Combinado") e o que o agente achou e a pessoa deixou ir (onde mexer no
 * código, a tabela do banco, o erro em produção, o card parecido).
 */
export interface StoryMore {
  requester?: string;
  /** "2026-12-19". */
  due?: string;
  answers?: ReadonlyArray<{ question: string; answer: string }>;
  found?: readonly string[];
}

/** "2026-12-19" como a pessoa lê: "19/12/2026". */
const dayText = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? day.split('-').reverse().join('/') : day);

/** A linha de quem pediu e do prazo, que abre "O que foi pedido". */
export function askedBy(more: StoryMore | undefined): string {
  const who = more?.requester?.trim();
  const due = more?.due?.trim();
  return [who ? `Pedido por ${who}` : '', due ? `prazo ${dayText(due)}` : ''].filter(Boolean).join(', ');
}

/** O texto de "Como está": o andamento e o que falta. */
export function statusLine(story: Pick<CardStory, 'progress' | 'next'>): string {
  const progress = Math.max(0, Math.min(100, Math.round(story.progress)));
  const next = story.next.trim();
  return `Andamento: ${progress}%${next ? `. ${next.replace(/[.\s]+$/, '')}.` : ''}`;
}

/** A descrição padrão como texto, para "Minhas tarefas" e para quem lê sem o Azure. */
export function storyText(summary: string, story: CardStory | undefined, more?: StoryMore): string {
  if (!story) return summary.trim();
  const by = askedBy(more);
  return [
    summary.trim(),
    `${STORY_HEADINGS.asked}\n${[by ? `${by}.` : '', story.asked.trim()].filter(Boolean).join(' ') || '—'}`,
    `${STORY_HEADINGS.done}\n${story.done.trim() || 'Ainda não começou.'}`,
    `${STORY_HEADINGS.status}\n${statusLine(story)}`,
    more?.answers?.length ? `${STORY_HEADINGS.answers}\n${more.answers.map((each) => `- ${each.question} ${each.answer}`).join('\n')}` : '',
    more?.found?.length ? `${STORY_HEADINGS.found}\n${more.found.map((line) => `- ${line}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A descrição padrão em HTML, como o Azure mostra: o resumo e três partes com título. */
export function storyHtml(summary: string, story: CardStory, more?: StoryMore): string {
  const paragraph = (text: string): string =>
    text
      .trim()
      .split('\n')
      .map((line) => escapeHtml(line))
      .join('<br>');
  const list = (lines: readonly string[]): string => `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`;
  const by = askedBy(more);
  const asked = [by ? `${by}.` : '', story.asked.trim()].filter(Boolean).join(' ');
  return [
    summary.trim() ? `<p>${paragraph(summary)}</p>` : '',
    `<h3>${STORY_HEADINGS.asked}</h3><p>${paragraph(asked) || '—'}</p>`,
    `<h3>${STORY_HEADINGS.done}</h3><p>${paragraph(story.done) || 'Ainda não começou.'}</p>`,
    `<h3>${STORY_HEADINGS.status}</h3><p>${escapeHtml(statusLine(story))}</p>`,
    more?.answers?.length ? `<h3>${STORY_HEADINGS.answers}</h3>${list(more.answers.map((each) => `${each.question} ${each.answer}`))}` : '',
    more?.found?.length ? `<h3>${STORY_HEADINGS.found}</h3>${list(more.found)}` : '',
  ].join('');
}

/**
 * A descrição com as partes trocadas (ideia 12, "card que se mantém em dia"):
 * "O que foi feito" e "Como está" saem do HTML que está no card e entram os
 * novos; o resto (o resumo, o que foi pedido, o que o agente achou e o que a
 * pessoa escreveu à mão) fica como estava. `null` quando o card não tem a
 * descrição no padrão: aí nada é trocado.
 */
export function withStoryUpdate(html: string, story: Pick<CardStory, 'done' | 'next' | 'progress'>): string | null {
  const section = (heading: string): RegExp => new RegExp(`(<h3[^>]*>\\s*${heading}\\s*</h3>)([\\s\\S]*?)(?=<h3|</div>\\s*$|$)`, 'i');
  const done = section(STORY_HEADINGS.done);
  const status = section(STORY_HEADINGS.status);
  if (!done.test(html) || !status.test(html)) return null;
  const paragraph = (text: string): string =>
    text
      .trim()
      .split('\n')
      .map((line) => escapeHtml(line))
      .join('<br>');
  return html
    .replace(done, (_whole, head: string) => `${head}<p>${paragraph(story.done) || 'Ainda não começou.'}</p>`)
    .replace(status, (_whole, head: string) => `${head}<p>${escapeHtml(statusLine(story))}</p>`);
}

/** O andamento que a descrição no padrão diz ("Andamento: 60%"), ou nada. */
export function progressIn(html: string): number | undefined {
  const found = /Andamento:\s*(\d{1,3})%/.exec(html);
  return found ? Math.min(100, Number(found[1])) : undefined;
}
