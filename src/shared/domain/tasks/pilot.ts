import type { Snapshot } from '../snapshot';
import type { ChatRequest } from '../chat/model';
import type { SystemDef } from '../model';
import type { Task } from './model';
import type { SpokenCard, SpokenDraft } from './spoken-cards';
import type { RepoHeat } from '../delivery/hotspots';
import { hotTouches, othersWhoKnow, taskFiles } from '../delivery/hotspots';
import { homologGroupOf } from '../delivery/homolog-group';
import { liveAtOf, requesterOf } from '../delivery/tell-requester';
import { buildTrail } from './trail';
import { plainWords } from './naming';

/**
 * O piloto do card (18/12): um agente que acompanha cada card aberto e deixa
 * pronta a próxima etapa antes de a pessoa chegar nela. Aqui só as regras: em
 * que etapa o card está, o que já está pronto, de quem é uma mensagem do
 * Teams, o que uma resposta quer dizer. Nada aqui fala com o Azure, o Teams ou
 * a IA, e nada escreve fora: tudo o que sai do Maestro vira pedido em "Para aprovar".
 *
 * As dez ideias do 15º levantamento moram aqui e em `application/tasks/pilot`:
 * 1 o piloto; 2 o resumo para o VS Code; 3 pedido que muda vira atualização;
 * 4 resposta que destrava; 5 homologação reprovada com conserto; 6 revisor
 * certo e lembrado; 7 quem pediu confirma; 8 o rascunho aprende; 9 depende de
 * outro time; 10 aprovar pelo Teams.
 */

/* ------------------------------------------------------------------ modelo */

/** O que o piloto guarda numa tarefa. */
export interface TaskPilot {
  /** Ideia 4: a resposta de quem a tarefa esperava, lida no Teams. Some quando a pessoa usa (ou descarta). */
  answer?: { from: string; text: string; at: string };
  /** As cobranças e lembretes já propostos (pendência, PR parado), para nunca propor duas vezes. */
  nudged?: string[];
  /** Ideia 3: as mensagens do Teams que já viraram atualização do card. */
  followUps?: string[];
  /** Ideia 7: o que quem pediu respondeu depois de avisado que subiu. */
  reply?: { from: string; text: string; at: string; verdict: ReplyVerdict; handledAt?: string };
  /** Ideia 5: o conserto da homologação reprovada, preparado pelo piloto. */
  homologFix?: HomologFix;
  /** Ideia 9: a pessoa disse que o card não depende daquele sistema. */
  notDependsOn?: string[];
}

export type ReplyVerdict = 'ok' | 'not-ok' | 'unclear';

export interface HomologFix {
  /** A reprovação de que ele trata (quando ela foi decidida): uma reprovação nova faz outro. */
  of: string;
  status: 'writing' | 'ready' | 'failed';
  at: string;
  /** O que deu errado, em palavras simples. */
  why: string;
  /** O plano do conserto, um passo por linha. */
  plan: string[];
  /** Onde mexer, quando se sabe ("repo:caminho"). */
  files: string[];
  by: 'ai' | 'rules';
  /** A tarefa filha "Corrigir homologação" já foi para "Para aprovar". */
  proposedAt?: string;
}

/** Ideia 8: um costume da pessoa, aprendido do que ela corrige no rascunho antes do "Criar". */
export interface DraftHabit {
  id: string;
  /** O sistema em que o costume vale (ausente: qualquer um). */
  systemId?: string;
  /** As palavras do título que disparam o costume. */
  words: string[];
  /** O que a pessoa escolhe nesses cards. */
  type?: string;
  parent?: { id: number; title: string };
  at: string;
  /** Quantas vezes a pessoa fez igual. */
  times: number;
}

/** Ideia 10: a conversa do Teams onde o Maestro manda o resumo do "Para aprovar" e lê as respostas da pessoa. */
export interface TeamsApprovals {
  chatId: string;
  chatName: string;
  /** O último resumo mandado: os pedidos dele, na ordem dos números. */
  last?: { at: string; messageId?: string; ids: string[]; code: string };
  /** As respostas da pessoa já lidas. */
  read?: string[];
}

/** A conversa do Teams consigo mesmo ("Anotações"), quando a conta permite. */
export const SELF_CHAT_ID = '48:notes';

