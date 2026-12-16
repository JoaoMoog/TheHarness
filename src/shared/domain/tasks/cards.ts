import type { Snapshot } from '../snapshot';
import type { CardPreview } from '../../contracts/api';
import type { CardAncestor, CardCategory, CardInfo, CardNote, SystemDef, Task, TaskStage } from '../model';
import { redactSecrets } from '../../kernel/redact';

/**
 * Os cards da pessoa no Azure DevOps, do jeito que o app os mostra: o Azure
 * guarda o texto de um card como HTML, e o app mostra texto simples. O que o
 * card diz (título, descrição, critérios, estado) é do Azure; o que é da pessoa
 * (onde ela parou, pendências, pré-validação, notas) é do Maestro.
 */

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Texto simples a partir do HTML do Azure: parágrafos e quebras de linha ficam, tags e estilos saem. */
export function textOfHtml(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
      if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)));
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .filter((line, index, lines) => line !== '' || (index > 0 && lines[index - 1] !== ''))
    .join('\n')
    .trim();
}

/** Os critérios de aceite de um card, um por linha: os itens de uma lista, ou as linhas do texto. */
export function acceptanceOf(html: string): string[] {
  return textOfHtml(html)
    .split('\n')
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

/**
 * O sistema de um card: aquele cujos cards estão naquele projeto. Quando há
 * mais de um, aquele cujo quadro (time) dá nome à área do card.
 */
export function systemOfCard(systems: readonly SystemDef[], card: Pick<AzureCard, 'project' | 'area'>): SystemDef | undefined {
  const inProject = systems.filter((system) => system.cards.azureProject === card.project);
  if (inProject.length <= 1) return inProject[0];
  const area = card.area.toLowerCase().split('\\');
  return inProject.find((system) => system.cards.board && area.includes(system.cards.board.toLowerCase())) ?? inProject[0];
}

/**
 * Em que pé está uma tarefa, pelo lugar onde o card dela está: o Azure diz, e o
 * quadro segue. Um card resolvido é a parte da pessoa feita ("Concluir" o põe
 * ali): ele espera por outra pessoa, e volta quando é reaberto.
 */
export function stageOfCard(category: CardCategory): TaskStage {
  switch (category) {
    case 'proposed':
      return 'todo';
    case 'resolved':
    case 'completed':
    case 'removed':
      return 'done';
    default:
      return 'doing';
  }
}

/** O projeto em que um card está, pelo endereço dele ("…/Gest%C3%A3o/_workitems/edit/101"). */
export function projectOfCard(url: string): string | undefined {
  const match = /\/([^/]+)\/_workitems\/edit\/\d+/.exec(url);
  if (!match?.[1]) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * O estado para onde um card vai. Ao começar: o primeiro estado "in progress"
 * do tipo dele. Ao concluir: o primeiro "resolved", ou o primeiro "completed"
 * quando o tipo não tem estado resolvido.
 */
export function stateFor(states: readonly CardState[], why: 'start' | 'done'): string | undefined {
  const first = (category: CardCategory): string | undefined => states.find((state) => state.category === category)?.name;
  return why === 'start' ? first('in-progress') : (first('resolved') ?? first('completed'));
}

/**
 * O estado de "homologação" de um tipo de card: o que a pessoa disse em
 * CARD_ESTADO_HOMOLOGACAO, se o tipo tiver esse estado, ou o primeiro cujo
 * nome diz isso (Homologação, QA, Em teste, Validação). Sem nenhum, o card
 * fica onde está: o app não inventa uma coluna.
 */
export function homologationStateFor(states: readonly CardState[], configured?: string): string | undefined {
  const wanted = configured?.trim().toLowerCase();
  if (wanted) return states.find((state) => state.name.toLowerCase() === wanted)?.name;
  return states.find((state) => state.category !== 'proposed' && state.category !== 'completed' && /homolog|\bqa\b|teste?|valida/i.test(state.name))?.name;
}

/** O comentário de evidência quando a tarefa chega em produção: a Subida, os pull requests e os commits que levaram ela. */
export function releaseEvidenceText(input: {
  release: string;
  at: string;
  pullRequests: Array<{ repository: string; url: string; commit?: string }>;
  commits: string[];
  consent?: { by: string; kind: 'client' | 'developer' };
}, words: { title: string; consent: (by: string, client: boolean) => string; commits: string }): string {
  const when = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(input.at));
  const prs = input.pullRequests
    .map((pr) => `<li>${escapeHtml(pr.repository)}: <a href="${escapeHtml(pr.url)}">${escapeHtml(pr.url)}</a>${pr.commit ? ` (<code>${escapeHtml(pr.commit.slice(0, 8))}</code>)` : ''}</li>`)
    .join('');
  const commits = input.commits.length > 0 ? `<p>${escapeHtml(words.commits)}: ${input.commits.map((sha) => `<code>${escapeHtml(sha.slice(0, 8))}</code>`).join(', ')}</p>` : '';
  const consent = input.consent ? `<p>${escapeHtml(words.consent(input.consent.by, input.consent.kind === 'client'))}</p>` : '';
  return `<p><b>${escapeHtml(words.title)}</b> — ${escapeHtml(input.release)}, ${escapeHtml(when)} <i>(registrado no Maestro)</i></p><ul>${prs}</ul>${commits}${consent}`;
}

/* ----------------------------------------------------- "onde parei" no card */

const dayMonth = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const clockOf = (iso: string): string => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Como começa o comentário do app de um dia: é por ele que o app acha o próprio comentário. */
export const noteMark = (day: string): string => `Onde parei, ${dayMonth(day)}`;
const NOTE_SIGN = '(anotado no Maestro)';
/** As marcas dos comentários feitos com os nomes antigos (Harness, mharness): um comentário do dia de antes ainda é reconhecido. */
const OLD_NOTE_SIGNS = ['(anotado no mharness)', '(anotado no Harness)'];

/** O comentário "onde parei" do dia, no formato dos comentários do Azure: HTML, cada linha com a hora. Segredos nunca vão. */
export function cardNoteText(note: Pick<CardNote, 'day' | 'lines'>): string {
  const lines = note.lines.map((line) => `<li>${clockOf(line.at)} — ${escapeHtml(redactSecrets(line.note))}</li>`).join('');
  return `<p><b>${escapeHtml(noteMark(note.day))}</b> <i>${NOTE_SIGN}</i></p><ul>${lines}</ul>`;
}

/** Se um comentário no card é o do próprio app para aquele dia. */
export function isNoteOf(day: string, commentHtml: string): boolean {
  const plain = textOfHtml(commentHtml);
  return plain.includes(noteMark(day)) && [NOTE_SIGN, ...OLD_NOTE_SIGNS].some((sign) => plain.includes(sign));
}

/** A prioridade do Azure (1 a 4) nas três do app. */
export const priorityOfCard = (priority: number | undefined): 1 | 2 | 3 => (priority === 1 ? 1 : priority === 2 || priority === undefined ? 2 : 3);

/** O que a tarefa guarda do card dela. */
export function cardInfoOf(card: AzureCard, arrivedAt?: string, keptPath?: CardAncestor[], keptOpenChildren?: number): CardInfo {
  const path = card.path ?? keptPath;
  const openChildren = card.openChildren ?? keptOpenChildren;
  return {
    url: card.url,
    state: card.state,
    category: card.category,
    type: card.type,
    rev: card.rev,
    ...(arrivedAt ? { arrivedAt } : {}),
    ...(path && path.length > 0 ? { path } : {}),
    ...(openChildren ? { openChildren } : {}),
    ...(card.estimate ? { estimate: card.estimate } : {}),
  };
}

/**
 * Se a árvore em volta do card mudou: um pai renomeado ou trocado, ou um filho
 * fechado, não muda a revisão do card.
 */
export function samePath(card: Pick<AzureCard, 'path' | 'openChildren'>, kept: CardInfo | undefined): boolean {
  if (card.openChildren !== undefined && card.openChildren !== (kept?.openChildren ?? 0)) return false;
  if (card.path === undefined) return true;
  const key = (path: readonly CardAncestor[] | undefined): string => JSON.stringify((path ?? []).map((each) => [each.id, each.type, each.title]));
  return key(card.path) === key(kept?.path);
}

/**
 * A árvore acima de cada card: sobe pelos pais que já são conhecidos, da raiz
 * até o pai direto. Um ciclo ou um pai que não pôde ser lido encerra a subida.
 */
export function pathsOf(
  cards: ReadonlyArray<Pick<AzureCard, 'id' | 'parentId'>>,
  known: ReadonlyMap<number, CardAncestor & { parentId?: number }>,
): Map<number, CardAncestor[]> {
  const paths = new Map<number, CardAncestor[]>();
  for (const card of cards) {
    const path: CardAncestor[] = [];
    const seen = new Set([card.id]);
    for (let id = card.parentId; id !== undefined && !seen.has(id) && path.length < MAX_DEPTH; ) {
      seen.add(id);
      const parent = known.get(id);
      if (!parent) break;
      path.unshift({ id: parent.id, type: parent.type, title: parent.title, url: parent.url });
      id = parent.parentId;
    }
    paths.set(card.id, path);
  }
  return paths;
}

/** Quantos níveis acima de um card o app sobe: mais do que qualquer processo do Azure tem. */
export const MAX_DEPTH = 8;

/** Os projetos cujos cards são lidos: os dos sistemas que a pessoa configurou. */
export function cardProjects(snapshot: Pick<Snapshot, 'systems'>): string[] {
  return [...new Set(snapshot.systems.map((system) => system.cards.azureProject).filter(Boolean))];
}

/* ------------------------------------------------------------ um card novo */

export const escapeHtml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PRIORITY_LABEL: Readonly<Record<1 | 2 | 3, string>> = { 1: '1 (urgente)', 2: '2 (normal)', 3: '3 (pode esperar)' };

type CardText = Pick<Task, 'title' | 'summary' | 'acceptance' | 'priority'>;

/** Os passos para reproduzir de um Bug: onde o Azure espera a descrição de um defeito. */
const REPRO_STEPS = 'Microsoft.VSTS.TCM.ReproSteps';

/**
 * O que um card novo diz, no formato do Azure: o texto da tarefa, a prioridade,
 * a pessoa para quem é e a área do time. Com `fields` (os campos que o tipo do
 * card tem), um campo que o tipo não tem fica de fora: um Bug sem critérios de
 * aceite, por exemplo, ganha a descrição nos passos para reproduzir.
 */
export function cardFieldsOf(task: CardText & { descriptionHtml?: string }, target: CardTarget, assignedTo: string | undefined, fields?: readonly string[]): CardFieldChange[] {
  // Com `descriptionHtml` (a descrição padrão, já em HTML), ela vai como está.
  const description =
    task.descriptionHtml ??
    task.summary
      .split('\n')
      .map((line) => escapeHtml(line))
      .join('<br>');
  const has = (field: string): boolean => !fields || fields.includes(field);
  const all: CardFieldChange[] = [
    { op: 'add', path: '/fields/System.Title', value: task.title },
    { op: 'add', path: '/fields/System.Description', value: `<div>${description}</div>` },
    ...(fields?.includes(REPRO_STEPS) ? [{ op: 'add' as const, path: `/fields/${REPRO_STEPS}`, value: `<div>${description}</div>` }] : []),
    ...(task.acceptance.length > 0
      ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value: `<ul>${task.acceptance.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` }]
      : []),
    { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: task.priority },
    ...(assignedTo ? [{ op: 'add' as const, path: '/fields/System.AssignedTo', value: assignedTo }] : []),
    { op: 'add', path: '/fields/System.AreaPath', value: target.areaPath },
  ];
  // Os campos do próprio sistema (System.*) valem em todo tipo; os outros, só onde o tipo os tem.
  return all.filter((change) => {
    const field = change.path.replace('/fields/', '');
    return field.startsWith('System.') || has(field);
  });
}

