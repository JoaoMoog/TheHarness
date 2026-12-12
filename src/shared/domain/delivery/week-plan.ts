import type { BrainNote } from '../brain/model';
import type { SystemDef, RepositoryDef } from '../model';
import type { TeamActivity } from './team';
import { teamPeople } from './team';
import { pickNotes } from '../brain/brain-search';
import { stemsOf } from '../brain/brain';

/**
 * O plano de quem faz o quê na semana: o Maestro olha os cards a fazer, vê
 * quais mexem na mesma parte do código (pelo Cérebro: as notas de "onde
 * mexer" dizem as pastas) ou dependem um do outro, e sugere o que pode andar
 * junto e com quem (pelo que cada pessoa mexeu nas últimas semanas, lido das
 * branches do time). É uma sugestão: ninguém é designado sem a pessoa
 * confirmar, card por card.
 */

/** Um card a fazer, como o plano lê. */
export interface PlanCard {
  id: number;
  title: string;
  type: string;
  summary: string;
  systemId?: string;
  /** Com quem o card está hoje no Azure. */
  assignedTo?: string;
  url: string;
  /** "2026-12-15", quando o card tem prazo. */
  dueOn?: string;
  priority?: number;
}

/** A parte do código em que um card deve mexer: `repositório/pasta`. */
export type PlanArea = string;

export interface PlanItem {
  cardId: number;
  /** As pastas onde o card deve mexer, pelo Cérebro. Vazio: o Cérebro não sabe. */
  areas: PlanArea[];
  /** Quem o plano sugere (quem mais mexeu nessas pastas), ou ninguém. */
  person?: string;
  /** Por que essa pessoa, numa frase. */
  why?: string;
  /** Os cards que esbarram neste (mesma pasta): melhor com a mesma pessoa ou um depois do outro. */
  clashes: number[];
  /** Em que leva ele entra: 1 começa já; 2 depois de algum da 1 (por esbarrar nele). */
  wave: number;
}

export interface WeekPlan {
  at: string;
  /** Segunda-feira da semana do plano ("2026-12-14"). */
  week: string;
  cards: PlanCard[];
  items: PlanItem[];
  /** As pessoas que o plano considerou, com quantos cards cada uma recebeu. */
  people: Array<{ name: string; cards: number }>;
  /** Em poucas frases: o que anda junto e o cuidado da semana. */
  summary?: string;
  by: 'ai' | 'rules';
  /** O que ficou de fora e por quê (sem time lido, sem Cérebro...). */
  notes: string[];
  /** Os cards cuja sugestão a pessoa já levou ao Azure (o card passou a ser de quem foi sugerido). */
  assigned?: number[];
  credits?: number;
  model?: string;
}

/** Quantos cards, no máximo, o plano sugere a uma pessoa na semana. */
export const PLAN_MAX_PER_PERSON = 4;
/** Quantos cards o plano lê, no máximo. */
export const PLAN_MAX_CARDS = 40;

/** A pasta de um caminho, até dois níveis: o suficiente para "mexe na mesma parte". */
export function areaOf(repository: string, path: string): PlanArea {
  const parts = path.replace(/^\/+/, '').split('/').filter(Boolean);
  const folder = parts.length > 1 ? parts.slice(0, Math.min(2, parts.length - 1)).join('/') : '';
  return folder ? `${repository}/${folder}` : repository;
}

/** As pastas de que o Cérebro fala para este card: as notas de "onde mexer" e as regras que citam arquivos. */
export function areasOf(card: PlanCard, notes: readonly BrainNote[], repositories: readonly RepositoryDef[]): PlanArea[] {
  const picked = pickNotes(notes, { systemId: card.systemId, repositoryIds: [], text: `${card.title}\n${card.summary}` });
  const areas = new Set<PlanArea>();
  for (const note of picked) {
    if (note.paths.length === 0) continue;
    const repository = repositories.find((each) => note.repositoryIds.includes(each.id))?.name ?? note.repositoryIds[0] ?? '';
    for (const path of note.paths) areas.add(areaOf(repository, path));
  }
  return [...areas].slice(0, 6);
}