/* ------------------------------------------------------- 1: o piloto */

export type PilotMove =
  | 'create-card'
  | 'wait'
  | 'answered'
  | 'start'
  | 'open-pr'
  | 'to-staging'
  | 'fix-test'
  | 'post-test'
  | 'schedule'
  | 'tell'
  | 'confirmed'
  | 'redo';

/** O que o piloto mostra no card: a próxima etapa, o que já está pronto para ela e quem a pessoa espera. */
export interface PilotView {
  move: PilotMove;
  /** O que já está pronto (uma linha curta cada): "branch de produção", "revisor: Marina". */
  ready: string[];
  /** Com quem está, quando o card espera alguém. */
  who?: string;
  /** O revisor que o piloto sugere (ideia 6), quando o PR ainda vai abrir. */
  reviewer?: { name: string; file: string };
  /** O sistema de outro time de que o card parece depender (ideia 9). */
  dependsOn?: Dependency;
}

const closedCard = (task: Task): boolean => task.card?.category === 'completed' || task.card?.category === 'resolved';

/** O código da tarefa, juntando o que está na branch: arquivos mudados, enviados ou não. */
function codeOf(task: Task): { files: number; branches: number } {
  const files = task.repositories.reduce((sum, entry) => sum + entry.changedFiles + entry.unsentChanges, 0) + (task.fix?.branches ?? []).reduce((sum, branch) => sum + branch.changedFiles.length, 0);
  return { files, branches: task.repositories.filter((entry) => entry.branch).length };
}

/** A próxima etapa de um card aberto, e o que o piloto já deixou pronto. `null`: nada a fazer (fechado, arquivado). */
export function pilotOf(task: Task, snapshot: Snapshot, now: Date): PilotView | null {
  if (task.archivedAt || (task.stage === 'done' && closedCard(task))) return null;
  const ready: string[] = [];
  const dependsOn = dependencyOf(task, snapshot.systems);
  const pilot = task.pilot;
  const view = (move: PilotMove, more: Partial<PilotView> = {}): PilotView => ({ move, ready, ...(dependsOn ? { dependsOn } : {}), ...more });

  // Ideia 7: quem pediu respondeu depois que subiu.
  if (pilot?.reply && !pilot.reply.handledAt && !closedCard(task)) {
    if (pilot.reply.verdict === 'ok') return view('confirmed', { who: pilot.reply.from });
    if (pilot.reply.verdict === 'not-ok') return view('redo', { who: pilot.reply.from });
  }
  // Ideia 5: a homologação voltou.
  if (task.clientValidation === 'rejected' || task.homologPost?.status === 'rejected') {
    const fix = pilot?.homologFix;
    if (fix?.status === 'ready') ready.push(...fix.plan.slice(0, 3));
    return view('fix-test', ...(task.homologPost?.decidedBy ? [{ who: task.homologPost.decidedBy }] : []));
  }
  // Ideia 4: a pendência.
  const waiting = task.waitingOn?.who ?? (task.solve?.status === 'waiting' ? task.solve.pending?.who : undefined);
  if (pilot?.answer) return view('answered', { who: pilot.answer.from });
  if (waiting && task.stage !== 'done') return view('wait', { who: waiting });

  if (task.cardId === undefined) {
    ready.push('rascunho no padrão do board');
    return view('create-card');
  }
  const trail = buildTrail(task, snapshot, now);
  const step = (id: string) => trail.steps.find((each) => each.id === id)!;
  const live = liveAtOf(snapshot, task);
  if (live) {
    const who = requesterOf(task);
    if (who && !task.requesterTold) {
      ready.push('mensagem para quem pediu');
      return view('tell', { who });
    }
    if (!closedCard(task)) {
      ready.push('resumo para o card');
      return view('confirmed', ...(who ? [{ who }] : []));
    }
    return null;
  }
  if (task.consent || task.clientValidation === 'approved') {
    ready.push('passo a passo da Subida');
    return view('schedule');
  }
  if (task.promotions.hml.status === 'live' || task.stage === 'homologation') {
    if (homologGroupOf(snapshot.variables) && (!task.homologPost || task.homologPost.status === 'failed')) {
      ready.push('roteiro de teste', 'post do grupo');
      return view('post-test');
    }
    return view('wait', { who: task.requestedBy ?? 'homologação' });
  }
  if (task.promotions.dev.status === 'live' || (step('pr').state === 'done' && step('pr').counts['merged'])) {
    ready.push('PR juntado na dev');
    return view('to-staging');
  }
  const code = codeOf(task);
  if (step('pr').state === 'todo' && code.branches > 0 && code.files > 0) {
    ready.push(`${code.files} ${code.files === 1 ? 'arquivo' : 'arquivos'} na branch`);
    const reviewer = reviewerFor(task, snapshot.hotspots ?? [], myNameOf(snapshot));
    if (reviewer) ready.push(`revisor: ${reviewer.name}`);
    return view('open-pr', reviewer ? { reviewer } : {});
  }
  if (step('pr').state === 'now') return null;
  if (code.branches === 0) {
    ready.push('branch de produção');
    if (task.prevalidation?.findings.some((finding) => finding.path)) ready.push('onde mexer');
    return view('start');
  }
  return null;
}