/** Um tipo de card do processo de um projeto, e os campos que ele tem. */
export interface CardTypeInfo {
  /** "Bug", "User Story", "Epic", "Quick Win"... como o Azure chama. */
  name: string;
  /** Os nomes de referência dos campos ("Microsoft.VSTS.Common.AcceptanceCriteria"...). */
  fields: string[];
}

/**
 * O tipo com que o card de uma tarefa é criado: o que a IA escolheu, quando o
 * processo do projeto tem esse tipo; senão, o padrão do backlog do time.
 */
export function cardTypeFor(task: Pick<Task, 'cardType'>, target: CardTarget, types: readonly CardTypeInfo[]): CardTypeInfo | { name: string; fields?: undefined } {
  const wanted = task.cardType?.toLowerCase();
  const chosen = wanted ? types.find((type) => type.name.toLowerCase() === wanted) : undefined;
  return chosen ?? types.find((type) => type.name === target.type) ?? { name: target.type };
}

/** Como o card vai ficar no Azure, campo por campo, com os nomes que o Azure mostra; e a mudança exata para quem quiser ver. */
export function cardPreviewOf(
  task: CardText,
  target: CardTarget,
  assignedTo: string | undefined,
  where: { project: string; board: string },
  type: { name: string; fields?: readonly string[] } = { name: target.type },
): CardPreview {
  return {
    project: where.project,
    board: where.board,
    type: type.name,
    fields: [
      { label: 'Título', value: task.title },
      { label: 'Descrição', value: task.summary },
      ...(task.acceptance.length > 0 ? [{ label: 'Critérios de aceite', value: task.acceptance.map((line) => `• ${line}`).join('\n') }] : []),
      { label: 'Prioridade', value: PRIORITY_LABEL[task.priority] },
      ...(assignedTo ? [{ label: 'Atribuído a', value: assignedTo }] : []),
      { label: 'Área', value: target.areaPath },
    ],
    technical: JSON.stringify(cardFieldsOf(task, target, assignedTo, type.fields), null, 2),
  };
}