/** As palavras de um caminho ("src/Boletos/SegundaVia.cs" → boleto, segunda, via). */
const pathStems = (path: string): string[] => stemsOf(path.replace(/\.[a-z0-9]+$/i, '').replace(/([a-zà-ú])([A-Z])/g, '$1 $2').replace(/[/_.-]+/g, ' '));

/**
 * Quando o Cérebro não sabe, as pastas em que o time mexe e cujo nome está no
 * card ("boleto" no título acha src/Boletos): melhor que nada, e só pastas.
 */
export function areasByName(card: PlanCard, team: TeamActivity | undefined): PlanArea[] {
  const words = new Set(stemsOf(card.title).filter((stem) => stem.length >= 4));
  if (words.size === 0) return [];
  const areas = new Set<PlanArea>();
  for (const branch of team?.branches ?? []) {
    for (const path of branch.files) {
      const folder = path.split('/').slice(0, -1).join('/');
      if (pathStems(folder).some((stem) => words.has(stem))) areas.add(areaOf(branch.repository, path));
    }
  }
  return [...areas].slice(0, 4);
}

/** Quem mexeu em cada pasta nas últimas semanas, com quantos arquivos. */
export function whoKnows(team: TeamActivity | undefined): Map<PlanArea, Map<string, number>> {
  const out = new Map<PlanArea, Map<string, number>>();
  for (const person of teamPeople(team, { includeMine: true })) {
    for (const branch of person.branches) {
      for (const path of branch.files) {
        const area = areaOf(branch.repository, path);
        const counts = out.get(area) ?? new Map<string, number>();
        counts.set(person.name, (counts.get(person.name) ?? 0) + 1);
        out.set(area, counts);
      }
    }
  }
  return out;
}

const sharesArea = (a: readonly PlanArea[], b: readonly PlanArea[]): boolean => a.some((area) => b.some((other) => area === other || area.startsWith(`${other}/`) || other.startsWith(`${area}/`)));

/** Dois cards falam da mesma coisa (sem o Cérebro saber a pasta): o mesmo sistema e várias palavras em comum. */
function sameSubject(a: PlanCard, b: PlanCard): boolean {
  if (!a.systemId || a.systemId !== b.systemId) return false;
  const words = new Set(stemsOf(a.title));
  return stemsOf(b.title).filter((stem) => words.has(stem)).length >= 2;
}

/**
 * O plano pelas regras: para cada card, as pastas (Cérebro) e quem mais mexeu
 * nelas (time); cards que esbarram vão para a mesma pessoa quando dá, ou para
 * a leva seguinte; ninguém recebe mais que o máximo da semana.
 */
