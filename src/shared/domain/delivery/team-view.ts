import type { CardAncestor } from '../model';
import { cardRefs, inHomologation } from './team';
import type { TeamActivity, TeamBranch, TeamCard } from './team';

/**
 * A visão do líder sobre o time: um resumo por pessoa, em vez da lista crua
 * de branches. Para cada uma, em que Features ela está (os cards dela no
 * Azure DevOps, agrupados pela Feature de cima), até onde cada card chegou
 * (pull request, homologação, pipeline) e quando ela mexeu por último.
 *
 * Tudo vem do que o Azure DevOps já mostra para o time: cards, branches,
 * commits, pull requests e pipelines. As sessões do Copilot no VS Code ficam
 * no computador de cada um, então não aparecem aqui para os colegas.
 *
 * O líder escolhe quem é do time (`TeamRoster`): quem sai não aparece no
 * resumo nem na daily; o aviso de "mexe nos mesmos arquivos" continua olhando
 * todo mundo, porque um conflito não escolhe time.
 */

/** Quem é e quem não é do time, guardado nos Ajustes. */
export interface TeamRoster {
  /** As pessoas tiradas do time (pela chave, `personKey`). */
  out: string[];
  /** Só quem foi marcado é do time; quem aparecer de novo fica de fora até ser marcado. */
  onlyChosen?: boolean;
  /** Com `onlyChosen`: quem foi marcado. */
  chosen?: string[];
}

export const EMPTY_ROSTER: TeamRoster = { out: [] };

/** Quantas pessoas a lista de quem é do time guarda, no máximo. */
const ROSTER_MAX = 300;

/** Lê o que foi guardado, descartando o que não serve. */
export function readRoster(value: unknown): TeamRoster | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const stored = value as Record<string, unknown>;
  const keys = (list: unknown): string[] =>
    Array.isArray(list) ? [...new Set(list.filter((key): key is string => typeof key === 'string' && key.trim().length > 0).map((key) => key.trim().toLowerCase().slice(0, 200)))].slice(0, ROSTER_MAX) : [];
  const out = keys(stored['out']);
  const onlyChosen = stored['onlyChosen'] === true;
  const chosen = keys(stored['chosen']);
  if (out.length === 0 && !onlyChosen && chosen.length === 0) return undefined;
  return { out, ...(onlyChosen ? { onlyChosen: true } : {}), ...(chosen.length > 0 ? { chosen } : {}) };
}

/** Sem acentos, sem maiúsculas, sem espaços sobrando: "João  Silva" e "joao silva" são a mesma pessoa. */
export function foldName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** A chave de uma pessoa: o e-mail, quando há um; senão o nome. */
export function personKey(name: string, email?: string): string {
  const mail = email?.trim().toLowerCase();
  return mail && mail.includes('@') ? mail : `nome:${foldName(name)}`;
}

/** A pessoa é do time? */
export function inTeam(roster: TeamRoster | undefined, key: string): boolean {
  if (!roster) return true;
  if (roster.out.includes(key)) return false;
  return roster.onlyChosen ? (roster.chosen ?? []).includes(key) : true;
}

/** Tira ou põe alguém no time. */
export function setInTeam(roster: TeamRoster | undefined, key: string, member: boolean): TeamRoster {
  const current = roster ?? EMPTY_ROSTER;
  const out = member ? current.out.filter((each) => each !== key) : [...new Set([...current.out, key])];
  const chosen = current.onlyChosen ? (member ? [...new Set([...(current.chosen ?? []), key])] : (current.chosen ?? []).filter((each) => each !== key)) : current.chosen;
  return { out, ...(current.onlyChosen ? { onlyChosen: true } : {}), ...(chosen && chosen.length > 0 ? { chosen } : {}) };
}