/** Um card atribuído à pessoa, como está agora no Azure DevOps. */
export interface AzureCard {
  id: number;
  /** Sobe a cada mudança: um card cuja revisão não mudou não foi mudado. */
  rev: number;
  project: string;
  /** A área em que ele está classificado, como "Pagamentos\\Squad Boletos". */
  area: string;
  type: string;
  title: string;
  /** Do jeito que o Azure guarda: HTML. */
  description: string;
  acceptance: string;
  state: string;
  /** Em que ponto da vida do card está o estado, igual em todo processo (Agile, Scrum, CMMI, um da própria empresa). */
  category: CardCategory;
  priority?: number;
  /** "2026-11-27", quando o card tem data. */
  dueOn?: string;
  /** A estimativa original, em horas, quando o card tem. */
  estimate?: number;
  /** A página do card no Azure DevOps. */
  url: string;
  changedAt: string;
  /** O card pai na árvore do Azure (a Feature de uma história, o Épico de uma Feature...). */
  parentId?: number;
  /** Da raiz até o pai: lido junto com os cards da pessoa. Ausente quando não foi lido. */
  path?: CardAncestor[];
  /** Quantos filhos diretos dele ainda estão abertos, de qualquer pessoa. Ausente quando não foi lido. */
  openChildren?: number;
  /** Com quem o card está, como o Azure mostra o nome. */
  assignedTo?: string;
}