/** O nome de quem está conectado ao Azure: a conta, como o Git e o Azure mostram. */
export const myNameOf = (snapshot: Pick<Snapshot, 'connections'>): string | undefined => snapshot.connections.find((connection) => connection.id === 'azure')?.account;

/* ------------------------------------------------- 6: revisor certo */

/** Quem conhece o código que a tarefa toca, para revisar (sem a própria pessoa). Os quentes primeiro. */
export function reviewerFor(task: Pick<Task, 'spec' | 'prevalidation' | 'reproduction' | 'fix' | 'wantedReviewers'>, heat: readonly RepoHeat[], me: string | undefined): { name: string; file: string } | undefined {
  if (task.wantedReviewers?.length) return undefined;
  for (const touch of hotTouches(task, heat)) {
    const person = othersWhoKnow(touch.file, me)[0];
    if (person) return { name: person.name, file: touch.file.path };
  }
  // Sem arquivo quente: quem mais mexeu num dos arquivos da tarefa.
  const wanted = taskFiles(task).map((file) => file.path.toLowerCase());
  for (const repo of heat) {
    for (const file of repo.files) {
      const path = file.path.toLowerCase();
      if (!wanted.some((each) => path === each || path.endsWith(`/${each}`) || each.endsWith(`/${path}`))) continue;
      const person = othersWhoKnow(file, me)[0];
      if (person) return { name: person.name, file: file.path };
    }
  }
  return undefined;
}

/** Um PR esperando revisão há mais de um dia ganha o lembrete: um por PR. */
export const REVIEW_NUDGE_HOURS = 24;
/** Uma pendência sem resposta há mais de um dia ganha a cobrança: uma por pendência. */
export const PENDING_NUDGE_HOURS = 24;

/** Os PRs da tarefa abertos há mais de um dia, com a chave do lembrete de cada um. */
export function stalePullRequests(task: Task, now: Date): Array<{ key: string; repository: string; id: number; since: string }> {
  const found: Array<{ key: string; repository: string; id: number; since: string }> = [];
  for (const env of ['dev', 'hml', 'prod'] as const) {
    const promotion = task.promotions[env];
    if (promotion.status !== 'pr-open' && promotion.status !== 'reviewing') continue;
    const since = promotion.updatedAt;
    if (!since || now.getTime() - Date.parse(since) < REVIEW_NUDGE_HOURS * 3_600_000) continue;
    for (const pr of promotion.pullRequests ?? []) {
      if (pr.done) continue;
      const key = `review:${pr.repository}:${pr.id}`;
      if (task.pilot?.nudged?.includes(key)) continue;
      found.push({ key, repository: pr.repository, id: pr.id, since });
    }
  }
  return found;
}

