import type { Snapshot } from '../../domain/snapshot';
import { dayOf, frameOf, timelineDay } from '../../domain/control/time-machine';
import type { RoomFrame, TimelineDay } from '../../domain/control/time-machine';

/**
 * A linha do tempo do app de exemplo: três dias inventados a partir da Sala de
 * agora, com uma pipeline que quebrou e voltou, erros em produção que subiram
 * e uma Subida que ficou no ar. O app de verdade guarda os retratos que viu.
 */
export function sampleTimeline(snapshot: Snapshot, now: Date, day?: string): TimelineDay {
  const current = frameOf(snapshot, now);
  const at = (daysBack: number, hour: number, minute = 0): string => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack, hour, minute).toISOString();
  const pipelines = current.pipelines.length > 0 ? current.pipelines : [{ name: 'Portal - build', status: 'ok' as const }, { name: 'Pagamentos - build', status: 'ok' as const }];
  const firstPipeline = pipelines[0]!.name;
  const doing = current.doing.length > 0 ? current.doing : [{ title: 'Segunda via do boleto com valor errado', card: 4498, stage: 'doing' as const }];
  const quiet = (when: string): RoomFrame => ({ ...current, at: when, pipelines: pipelines.map((pipeline) => ({ ...pipeline, status: 'ok' as const })), errors: [], incidents: [], releases: [], doing, waiting: 2, agents: 0 });
  const frames: RoomFrame[] = [];
  for (const back of [2, 1]) {
    frames.push(quiet(at(back, 8, 30)));
    frames.push({ ...quiet(at(back, 11, 10)), waiting: 4, agents: 1 });
    frames.push({ ...quiet(at(back, 14, 52)), pipelines: pipelines.map((pipeline) => ({ ...pipeline, status: pipeline.name === firstPipeline ? ('failed' as const) : pipeline.status })), waiting: 4 });
    frames.push({
      ...quiet(at(back, 15, 0)),
      pipelines: pipelines.map((pipeline) => ({ ...pipeline, status: pipeline.name === firstPipeline ? ('failed' as const) : pipeline.status })),
      errors: [{ service: 'pagamento-api', count: back === 1 ? 38 : 12, alert: back === 1 }],
      incidents: back === 1 ? [{ alarm: 'pagamento-api 5xx alto' }] : [],
      waiting: 5,
    });
    frames.push({ ...quiet(at(back, 16, 20)), errors: [{ service: 'pagamento-api', count: 6, alert: false }], waiting: 3 });
    frames.push({ ...quiet(at(back, 18, 5)), releases: [{ name: `release/${dayOf(at(back, 18))}-1800`, status: 'pipeline-running' }], waiting: 2 });
    frames.push({ ...quiet(at(back, 18, 25)), releases: [{ name: `release/${dayOf(at(back, 18))}-1800`, status: 'live' }], waiting: 1 });
  }
  frames.push(quiet(at(0, 8, 40)));
  frames.push({ ...current, at: now.toISOString() });
  const byDay = new Map<string, RoomFrame[]>();
  for (const frame of frames.filter((each) => each.at <= now.toISOString())) byDay.set(dayOf(frame.at), [...(byDay.get(dayOf(frame.at)) ?? []), frame]);
  const days = [...byDay.keys()].sort();
  const chosen = day && byDay.has(day) ? day : days.at(-1)!;
  const before = days.filter((each) => each < chosen).at(-1);
  return timelineDay(days, chosen, byDay.get(chosen) ?? [], before ? byDay.get(before)!.at(-1) : undefined);
}