export function planWeek(input: {
  cards: readonly PlanCard[];
  notes: readonly BrainNote[];
  repositories: readonly RepositoryDef[];
  systems: readonly SystemDef[];
  team: TeamActivity | undefined;
  at: string;
  week: string;
}): WeekPlan {
  const cards = [...input.cards]
    .sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9) || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.id - b.id)
    .slice(0, PLAN_MAX_CARDS);
  const areas = new Map(
    cards.map((card) => {
      const fromBrain = areasOf(card, input.notes, input.repositories);
      return [card.id, fromBrain.length > 0 ? fromBrain : areasByName(card, input.team)];
    }),
  );
  const knows = whoKnows(input.team);
  const people = teamPeople(input.team, { includeMine: true }).map((person) => person.name);
  const load = new Map(people.map((name) => [name, 0]));
  const items: PlanItem[] = [];

  const clashesOf = (card: PlanCard): number[] =>
    cards.filter((other) => other.id !== card.id && (sharesArea(areas.get(card.id)!, areas.get(other.id)!) || sameSubject(card, other))).map((other) => other.id);

  for (const card of cards) {
    const mine = areas.get(card.id)!;
    const clashes = clashesOf(card);
    // Quem já pegou um card que esbarra neste fica com ele (sem duas pessoas na mesma pasta).
    const partner = items.find((item) => clashes.includes(item.cardId) && item.person && (load.get(item.person) ?? 0) < PLAN_MAX_PER_PERSON);
    let person = partner?.person;
    let why: string | undefined = partner ? 'clash' : undefined;
    if (!person) {
      const scores = new Map<string, number>();
      for (const area of mine) for (const [name, count] of knows.get(area) ?? []) scores.set(name, (scores.get(name) ?? 0) + count);
      const best = [...scores.entries()].filter(([name]) => (load.get(name) ?? 0) < PLAN_MAX_PER_PERSON).sort((a, b) => b[1] - a[1] || (load.get(a[0]) ?? 0) - (load.get(b[0]) ?? 0))[0];
      if (best) {
        person = best[0];
        why = 'knows';
      } else if (card.assignedTo) {
        person = card.assignedTo;
        why = 'assigned';
      } else {
        // Ninguém mexeu nessa parte: vai para quem está com menos cards.
        const free = people.filter((name) => (load.get(name) ?? 0) < PLAN_MAX_PER_PERSON).sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
        if (free) {
          person = free;
          why = 'free';
        }
      }
    }
    if (person) load.set(person, (load.get(person) ?? 0) + 1);
    // Esbarra num card já planejado com outra pessoa: entra na leva seguinte, depois dele.
    const before = items.filter((item) => clashes.includes(item.cardId) && item.person !== person);
    const wave = before.length > 0 ? Math.max(...before.map((item) => item.wave)) + 1 : 1;
    items.push({ cardId: card.id, areas: mine, clashes, wave, ...(person ? { person } : {}), ...(why ? { why } : {}) });
  }

  const notes: string[] = [];
  if (!input.team || input.team.branches.length === 0) notes.push('no-team');
  if (cards.length > 0 && [...areas.values()].every((each) => each.length === 0)) notes.push('no-brain');
  if (input.cards.length > PLAN_MAX_CARDS) notes.push('cut');
  return {
    at: input.at,
    week: input.week,
    cards,
    items,
    people: [...load.entries()].filter(([, count]) => count > 0).map(([name, count]) => ({ name, cards: count })).sort((a, b) => b.cards - a.cards || a.name.localeCompare(b.name)),
    by: 'rules',
    notes,
  };
}

/** As levas do plano, cada uma com os seus cards: a 1 começa já, todos juntos. */
export function planWaves(plan: Pick<WeekPlan, 'items'>): PlanItem[][] {
  const waves: PlanItem[][] = [];
  for (const item of plan.items) (waves[item.wave - 1] ??= []).push(item);
  return waves.filter(Boolean);
}

/**
 * O que a IA mudou no plano das regras: outra pessoa num card (só alguém do
 * time), e o porquê. A ordem e as pastas ficam as das regras.
 */
export function readPlanAnswer(raw: unknown, plan: WeekPlan, people: readonly string[]): WeekPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const known = new Map(people.map((name) => [name.toLowerCase(), name]));
  const said = new Map<number, { person?: string; why?: string }>();
  for (const entry of Array.isArray(value['cards']) ? value['cards'] : []) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item['card'] === 'number' ? item['card'] : Number(item['card']);
    if (!Number.isInteger(id)) continue;
    const person = typeof item['person'] === 'string' ? known.get(item['person'].trim().toLowerCase()) : undefined;
    const why = typeof item['why'] === 'string' ? item['why'].trim().slice(0, 300) : undefined;
    said.set(id, { ...(person ? { person } : {}), ...(why ? { why } : {}) });
  }
  const summary = typeof value['summary'] === 'string' ? value['summary'].trim().slice(0, 800) : '';
  if (said.size === 0 && !summary) return null;
  const items = plan.items.map((item) => {
    const ai = said.get(item.cardId);
    if (!ai) return item;
    return { ...item, ...(ai.person ? { person: ai.person } : {}), ...(ai.why ? { why: ai.why } : {}) };
  });
  const counts = new Map<string, number>();
  for (const item of items) if (item.person) counts.set(item.person, (counts.get(item.person) ?? 0) + 1);
  return {
    ...plan,
    items,
    people: [...counts.entries()].map(([name, cards]) => ({ name, cards })).sort((a, b) => b.cards - a.cards || a.name.localeCompare(b.name)),
    ...(summary ? { summary } : {}),
    by: 'ai',
  };
}