/** A cobrança da pendência, quando ela já passou de um dia e ainda não foi proposta. */
export function pendingNudge(task: Task, now: Date): { key: string; who: string; what?: string } | null {
  if (task.pilot?.answer || task.stage === 'done') return null;
  const waiting = task.waitingOn ?? (task.solve?.status === 'waiting' && task.solve.pending?.who ? { who: task.solve.pending.who, what: task.solve.pending.what, since: task.solve.at } : undefined);
  if (!waiting?.who || !waiting.since) return null;
  if (now.getTime() - Date.parse(waiting.since) < PENDING_NUDGE_HOURS * 3_600_000) return null;
  const key = `pending:${waiting.since}`;
  if (task.pilot?.nudged?.includes(key) || (task.waitingOn?.nudgedAt && task.waitingOn.nudgedAt >= waiting.since)) return null;
  return { key, who: waiting.who, ...(waiting.what ? { what: waiting.what } : {}) };
}

/* ------------------------------------------- 3, 4, 7: quem escreveu */

const plainText = (text: string): string => plainWords(text).join(' ');

/** A mesma pessoa: o nome todo, ou o primeiro nome quando só ele foi dito ("Marina" e "Marina Duarte"). */
export function samePerson(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = plainWords(a);
  const y = plainWords(b);
  if (x.length === 0 || y.length === 0) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((word) => long.includes(word));
}

/** A tarefa (aberta) que espera esta pessoa: a pendência dela. */
export function taskWaitingFor(tasks: readonly Task[], from: string): Task | undefined {
  return tasks.find((task) => {
    if (task.archivedAt || task.stage === 'done' || task.pilot?.answer) return false;
    const who = task.waitingOn?.who ?? (task.solve?.status === 'waiting' ? task.solve.pending?.who : undefined);
    return samePerson(who, from);
  });
}

/** Quanto tempo depois do aviso de que subiu uma resposta de quem pediu ainda conta como resposta ao aviso. */
export const REPLY_DAYS = 7;

/** A tarefa que subiu, cujo pedinte foi avisado há pouco e ainda não respondeu: a mensagem dele é sobre ela. */
export function taskToldTo(tasks: readonly Task[], from: string, at: Date): Task | undefined {
  return tasks.find((task) => {
    if (task.archivedAt || task.pilot?.reply || task.requesterTold?.how !== 'told' || closedCard(task)) return false;
    if (at.getTime() - Date.parse(task.requesterTold.at) > REPLY_DAYS * 86_400_000 || at.toISOString() < task.requesterTold.at) return false;
    return samePerson(requesterOf(task), from);
  });
}

const OK_WORDS = /\b(ok|okay|certo|certinho|funcion\w*|perfeit\w*|show|top|otimo|beleza|blz|valeu|obrigad\w*|aprovad\w*|ficou bom|ficou otimo|tudo certo|deu certo|conferi|confirmad\w*|massa|excelente)\b/;
const NOT_OK_WORDS = /\b(nao (funcion\w*|esta|ta|deu|aparece|carrega|abre|salva)|erro|errad\w*|problema|bug|quebr\w*|ainda (nao|esta|ta)|falh\w*|faltou|falta|nao ficou|continua)\b/;

/** O que a resposta de quem pediu diz: ficou ok, não ficou, ou não dá para saber. Só regras: a IA confirma quando há. */
export function replyVerdict(text: string): ReplyVerdict {
  const plain = plainText(text);
  if (!plain) return /[👍✅👏🙏🎉]/u.test(text) ? 'ok' : 'unclear';
  if (NOT_OK_WORDS.test(plain)) return 'not-ok';
  if (OK_WORDS.test(plain) || /[👍✅👏🎉]/u.test(text)) return 'ok';
  return 'unclear';
}

/** O comentário que vai para o card quando quem pediu manda um recado novo sobre ele (ideia 3). */
export function followUpComment(from: string, text: string): string {
  return `${from} mandou no Teams:\n\n${text.trim().slice(0, 2000)}`;
}

/** Os critérios novos, sem repetir os que o card já tem. */
export function newAcceptance(current: readonly string[], proposed: readonly string[]): string[] {
  const known = new Set(current.map(plainText));
  return proposed.map((line) => line.trim()).filter((line) => line.length > 3 && !known.has(plainText(line))).slice(0, 5);
}

/* --------------------------------------------- 2: começar no VS Code */

