import type { Trail, TrailStepId } from './trail';

/**
 * O card que se mantém em dia (ideia 12, 17/12): o caminho da tarefa (código,
 * PR, pipeline, homologação, Subida, produção) diz o que já foi feito, o que
 * falta e o andamento. Quando isso muda, o Maestro propõe trocar só "O que foi
 * feito" e "Como está" da descrição do card, em "Para aprovar": o resto da
 * descrição fica como a pessoa escreveu.
 */

export interface StoryNow {
  done: string[];
  next: string;
  progress: number;
}

/** O andamento de cada etapa, na régua do card (commit 50–70, com teste 75–85, PR 90). */
const PROGRESS: Partial<Record<TrailStepId, number>> = { code: 50, pr: 85, pipeline: 70, homolog: 92, release: 96, prod: 100 };
/** A ordem em que as etapas contam o que foi feito. */
const ORDER: readonly TrailStepId[] = ['code', 'pr', 'pipeline', 'homolog', 'release', 'prod'];

export interface StoryWords {
  done: Partial<Record<TrailStepId, (counts: Trail['steps'][number]['counts']) => string>>;
  now: Partial<Record<TrailStepId, string>>;
  next: Partial<Record<TrailStepId, string>>;
  finished: string;
}

/**
 * O que o caminho diz hoje. `null` quando ainda não há nada feito: um card que
 * nem começou não precisa de atualização.
 */
export function storyFromTrail(trail: Trail, words: StoryWords): StoryNow | null {
  const byId = new Map(trail.steps.map((step) => [step.id, step]));
  const done: string[] = [];
  let progress = 0;
  for (const id of ORDER) {
    const step = byId.get(id);
    if (!step) continue;
    if (step.state === 'done') {
      const line = words.done[id]?.(step.counts);
      if (line) done.push(line);
      progress = Math.max(progress, PROGRESS[id] ?? 0);
    } else if (step.state === 'now') {
      const line = words.now[id];
      if (line) done.push(line);
      progress = Math.max(progress, (PROGRESS[id] ?? 0) - 5);
    }
  }
  if (done.length === 0) return null;
  // O próximo passo vem depois do mais adiantado que já andou (um PR sem número não faz voltar atrás).
  const furthest = Math.max(...ORDER.map((id, index) => (byId.get(id)?.state === 'done' || byId.get(id)?.state === 'now' ? index : -1)));
  const pending = ORDER.slice(furthest + 1).find((id) => byId.get(id)?.state !== 'done');
  const next = pending ? (words.next[pending] ?? '') : words.finished;
  return { done, next, progress: Math.min(100, progress) };
}

/** A chave do momento do card: o mesmo momento não é proposto duas vezes. */
export const storyKey = (taskId: string, story: StoryNow): string => `${taskId}:${story.progress}:${story.done.length}`;
