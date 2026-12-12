import type { Snapshot } from '../snapshot';
import type { Release, Task } from '../model';
import { t } from '../../presentation/textos';

/**
 * Fechar o ciclo com quem pediu: quando o pedido de alguém chega em produção,
 * o Maestro prepara a mensagem para essa pessoa, com o texto de negócio das
 * notas de versão ("o que você pediu está no ar, e é assim que usa"). Nada é
 * enviado sozinho: a pessoa confere, copia e cola no Teams (o app só lê o
 * Teams), e marca que avisou.
 */

/** Por quantos dias depois de chegar em produção o app lembra de avisar. Depois disso, a notícia é velha. */
export const TELL_REQUESTER_DAYS = 14;

/** Uma tarefa que chegou em produção e cujo pedinte ainda não sabe. */
export interface Delivered {
  task: Task;
  /** Quem pediu, como foi anotado. */
  who: string;
  /** Quando chegou em produção. */
  liveAt: string;
  /** A Subida que levou a tarefa, quando foi por uma. */
  release?: Release;
  /** A conversa do Teams de onde o pedido veio, para abrir e colar. */
  chatUrl?: string;
}

/** Quem pediu a tarefa: o que a pessoa anotou, ou quem mandou a mensagem. */
export function requesterOf(task: Pick<Task, 'requestedBy' | 'origin'>): string | undefined {
  const who = task.requestedBy?.trim() || task.origin?.request.from?.trim();
  return who || undefined;
}

/** A Subida mais nova, já no ar, que levou a tarefa. */
export function liveReleaseOf(snapshot: Pick<Snapshot, 'releases'>, taskId: string): Release | undefined {
  return (snapshot.releases ?? [])
    .filter((release) => release.status === 'live' && release.taskIds.includes(taskId))
    .sort((a, b) => releaseAt(b).localeCompare(releaseAt(a)))[0];
}

const releaseAt = (release: Release): string => release.updatedAt ?? release.scheduledFor ?? release.createdAt;

/** Quando a tarefa chegou em produção: pela subida dela, ou pela Subida que a levou. Ausente enquanto não chegou. */
export function liveAtOf(snapshot: Pick<Snapshot, 'releases'>, task: Task): { at: string; release?: Release } | undefined {
  const release = liveReleaseOf(snapshot, task.id);
  if (release) return { at: releaseAt(release), release };
  const prod = task.promotions.prod;
  if (prod.status === 'live' && prod.updatedAt) return { at: prod.updatedAt };
  return undefined;
}

/** As tarefas que chegaram em produção nos últimos dias e cujo pedinte ainda não foi avisado, as mais novas primeiro. */
export function deliveredToTell(snapshot: Pick<Snapshot, 'tasks' | 'releases'>, now: Date, systemId: string | null = null): Delivered[] {
  const since = now.getTime() - TELL_REQUESTER_DAYS * 86_400_000;
  const items: Delivered[] = [];
  for (const task of snapshot.tasks) {
    if (task.requesterTold || (systemId !== null && task.systemId !== systemId)) continue;
    const who = requesterOf(task);
    if (!who) continue;
    const live = liveAtOf(snapshot, task);
    if (!live || Date.parse(live.at) < since || Date.parse(live.at) > now.getTime() + 60_000) continue;
    const chatUrl = task.origin?.request.chat?.url;
    items.push({ task, who, liveAt: live.at, ...(live.release ? { release: live.release } : {}), ...(chatUrl ? { chatUrl } : {}) });
  }
  return items.sort((a, b) => b.liveAt.localeCompare(a.liveAt));
}

/**
 * A frase da tarefa nas notas de versão para quem é de negócio: a linha da
 * lista que leva o número do card, sem o número. Sem notas, ou sem a linha, nada.
 */
export function businessLineOf(release: Release | undefined, cardId: number | undefined): string | undefined {
  if (!release?.notes?.text || cardId === undefined) return undefined;
  const mark = `(#${cardId})`;
  const line = release.notes.text.split(/\r?\n/).find((each) => each.trim().startsWith('- ') && each.includes(mark));
  const said = line?.trim().slice(2).replace(mark, '').replace(/\s+/g, ' ').trim();
  return said || undefined;
}

/** O primeiro nome, para a mensagem soar como gente: "Marina Duarte" vira "Marina". Um time fica inteiro. */
export function firstName(who: string): string {
  const trimmed = who.trim();
  if (/^(equipe|time|turma|pessoal|squad)\b/i.test(trimmed)) return trimmed;
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

/** Quantos critérios de aceite vão como "é assim que usa". */
const HOW_TO_LINES = 3;

/** A mensagem para quem pediu, pronta para revisar e colar no Teams. */
export function tellRequesterText(snapshot: Pick<Snapshot, 'releases'>, task: Task, who = requesterOf(task) ?? ''): string {
  const live = liveAtOf(snapshot, task);
  const line = businessLineOf(live?.release, task.cardId);
  const howTo = task.acceptance.map((each) => each.trim()).filter(Boolean).slice(0, HOW_TO_LINES);
  return t.people.tell.text({
    name: firstName(who),
    title: task.title,
    ...(task.cardId !== undefined ? { cardId: task.cardId } : {}),
    ...(line ? { line } : {}),
    howTo,
  });
}