/** O resumo do card para o Copilot no VS Code: o que pedir, critérios, onde mexer, quem conhece e o que falta. */
export function briefingOf(task: Task, snapshot: Pick<Snapshot, 'systems' | 'repositories'> & Partial<Pick<Snapshot, 'hotspots'>>): string {
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const files = taskFiles(task).slice(0, 12);
  const hot = hotTouches(task, snapshot.hotspots ?? []);
  const branches = task.repositories.filter((entry) => entry.branch).map((entry) => `${snapshot.repositories.find((repo) => repo.id === entry.repositoryId)?.name ?? entry.repositoryId}: ${entry.branch}${entry.from ? ` (saiu de ${entry.from})` : ''}`);
  const lines = [
    `# ${task.cardId !== undefined ? `#${task.cardId} · ` : ''}${task.title}`,
    '',
    ...(system ? [`Sistema: ${system.name}`] : []),
    ...(task.requestedBy ? [`Quem pediu: ${task.requestedBy}`] : []),
    ...(task.card?.url ? [`Card: ${task.card.url}`] : []),
    '',
    '## O que foi pedido',
    task.summary.trim() || task.title,
    ...(task.acceptance.length > 0 ? ['', '## Critérios de aceite', ...task.acceptance.map((line) => `- [ ] ${line}`)] : []),
    ...(branches.length > 0 ? ['', '## Branch', ...branches.map((line) => `- ${line}`)] : []),
    ...(files.length > 0 ? ['', '## Onde mexer', ...files.map((file) => `- ${file.repository ? `${file.repository}: ` : ''}${file.path}`)] : []),
    ...(hot.length > 0 ? ['', '## Cuidado: arquivos que mais quebram', ...hot.map((touch) => `- ${touch.file.path} (${touch.file.fixes} correções recentes)`)] : []),
    ...(task.spec && (task.spec.status === 'approved' || task.spec.status === 'ready')
      ? ['', '## Especificação', ...task.spec.changes.map((line) => `- Muda: ${line}`), ...task.spec.keeps.map((line) => `- Não muda: ${line}`), ...task.spec.steps.map((line, index) => `${index + 1}. ${line}`)]
      : []),
    ...(task.stoppedAt?.note ? ['', '## Onde parei', task.stoppedAt.note] : []),
    ...(task.pilot?.homologFix?.status === 'ready' ? ['', '## A homologação voltou', task.pilot.homologFix.why, ...task.pilot.homologFix.plan.map((step) => `- ${step}`)] : []),
    '',
    '## Como trabalhar',
    '- Siga o AGENTS.md do repositório, quando houver.',
    '- Faça commits pequenos citando o card' + (task.cardId !== undefined ? ` (AB#${task.cardId})` : '') + '.',
    '- Escreva os testes dos critérios de aceite antes de dar por pronto.',
    '- Não abra PR sozinho: o Maestro prepara o PR e a pessoa aprova.',
  ];
  return lines.join('\n').slice(0, 12_000);
}

/* --------------------------------------------- 9: depende de outro time */

export interface Dependency {
  systemId: string;
  name: string;
  /** Onde o piloto viu: "o card cita", "o código de X". */
  why: string;
}

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'o', 'a', 'os', 'as', 'em', 'no', 'na', 'api', 'app', 'sistema', 'portal', 'servico', 'service', 'web', 'front', 'back', 'novo', 'nova']);
const nameWords = (name: string): string[] => plainWords(name).filter((word) => word.length > 2 && !STOP.has(word));

/** Outro sistema (de outro time) de que o card parece depender: o card cita, ou o que achou no código é do repositório dele. */
export function dependencyOf(task: Task, systems: readonly SystemDef[]): Dependency | undefined {
  if (task.stage === 'done' || task.waitingOn) return undefined;
  const mine = systems.find((system) => system.id === task.systemId);
  const text = plainText([task.title, task.summary, ...task.acceptance].join(' '));
  const repos = new Set(taskFiles(task).map((file) => file.repository).filter((each): each is string => Boolean(each)));
  for (const system of systems) {
    if (system.id === task.systemId || task.pilot?.notDependsOn?.includes(system.id)) continue;
    // Do mesmo projeto do Azure: é o mesmo time, não é dependência.
    if (mine && system.cards.azureProject === mine.cards.azureProject) continue;
    const words = nameWords(system.name);
    if (words.length > 0 && words.every((word) => new RegExp(`\\b${word}\\b`).test(text))) return { systemId: system.id, name: system.name, why: 'o card cita' };
    if (system.repositoryIds.some((id) => repos.has(id))) return { systemId: system.id, name: system.name, why: 'o código achado é deles' };
  }
  return undefined;
}