/** Uma mudança nos campos de um card, do jeito que o Azure DevOps aceita (JSON Patch). */
export interface CardFieldChange {
  op: 'add';
  path: string;
  value: string | number;
}

/** Um estado de um tipo de card, com o ponto da vida do card em que ele fica. */
export interface CardState {
  name: string;
  category: CardCategory;
}

/** Para onde vai um card novo no quadro de um time: o tipo que o backlog dele usa, e a área. */
export interface CardTarget {
  type: string;
  areaPath: string;
}

/* ---------------------------------------------------- o estado de um card */

/**
 * Para onde o processo deixa um card ir a partir de cada estado, como o Azure
 * diz ("Active" → ["Resolved", "Closed", "New"]). Num processo herdado
 * costuma ser qualquer estado; num processo XML pode haver regras.
 */
export type CardTransitions = Readonly<Record<string, readonly string[]>>;

/** Um card logo abaixo de outro na árvore do Azure, com o estado dele: de qualquer pessoa. */
export interface CardChild {
  id: number;
  type: string;
  title: string;
  state: string;
  category: CardCategory;
  url: string;
  /** Com quem ele está, como o Azure mostra o nome. Ausente se ninguém. */
  assignedTo?: string;
}

/**
 * O que um card diz de si, em texto simples: a descrição (o que ele faz), os
 * critérios de aceite, com quem está, a sprint, a área e as tags. É o que a
 * janela de um card de cima (Iniciativa, Épico, Feature) mostra no app, sem
 * mandar a pessoa para o Azure.
 */