/** Liga "só quem eu marcar": quem está no time agora fica marcado, e quem aparecer depois espera ser marcado. */
export function setOnlyChosen(roster: TeamRoster | undefined, only: boolean, everyone: readonly string[]): TeamRoster {
  const current = roster ?? EMPTY_ROSTER;
  if (!only) return { out: current.out };
  const chosen = everyone.filter((key) => !current.out.includes(key));
  return { out: current.out, onlyChosen: true, ...(chosen.length > 0 ? { chosen } : {}) };
}

/* ------------------------------------------------------------ o resumo */

/** Como a pessoa está agora: mexeu há pouco, hoje, nesta semana, ou está parada. */
export type TeamPulse = 'now' | 'today' | 'week' | 'quiet';

/** Até onde um card (ou um trabalho sem card) chegou, pelo que as branches dele dizem. */
export type TeamReach = 'coding' | 'pr' | 'dev' | 'toHomolog' | 'homolog';

export interface TeamWork {
  /** O card, quando há um (um trabalho sem card é só a branch). */
  card?: TeamCard;
  /** As branches dele (de qualquer repositório). */
  branches: TeamBranch[];
  reach: TeamReach;
  /** A pipeline da branch mais recente falhou. */
  failed: boolean;
  /** A pipeline está rodando agora. */
  running: boolean;
  /** ISO: o último movimento (commit ou mudança no card). */
  lastAt: string;
  /** O que dizer dele numa linha: o título do card, ou o último commit. */
  title: string;
}

/** Uma frente da pessoa: a Feature (ou o Épico, ou o card de cima) e os cards dela ali. */
export interface TeamFront {
  /** `card:<id>` da Feature, ou `none` para o que não está debaixo de nada. */
  key: string;
  /** A Feature (ou o mais perto dela) de onde os cards vêm. */
  feature?: CardAncestor;
  works: TeamWork[];
  lastAt: string;
}