/* --------------------------------------------- 8: o rascunho aprende */

/** Quantos costumes ficam guardados. */
export const HABITS_KEPT = 40;
const HABIT_WORDS = 3;
const TITLE_STOP = new Set([...STOP, 'para', 'com', 'que', 'por', 'um', 'uma', 'ao', 'aos', 'se', 'nao', 'mais', 'quando', 'ser', 'ter', 'fazer', 'ajustar', 'criar', 'corrigir', 'mudar']);

/** As palavras que dizem do que o card trata: as mais longas do título, sem as comuns. */
export function topicWords(title: string): string[] {
  const words = [...new Set(plainWords(title).filter((word) => word.length > 3 && !TITLE_STOP.has(word)))];
  return words.sort((a, b) => b.length - a.length).slice(0, HABIT_WORDS);
}

/** O que a IA (ou o costume) escolheu em cada card, antes de a pessoa mexer: guardado no rascunho para comparar no "Criar". */
export type DraftPick = Array<{ type: string; parentId?: number }>;

export function pickOf(cards: readonly SpokenCard[]): DraftPick {
  return cards.map((card) => ({ type: card.type, ...(card.parent?.kind === 'card' ? { parentId: card.parent.id } : {}) }));
}

const matchesHabit = (habit: DraftHabit, words: readonly string[], systemId: string | undefined): boolean =>
  (!habit.systemId || habit.systemId === systemId) && habit.words.filter((word) => words.includes(word)).length >= Math.min(2, habit.words.length);

/** O que a pessoa corrigiu (tipo e card de cima) vira costume, ou reforça um que já existe. */
export function learnHabits(draft: Pick<SpokenDraft, 'systemId' | 'parents' | 'picked'>, cards: readonly SpokenCard[], habits: readonly DraftHabit[], at: string, newId: () => string): DraftHabit[] {
  const picked = draft.picked;
  if (!picked) return [...habits];
  let next = [...habits];
  cards.forEach((card, index) => {
    const before = picked[index];
    if (!before) return;
    const parentId = card.parent?.kind === 'card' ? card.parent.id : undefined;
    const typeChanged = Boolean(card.type) && card.type !== before.type;
    const parentChanged = parentId !== undefined && parentId !== before.parentId;
    if (!typeChanged && !parentChanged) return;
    const words = topicWords(card.title);
    if (words.length === 0) return;
    const parentTitle = parentId !== undefined ? (draft.parents.find((parent) => parent.id === parentId)?.title ?? `#${parentId}`) : undefined;
    const found = next.find((habit) => matchesHabit(habit, words, draft.systemId));
    const change: Partial<DraftHabit> = { ...(typeChanged ? { type: card.type } : {}), ...(parentChanged && parentTitle ? { parent: { id: parentId!, title: parentTitle } } : {}) };
    if (found) next = next.map((habit) => (habit === found ? { ...habit, ...change, at, times: habit.times + 1 } : habit));
    else next = [{ id: newId(), ...(draft.systemId ? { systemId: draft.systemId } : {}), words, ...change, at, times: 1 }, ...next];
  });
  return next.slice(0, HABITS_KEPT);
}

/** Os costumes aplicados aos cards do rascunho: o tipo e o card de cima de sempre, com o porquê para a pessoa ver. */
export function withHabits(cards: readonly SpokenCard[], habits: readonly DraftHabit[] | undefined, draft: Pick<SpokenDraft, 'systemId' | 'parents' | 'types'>): SpokenCard[] {
  if (!habits?.length) return [...cards];
  return cards.map((card) => {
    const words = topicWords(card.title);
    const habit = habits.find((each) => matchesHabit(each, words, draft.systemId));
    if (!habit) return card;
    const type = habit.type && draft.types.includes(habit.type) && card.type !== habit.type ? habit.type : undefined;
    const parentKnown = habit.parent && draft.parents.some((parent) => parent.id === habit.parent!.id);
    const parent = parentKnown && !(card.parent?.kind === 'card' && card.parent.id === habit.parent!.id) && card.parent?.kind !== 'draft' ? habit.parent : undefined;
    if (!type && !parent) return card;
    return {
      ...card,
      ...(type ? { type } : {}),
      ...(parent ? { parent: { kind: 'card' as const, id: parent.id } } : {}),
      learned: { habitId: habit.id, text: habitText(habit) },
    };
  });
}

