/**
 * O plano que o mharness entrega ao agendador no Azure DevOps para uma Subida
 * agendada, e o que volta dele nas etiquetas da execução.
 */

export interface SchedulerPlan {
  /** Depois disso (a hora marcada mais a tolerância), o agendador não sobe nada. */
  deadline: string;
  /** Quanto tempo ele espera os pull requests entrarem depois da hora. */
  mergeWaitMinutes: number;
  /** `commit`: o commit guardado da branch de release; se ela estiver em outro, nada sobe. */
  pullRequests: Array<{ project: string; repository: string; id: number; commit?: string }>;
  /** `pullRequest`: o índice, em `pullRequests`, do que leva o repositório desta pipeline; ela roda no commit que ele criou. */
  pipelines: Array<{ project: string; id: number; branch: string; stagesToSkip: string[]; pullRequest?: number }>;
}

/** O máximo de um job sem agente no Azure Pipelines é 30 dias: uma Subida agendada fica dentro disso, com folga. */
export const SCHEDULER_MAX_DAYS = 29;

/** O plano em base64, para ir como parâmetro sem quebrar o YAML. */
export function encodePlan(plan: SchedulerPlan): string {
  const bytes = new TextEncoder().encode(JSON.stringify(plan));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decodePlan(encoded: string): SchedulerPlan {
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as SchedulerPlan;
}

/** Os minutos até a hora marcada, arredondados para cima: nunca antes da hora. */
export function delayMinutes(scheduledFor: string, now: string | Date): number {
  const ms = new Date(scheduledFor).getTime() - new Date(now).getTime();
  return Math.max(0, Math.ceil(ms / 60_000));
}

/** Como a execução do agendador terminou, pelas etiquetas que ela deixou. */
export type SchedulerOutcome =
  | { kind: 'done'; runs: Map<number, number> }
  | { kind: 'late' }
  | { kind: 'abandoned' }
  /** A branch de release não estava mais no commit guardado: nada subiu. */
  | { kind: 'moved' }
  | { kind: 'not-merged' }
  /** Juntou, mas não deu para rodar todas as pipelines. */
  | { kind: 'merged'; runs: Map<number, number> }
  | { kind: 'unknown' };

export function schedulerOutcome(tags: readonly string[]): SchedulerOutcome {
  const runs = new Map<number, number>();
  for (const tag of tags) {
    const match = /^mharness-run:(\d+):(\d+)$/.exec(tag);
    if (match) runs.set(Number(match[1]), Number(match[2]));
  }
  if (tags.includes('mharness:done')) return { kind: 'done', runs };
  if (tags.includes('mharness:late')) return { kind: 'late' };
  if (tags.includes('mharness:abandoned')) return { kind: 'abandoned' };
  if (tags.includes('mharness:moved')) return { kind: 'moved' };
  if (tags.includes('mharness:not-merged')) return { kind: 'not-merged' };
  if (tags.includes('mharness:merged')) return { kind: 'merged', runs };
  return { kind: 'unknown' };
}