export interface TeamMember {
  key: string;
  name: string;
  email?: string;
  mine: boolean;
  /** Está no time, pelo que o líder escolheu. */
  member: boolean;
  /** ISO: o último movimento da pessoa (commit ou card); vazio quando não há nenhum. */
  lastAt: string;
  pulse: TeamPulse;
  /** As frentes, da mais recente para a mais antiga. */
  fronts: TeamFront[];
  /** O trabalho sem card (branches que não citam card nenhum). */
  loose: TeamWork[];
  /** O que se conta dela, para a linha do resumo. */
  counts: { cards: number; prs: number; inHomolog: number; failed: number; loose: number };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function pulseOf(lastAt: string, now: Date): TeamPulse {
  const at = Date.parse(lastAt);
  if (!Number.isFinite(at)) return 'quiet';
  const age = now.getTime() - at;
  if (age <= 2 * HOUR) return 'now';
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  if (at >= midnight.getTime()) return 'today';
  return age <= 3 * DAY ? 'week' : 'quiet';
}

const FEATURE = /^(feature|funcionalidade|recurso)$/i;
const EPIC = /^(epic|épico|epico)$/i;
const TASKISH = /^(task|tarefa|bug|defeito)$/i;

/**
 * A frente de um card: a Feature mais perto dele (ou ele mesmo, quando é uma
 * Feature); sem Feature, o Épico; sem nada disso, o pai, se ele não for uma
 * Task (uma Task debaixo de uma história fica com a história como frente).
 */
export function frontOf(card: TeamCard): CardAncestor | undefined {
  const self: CardAncestor = { id: card.id, type: card.type, title: card.title, url: card.url };
  const line = [...card.path, self];
  const nearest = (pattern: RegExp): CardAncestor | undefined => [...line].reverse().find((each) => pattern.test(each.type.trim()));
  return nearest(FEATURE) ?? nearest(EPIC) ?? [...card.path].reverse().find((each) => !TASKISH.test(each.type.trim()));
}

const REACH_RANK: Record<TeamReach, number> = { coding: 0, pr: 1, dev: 2, toHomolog: 3, homolog: 4 };

function reachOf(branches: readonly TeamBranch[]): TeamReach {
  let best: TeamReach = 'coding';
  for (const branch of branches) {
    const reach: TeamReach = branch.reached.includes('hml')
      ? 'homolog'
      : inHomologation(branch)
        ? 'toHomolog'
        : branch.reached.includes('dev')
          ? 'dev'
          : branch.pullRequest
            ? 'pr'
            : 'coding';
    if (REACH_RANK[reach] > REACH_RANK[best]) best = reach;
  }
  return best;
}

const latest = (...dates: ReadonlyArray<string | undefined>): string => dates.filter((date): date is string => Boolean(date)).reduce((a, b) => (b > a ? b : a), '');

function workOf(card: TeamCard | undefined, branches: readonly TeamBranch[]): TeamWork {
  const sorted = [...branches].sort((a, b) => b.lastCommitAt.localeCompare(a.lastCommitAt));
  const newest = sorted[0];
  return {
    ...(card ? { card } : {}),
    branches: sorted,
    reach: reachOf(sorted),
    failed: newest?.pipeline?.status === 'failed',
    running: sorted.some((branch) => branch.pipeline?.status === 'running'),
    lastAt: latest(card?.changedAt, newest?.lastCommitAt),
    title: card?.title ?? newest?.pullRequest?.title ?? newest?.lastCommit ?? newest?.branch ?? '',
  };
}

interface Person {
  key: string;
  name: string;
  email?: string;
  mine: boolean;
  cards: Map<number, TeamCard>;
  branches: TeamBranch[];
}

/**
 * O time, uma pessoa por vez: as branches de quem fez o último commit e os
 * cards de com quem estão, juntados pelo e-mail (ou, sem ele, pelo nome). Uma
 * branch que cita um card leva o card para a pessoa da branch também, mesmo
 * que o card esteja com outro nome no Azure.
 */
export function teamMembers(team: TeamActivity | undefined, now: Date, options: { roster?: TeamRoster; includeMine?: boolean } = {}): TeamMember[] {
  if (!team) return [];
  const people = new Map<string, Person>();
  const byName = new Map<string, string>();
  const cards = new Map((team.cards ?? []).map((card) => [card.id, card]));

  const personFor = (name: string, email: string | undefined, mine: boolean): Person => {
    const folded = foldName(name);
    const key = (email && people.has(personKey(name, email)) ? personKey(name, email) : undefined) ?? (folded && byName.get(folded)) ?? personKey(name, email);
    const known = people.get(key);
    if (known) {
      if (mine) known.mine = true;
      if (!known.email && email) known.email = email;
      return known;
    }
    const person: Person = { key, name, ...(email ? { email } : {}), mine, cards: new Map(), branches: [] };
    people.set(key, person);
    if (folded) byName.set(folded, key);
    return person;
  };

  for (const branch of team.branches) personFor(branch.author, branch.authorEmail, Boolean(branch.mine)).branches.push(branch);
  for (const card of cards.values()) {
    if (!card.assignedTo) continue;
    personFor(card.assignedTo, card.assignedToEmail, false).cards.set(card.id, card);
  }

  const members: TeamMember[] = [];
  for (const person of people.values()) {
    if (person.mine && !options.includeMine) continue;
    // As branches que citam um card conhecido vão para ele; as outras são trabalho sem card.
    const byCard = new Map<number, TeamBranch[]>();
    const loose: TeamBranch[] = [];
    for (const branch of person.branches) {
      const ids = cardRefs(branch.branch, branch.lastCommit, branch.pullRequest?.title).filter((id) => cards.has(id));
      if (ids.length === 0) loose.push(branch);
      for (const id of ids) {
        byCard.set(id, [...(byCard.get(id) ?? []), branch]);
        person.cards.set(id, cards.get(id)!);
      }
    }
    // Um card fechado só fica se a pessoa ainda mexe numa branch dele.
    const works = [...person.cards.values()]
      .filter((card) => (card.category !== 'completed' && card.category !== 'removed') || byCard.has(card.id))
      .map((card) => workOf(card, byCard.get(card.id) ?? []));
    const fronts = new Map<string, TeamFront>();
    for (const work of works) {
      const feature = work.card ? frontOf(work.card) : undefined;
      const key = feature ? `card:${feature.id}` : 'none';
      const front = fronts.get(key) ?? { key, ...(feature ? { feature } : {}), works: [], lastAt: '' };
      front.works.push(work);
      front.lastAt = latest(front.lastAt, work.lastAt);
      fronts.set(key, front);
    }
    const looseWorks = groupLoose(loose);
    const ordered = [...fronts.values()]
      .map((front) => ({ ...front, works: [...front.works].sort(byWork) }))
      .sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || b.lastAt.localeCompare(a.lastAt));
    const all = [...works, ...looseWorks];
    const lastAt = latest(...all.map((work) => work.lastAt));
    members.push({
      key: person.key,
      name: person.name,
      ...(person.email ? { email: person.email } : {}),
      mine: person.mine,
      member: inTeam(options.roster, person.key),
      lastAt,
      pulse: pulseOf(lastAt, now),
      fronts: ordered,
      loose: looseWorks.sort(byWork),
      counts: {
        cards: works.length,
        prs: all.filter((work) => work.branches.some((branch) => branch.pullRequest)).length,
        inHomolog: all.filter((work) => work.reach === 'homolog' || work.reach === 'toHomolog').length,
        failed: all.filter((work) => work.failed).length,
        loose: looseWorks.length,
      },
    });
  }
  return members.sort((a, b) => Number(a.mine) - Number(b.mine) || b.lastAt.localeCompare(a.lastAt) || a.name.localeCompare(b.name));
}