/** O costume em palavras: "Pagamentos e boleto → Bug, dentro de RTB Pagamentos". */
export function habitText(habit: Pick<DraftHabit, 'words' | 'type' | 'parent'>): string {
  const what = [habit.type, habit.parent ? `dentro de ${habit.parent.title}` : undefined].filter(Boolean).join(', ');
  return `"${habit.words.join(' ')}" → ${what}`;
}

/* --------------------------------------------- 10: aprovar pelo Teams */

/** O código do resumo: a resposta que cita ele é sobre ele. */
export const digestCode = (at: string): string => `#A-${at.slice(5, 7)}${at.slice(8, 10)}${at.slice(11, 13)}${at.slice(14, 16)}`;

/** O resumo do que espera aprovação, numerado, para mandar no Teams. */
export function approvalDigest(requests: ReadonlyArray<Pick<ChatRequest, 'id'>>, labelOf: (id: string) => string, code: string): string {
  const lines = requests.slice(0, 20).map((request, index) => `${index + 1}. ${labelOf(request.id)}`);
  return [
    `Maestro ${code}: ${requests.length === 1 ? '1 coisa espera' : `${requests.length} coisas esperam`} o seu ok.`,
    '',
    ...lines,
    ...(requests.length > 20 ? [`… e mais ${requests.length - 20} no app.`] : []),
    '',
    'Responda aqui: "aprovar" (tudo), "aprovar 1 3" ou "recusar 2". O Maestro aberto no seu computador faz o resto.',
  ].join('\n');
}

/** O que a pessoa respondeu ao resumo: os números a aprovar e a recusar. Nada reconhecido: `null`. */
export function readApprovalReply(text: string, count: number): { approve: number[]; refuse: number[] } | null {
  // "não pode", "não aprova" é recusa, não aprovação.
  const plain = plainText(text).replace(/\bnao\s+(pode|aprova\w*|ok|sim)\b/g, 'recusar');
  const all = Array.from({ length: count }, (_, index) => index + 1);
  const numbers = (part: string): number[] => [...part.matchAll(/\d+/g)].map((match) => Number(match[0])).filter((value) => value >= 1 && value <= count);
  const approveAt = plain.search(/\b(aprovar|aprova|aprovo|aprovado|sim|pode|ok)\b/);
  const refuseAt = plain.search(/\b(recusar|recusa|recuso|nao|negar|nega)\b/);
  if (approveAt < 0 && refuseAt < 0) return /^👍+$/u.test(text.trim()) ? { approve: all, refuse: [] } : null;
  const approvePart = approveAt < 0 ? '' : plain.slice(approveAt, refuseAt > approveAt ? refuseAt : undefined);
  const refusePart = refuseAt < 0 ? '' : plain.slice(refuseAt, approveAt > refuseAt ? approveAt : undefined);
  const refuse = refuseAt < 0 ? [] : numbers(refusePart).length > 0 ? numbers(refusePart) : /\b(tudo|todos|todas)\b/.test(refusePart) || approveAt < 0 ? all : [];
  const approve = approveAt < 0 ? [] : numbers(approvePart).length > 0 ? numbers(approvePart) : all.filter((each) => !refuse.includes(each));
  return { approve: [...new Set(approve)].filter((each) => !refuse.includes(each)), refuse: [...new Set(refuse)] };
}

/** Quanto tempo entre um resumo e outro, no mínimo. */
export const DIGEST_EVERY_MS = 2 * 3_600_000;

/* ------------------------------------------------------------- leitura */

const isText = (value: unknown, max = 4000): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const strings = (value: unknown, max = 60): string[] => (Array.isArray(value) ? value.filter((each): each is string => isText(each, 400)).slice(0, max) : []);

