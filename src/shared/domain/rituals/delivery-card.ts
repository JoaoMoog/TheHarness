import type { Snapshot } from '../snapshot';
import type { Release, Task } from '../model';
import { liveSince } from '../delivery/health';
import { businessLineOf, requesterOf } from '../delivery/tell-requester';
import { t } from '../../presentation/textos';

/**
 * O cartão de entrega (0.50.0): quando uma Subida termina bem, um cartão com o
 * que entrou, quem pediu e como produção ficou, pronto para o grupo do time
 * no Teams (depois do "Aprovar") ou para copiar como imagem. Sem IA: usa as
 * notas de negócio que já existem; a imagem é desenhada na própria tela.
 */

/** Quantas linhas do que mudou cabem no cartão. */
export const CARD_LINES = 4;
/** Por quantos dias depois de ir ao ar a Subida ainda oferece o cartão. */
export const CARD_DAYS = 7;

export interface DeliveryCard {
  releaseId: string;
  /** O dia em que foi ao ar, ISO. */
  liveAt: string;
  /** A frase grande: a primeira linha das notas de negócio, ou "N melhorias no sistema X". */
  headline: string;
  /** O que mudou, em linhas curtas para quem usa. */
  lines: string[];
  /** Quantas tarefas a Subida levou. */
  changes: number;
  /** Quantas pessoas (ou áreas) pediram. */
  askedBy: number;
  /** Os nomes de quem pediu, os primeiros. */
  askers: string[];
  /** Os erros em produção depois de subir, quando a saúde foi conferida. */
  errors?: number;
  /** O sistema, quando a Subida é de um só. */
  system?: string;
}

const DAY = 86_400_000;

const tasksOf = (snapshot: Pick<Snapshot, 'tasks'>, release: Release): Task[] => release.taskIds.flatMap((id) => snapshot.tasks.find((task) => task.id === id) ?? []);

/** A Subida terminou bem: no ar, sem saúde ruim, sem reversão e sem hotfix. */
export function deliveredWell(release: Release): boolean {
  if (release.status !== 'live' || release.rollback || release.hotfix) return false;
  const verdict = release.health?.worst ?? release.health?.verdict;
  return verdict !== 'bad';
}

/** As Subidas que podem ganhar o cartão agora: as que terminaram bem nos últimos dias. */
export function cardReleases(snapshot: Pick<Snapshot, 'releases'>, now: Date): Release[] {
  return (snapshot.releases ?? [])
    .filter((release) => deliveredWell(release) && now.getTime() - Date.parse(liveSince(release)) <= CARD_DAYS * DAY)
    .sort((a, b) => liveSince(b).localeCompare(liveSince(a)));
}

/** O cartão de uma Subida. */
export function deliveryCard(snapshot: Pick<Snapshot, 'tasks' | 'systems'>, release: Release): DeliveryCard {
  const tasks = tasksOf(snapshot, release);
  const lines = tasks
    .map((task) => businessLineOf(release, task.cardId) ?? task.title)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const askers = [...new Set(tasks.flatMap((task) => requesterOf(task) ?? []))];
  const systems = [...new Set(tasks.flatMap((task) => task.systemId ?? []))];
  const system = systems.length === 1 ? snapshot.systems.find((each) => each.id === systems[0])?.name : undefined;
  const health = release.health;
  const errors = health && health.checks > 0 ? health.errors.reduce((sum, each) => sum + each.count, 0) : undefined;
  const headline = lines.length === 1 ? lines[0]! : t.rituals.card.headline(tasks.length, system);
  return {
    releaseId: release.id,
    liveAt: liveSince(release),
    headline: headline.length > 110 ? `${headline.slice(0, 109)}…` : headline,
    lines: (lines.length === 1 ? [] : lines).slice(0, CARD_LINES),
    changes: tasks.length,
    askedBy: askers.length,
    askers: askers.slice(0, 4),
    ...(errors === undefined ? {} : { errors }),
    ...(system ? { system } : {}),
  };
}

/** O texto que vai junto do cartão no Teams (e que basta, quando a imagem não vai). */
export function deliveryCardText(snapshot: Pick<Snapshot, 'tasks' | 'systems'>, release: Release): string {
  const card = deliveryCard(snapshot, release);
  return t.rituals.card.text(card);
}