/** O trabalho sem card: a mesma branch em vários repositórios é um trabalho só. */
function groupLoose(branches: readonly TeamBranch[]): TeamWork[] {
  const byName = new Map<string, TeamBranch[]>();
  for (const branch of branches) byName.set(branch.branch, [...(byName.get(branch.branch) ?? []), branch]);
  return [...byName.values()].map((group) => workOf(undefined, group));
}

const byWork = (a: TeamWork, b: TeamWork): number => REACH_RANK[b.reach] - REACH_RANK[a.reach] || b.lastAt.localeCompare(a.lastAt);

/** Só quem é do time (a própria pessoa nunca entra no resumo do líder). */
export function teamOnly(members: readonly TeamMember[]): TeamMember[] {
  return members.filter((member) => member.member && !member.mine);
}

/* ------------------------------------------------------ por Feature */

/** Uma Feature e quem está nela: a mesma visão, virada ao contrário. */
export interface TeamFeature {
  key: string;
  feature?: CardAncestor;
  people: Array<{ member: TeamMember; works: TeamWork[] }>;
  lastAt: string;
}

/** As Features em que o time está, cada uma com as pessoas e os cards delas; o que não tem Feature vem por último. */
export function teamFeatures(members: readonly TeamMember[]): TeamFeature[] {
  const features = new Map<string, TeamFeature>();
  for (const member of members) {
    for (const front of member.fronts) {
      const feature = features.get(front.key) ?? { key: front.key, ...(front.feature ? { feature: front.feature } : {}), people: [], lastAt: '' };
      feature.people.push({ member, works: front.works });
      feature.lastAt = latest(feature.lastAt, front.lastAt);
      features.set(front.key, feature);
    }
  }
  return [...features.values()]
    .map((feature) => ({ ...feature, people: [...feature.people].sort((a, b) => b.member.lastAt.localeCompare(a.member.lastAt)) }))
    .sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none') || b.people.length - a.people.length || b.lastAt.localeCompare(a.lastAt));
}