/** O que o piloto guardou numa tarefa, conferido: o que não tem a forma certa fica de fora. */
export function readTaskPilot(value: unknown): TaskPilot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const said = (entry: unknown): { from: string; text: string; at: string } | undefined => {
    if (!entry || typeof entry !== 'object') return undefined;
    const each = entry as Record<string, unknown>;
    return isText(each['from'], 200) && isText(each['text']) && isText(each['at'], 40) ? { from: each['from'], text: each['text'], at: each['at'] } : undefined;
  };
  const answer = said(raw['answer']);
  const replyRaw = raw['reply'] as Record<string, unknown> | undefined;
  const reply = said(replyRaw);
  const verdict = replyRaw?.['verdict'];
  const fixRaw = raw['homologFix'] as Record<string, unknown> | undefined;
  const fix =
    fixRaw && isText(fixRaw['of'], 40) && isText(fixRaw['at'], 40) && ['writing', 'ready', 'failed'].includes(String(fixRaw['status']))
      ? {
          of: fixRaw['of'],
          at: fixRaw['at'],
          status: fixRaw['status'] as HomologFix['status'],
          why: typeof fixRaw['why'] === 'string' ? fixRaw['why'].slice(0, 2000) : '',
          plan: strings(fixRaw['plan'], 8),
          files: strings(fixRaw['files'], 12),
          by: fixRaw['by'] === 'ai' ? ('ai' as const) : ('rules' as const),
          ...(isText(fixRaw['proposedAt'], 40) ? { proposedAt: fixRaw['proposedAt'] } : {}),
        }
      : undefined;
  const pilot: TaskPilot = {
    ...(answer ? { answer } : {}),
    ...(strings(raw['nudged']).length > 0 ? { nudged: strings(raw['nudged']) } : {}),
    ...(strings(raw['followUps'], 100).length > 0 ? { followUps: strings(raw['followUps'], 100) } : {}),
    ...(reply && (verdict === 'ok' || verdict === 'not-ok' || verdict === 'unclear') ? { reply: { ...reply, verdict, ...(isText(replyRaw?.['handledAt'], 40) ? { handledAt: replyRaw['handledAt'] as string } : {}) } } : {}),
    ...(fix ? { homologFix: fix } : {}),
    ...(strings(raw['notDependsOn']).length > 0 ? { notDependsOn: strings(raw['notDependsOn']) } : {}),
  };
  return Object.keys(pilot).length > 0 ? pilot : undefined;
}

export function readDraftHabits(value: unknown): DraftHabit[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): DraftHabit[] => {
      if (!entry || typeof entry !== 'object') return [];
      const raw = entry as Record<string, unknown>;
      const words = strings(raw['words'], 5);
      const parentRaw = raw['parent'] as Record<string, unknown> | undefined;
      const parent = parentRaw && typeof parentRaw['id'] === 'number' && isText(parentRaw['title'], 300) ? { id: parentRaw['id'], title: parentRaw['title'] } : undefined;
      const type = isText(raw['type'], 80) ? raw['type'] : undefined;
      if (!isText(raw['id'], 80) || words.length === 0 || !isText(raw['at'], 40) || (!type && !parent)) return [];
      return [{ id: raw['id'], ...(isText(raw['systemId'], 80) ? { systemId: raw['systemId'] } : {}), words, ...(type ? { type } : {}), ...(parent ? { parent } : {}), at: raw['at'], times: typeof raw['times'] === 'number' && raw['times'] > 0 ? Math.min(999, Math.round(raw['times'])) : 1 }];
    })
    .slice(0, HABITS_KEPT);
}

export function readTeamsApprovals(value: unknown): TeamsApprovals | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (!isText(raw['chatId'], 400) || !isText(raw['chatName'], 200)) return undefined;
  const lastRaw = raw['last'] as Record<string, unknown> | undefined;
  const last = lastRaw && isText(lastRaw['at'], 40) && isText(lastRaw['code'], 20) ? { at: lastRaw['at'], code: lastRaw['code'], ids: strings(lastRaw['ids'], 40), ...(isText(lastRaw['messageId'], 200) ? { messageId: lastRaw['messageId'] } : {}) } : undefined;
  return { chatId: raw['chatId'], chatName: raw['chatName'], ...(last ? { last } : {}), ...(strings(raw['read'], 100).length > 0 ? { read: strings(raw['read'], 100) } : {}) };
}