/** A segunda-feira da semana de uma data (local), "AAAA-MM-DD". */
export function mondayOf(date: Date): string {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const back = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - back);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);
const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((each): each is number => typeof each === 'number' && Number.isInteger(each)) : []);

/** Lê o plano guardado: o que não tem forma de plano fica de fora. */
export function readWeekPlan(value: unknown): WeekPlan | undefined {
  if (!isObject(value) || typeof value['at'] !== 'string' || typeof value['week'] !== 'string') return undefined;
  const cards = (Array.isArray(value['cards']) ? value['cards'] : []).flatMap((entry): PlanCard[] => {
    if (!isObject(entry) || typeof entry['id'] !== 'number' || typeof entry['title'] !== 'string' || typeof entry['url'] !== 'string') return [];
    const text = (key: string): string | undefined => (typeof entry[key] === 'string' ? (entry[key] as string) : undefined);
    return [
      {
        id: entry['id'],
        title: entry['title'],
        url: entry['url'],
        type: text('type') ?? '',
        summary: text('summary') ?? '',
        ...(text('systemId') ? { systemId: text('systemId') } : {}),
        ...(text('assignedTo') ? { assignedTo: text('assignedTo') } : {}),
        ...(text('dueOn') ? { dueOn: text('dueOn') } : {}),
        ...(typeof entry['priority'] === 'number' ? { priority: entry['priority'] } : {}),
      },
    ];
  });
  const ids = new Set(cards.map((card) => card.id));
  const items = (Array.isArray(value['items']) ? value['items'] : []).flatMap((entry): PlanItem[] => {
    if (!isObject(entry) || typeof entry['cardId'] !== 'number' || !ids.has(entry['cardId'])) return [];
    return [
      {
        cardId: entry['cardId'],
        areas: strings(entry['areas']),
        clashes: numbers(entry['clashes']).filter((id) => ids.has(id)),
        wave: typeof entry['wave'] === 'number' && entry['wave'] >= 1 ? Math.floor(entry['wave']) : 1,
        ...(typeof entry['person'] === 'string' ? { person: entry['person'] } : {}),
        ...(typeof entry['why'] === 'string' ? { why: entry['why'] } : {}),
      },
    ];
  });
  const people = (Array.isArray(value['people']) ? value['people'] : []).flatMap((entry) =>
    isObject(entry) && typeof entry['name'] === 'string' && typeof entry['cards'] === 'number' ? [{ name: entry['name'], cards: entry['cards'] }] : [],
  );
  const assigned = numbers(value['assigned']);
  return {
    at: value['at'],
    week: value['week'],
    cards,
    items,
    people,
    by: value['by'] === 'ai' ? 'ai' : 'rules',
    notes: strings(value['notes']),
    ...(typeof value['summary'] === 'string' ? { summary: value['summary'] } : {}),
    ...(assigned.length > 0 ? { assigned } : {}),
  };
}

/** O plano em texto, para colar no Teams ou levar à reunião de planejamento. */
export function weekPlanText(plan: WeekPlan, labels: { title: (week: string) => string; wave: (number: number) => string; nobody: string }): string {
  const cardOf = new Map(plan.cards.map((card) => [card.id, card]));
  const lines = [labels.title(plan.week), ''];
  if (plan.summary) lines.push(plan.summary, '');
  planWaves(plan).forEach((wave, index) => {
    lines.push(labels.wave(index + 1));
    for (const item of wave) {
      const card = cardOf.get(item.cardId);
      if (card) lines.push(`- #${card.id} ${card.title}: ${item.person ?? labels.nobody}`);
    }
    lines.push('');
  });
  return lines.join('\n').trim();
}