export interface CardAbout {
  description?: string;
  acceptance?: string[];
  assignedTo?: string;
  iteration?: string;
  area?: string;
  tags?: string[];
  /** Quando o card termina, se alguém pôs a data (Target Date ou Finish Date), no formato do Azure. */
  targetDate?: string;
}

/** O que o card diz de si, lido dos campos que o Azure devolve (o HTML vira texto). Só o que tem valor entra. */
export function aboutOf(fields: Readonly<Record<string, unknown>>, assignedTo?: string): CardAbout {
  const read = (name: string): string => (typeof fields[name] === 'string' ? (fields[name] as string) : '');
  const description = textOfHtml(read('System.Description'));
  const acceptance = acceptanceOf(read('Microsoft.VSTS.Common.AcceptanceCriteria'));
  const tags = read('System.Tags')
    .split(';')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const targetDate = read('Microsoft.VSTS.Scheduling.TargetDate') || read('Microsoft.VSTS.Scheduling.FinishDate');
  return {
    ...(description ? { description } : {}),
    ...(acceptance.length > 0 ? { acceptance } : {}),
    ...(assignedTo ? { assignedTo } : {}),
    ...(read('System.IterationPath') ? { iteration: read('System.IterationPath') } : {}),
    ...(read('System.AreaPath') ? { area: read('System.AreaPath') } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(targetDate ? { targetDate } : {}),
  };
}

/** Um card, os estados para onde ele pode ir agora e os filhos dele: o que a pessoa vê antes de mudar o estado. */
export interface CardStatus {
  id: number;
  rev: number;
  project: string;
  type: string;
  title: string;
  url: string;
  state: string;
  category: CardCategory;
  parentId?: number;
  /** Os estados para onde ele pode ir agora, na ordem do Azure, sem o atual. */
  moves: CardState[];
  /** Os filhos diretos, os abertos primeiro. */
  children: CardChild[];
  /** O que o card diz de si (descrição, critérios, sprint...). Ausente em leituras antigas. */
  about?: CardAbout;
}

/** O que aconteceu ao mudar o estado de um card. */
export type CardStateResult =
  | { ok: true; status: CardStatus }
  /** `changed`: alguém mexeu no card desde que foi lido. `refused`: as regras do Azure disseram não (`said`). `offline`: sem conexão com o Azure. */
  | { ok: false; why: 'changed' | 'refused' | 'offline'; said?: string };

/** Um estado em que o trabalho do card acabou (resolvido, fechado ou removido). */
export const endsWork = (category: CardCategory): boolean => category === 'resolved' || category === 'completed' || category === 'removed';

/**
 * Para onde um card pode ir a partir de `from`: os estados do tipo, na ordem
 * do Azure, que as transições permitem. Sem transições conhecidas para esse
 * estado, todos valem (o Azure ainda pode recusar, e a recusa é mostrada).
 */
export function movesFrom(states: readonly CardState[], transitions: CardTransitions | undefined, from: string): CardState[] {
  const allowed = transitions?.[from];
  const others = states.filter((state) => state.name !== from);
  if (!allowed || allowed.length === 0) return others;
  return others.filter((state) => allowed.includes(state.name));
}

/** Os filhos que ainda não terminaram. */
export const openChildrenIn = (children: readonly CardChild[]): CardChild[] => children.filter((child) => !endsWork(child.category));

/** Os filhos na ordem em que a pessoa quer vê-los: os abertos primeiro, depois pelo número. */
export const sortChildren = (children: readonly CardChild[]): CardChild[] =>
  [...children].sort((a, b) => Number(endsWork(a.category)) - Number(endsWork(b.category)) || a.id - b.id);
