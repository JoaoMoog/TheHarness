import type { Snapshot } from '../snapshot';
import { buildTimeline, forecasts, healthGrid, liveFeed, needsAttention, upcomingReleases, agentBusy } from './room';
import { serviceNeedsAttention } from '../delivery/datadog';
import { costConfig, costJumps } from '../delivery/aws-cost';
import { dayLogStatus, dayLogWaiting } from '../checkin/day-log';
import { hoursWaiting } from '../tasks/work-log';
import { weekReady } from '../tasks/week';
import { BLOCK_COLUMN, ROOM_BLOCKS } from './layout';
import type { RoomBlockId } from './layout';
import { BLOCK_MOMENTS, MOMENT_BLOCKS, nextMomentOf } from './moment';
import type { DayMoment } from './moment';

/**
 * "Blocos que só falam quando têm algo a dizer" (0.30.0). Antes a Sala mostrava
 * tudo com o mesmo peso, e o olho não sabia onde pousar. Agora cada bloco da
 * área principal diz se tem algo a dizer:
 *
 * - `speaks`: aparece, como sempre;
 * - `calm`: tem dados e está tudo bem (a saúde toda verde, nenhum serviço em
 *   alerta): vira um nome na linha "Tudo certo", no pé da Sala;
 * - `later`: é de outra hora do dia (o Check-in no fim do dia): vira um nome na
 *   linha "Para depois", dizendo quando volta.
 *
 * Um bloco vazio porque falta conectar algo continua falando: a tela vazia
 * ensina o que fazer. Os números, a caixa, as tarefas e os erros em produção
 * sempre falam. Qualquer nome nas linhas abre o bloco com um clique.
 */

export type BlockVoice = { kind: 'speaks' } | { kind: 'calm' } | { kind: 'later'; back: DayMoment };

const SPEAKS: BlockVoice = { kind: 'speaks' };
const CALM: BlockVoice = { kind: 'calm' };

/** O fluxo ao vivo fala quando algo aconteceu nas últimas horas. */
export const FEED_RECENT_HOURS = 3;

export interface VoiceContext {
  now: Date;
  systemId: string | null;
  /** O momento do dia, quando a Sala acompanha o dia; sem ele, os blocos de hora falam sempre. */
  moment?: DayMoment;
}

function feedVoice(snapshot: Snapshot, { now, systemId }: VoiceContext): BlockVoice {
  const events = liveFeed(snapshot, now, systemId);
  if (events.length === 0) return SPEAKS;
  if (snapshot.tasks.some(agentBusy)) return SPEAKS;
  const since = now.getTime() - FEED_RECENT_HOURS * 3_600_000;
  return events.some((event) => new Date(event.at).getTime() >= since || event.kind === 'run-failed') ? SPEAKS : CALM;
}

function timelineVoice(snapshot: Snapshot, { now, systemId }: VoiceContext): BlockVoice {
  // Sem nada conectado, a linha do tempo vazia ensina o que conectar.
  if (snapshot.pipelines.length === 0 && snapshot.repositories.length === 0) return SPEAKS;
  const today = buildTimeline(snapshot, now, systemId, 'day');
  if (today.marks.length > 0) return SPEAKS;
  // Sem nada hoje, mas com Subida marcada: a linha do tempo é onde ela aparece.
  return upcomingReleases(snapshot, now).length > 0 ? SPEAKS : CALM;
}

function healthVoice(snapshot: Snapshot, { now, systemId }: VoiceContext): BlockVoice {
  const rows = healthGrid(snapshot, now, systemId);
  if (rows.length === 0) return SPEAKS;
  const busy = rows.some((row) => row.cells.some((cell) => cell.state === 'running' || cell.state === 'release'));
  return busy || rows.some(needsAttention) ? SPEAKS : CALM;
}

function servicesVoice(snapshot: Snapshot): BlockVoice {
  const services = snapshot.datadog?.services ?? [];
  if (services.length === 0) return SPEAKS;
  return services.some(serviceNeedsAttention) ? SPEAKS : CALM;
}

function awsCostVoice(snapshot: Snapshot, { now }: VoiceContext): BlockVoice {
  const reading = snapshot.awsCost;
  if (!reading) return SPEAKS;
  return costJumps(reading, snapshot, costConfig(snapshot.variables).alertPercent, now).length > 0 ? SPEAKS : CALM;
}

function forecastsVoice(snapshot: Snapshot, { now, systemId }: VoiceContext): BlockVoice {
  const items = forecasts(snapshot, now, systemId);
  if (items.length === 0) return SPEAKS;
  return items.some((item) => item.status !== 'on-track') ? SPEAKS : CALM;
}

/** O Check-in fala no fim do dia, numa conversa aberta, ou quando o lembrete de registrar o dia já tocou. */
function checkinVoice(snapshot: Snapshot, { now, moment }: VoiceContext): BlockVoice {
  if (!moment || BLOCK_MOMENTS.checkin!.includes(moment)) return SPEAKS;
  if (snapshot.conversation && !snapshot.conversation.endedAt) return SPEAKS;
  if (dayLogWaiting(snapshot, now)) return SPEAKS;
  return { kind: 'later', back: nextMomentOf('checkin', moment)! };
}

/** O Meu dia fala de manhã e no fim do dia, na sexta à tarde (a semana) e com horas esperando para ir ao card. */
function myDayVoice(snapshot: Snapshot, { now, moment }: VoiceContext): BlockVoice {
  if (!moment || BLOCK_MOMENTS.myDay!.includes(moment)) return SPEAKS;
  if (weekReady(now, snapshot.settings.workday)) return SPEAKS;
  if (snapshot.features.cards && dayLogStatus(snapshot, now) === 'done' && hoursWaiting(snapshot, now) > 0) return SPEAKS;
  return { kind: 'later', back: nextMomentOf('myDay', moment)! };
}

const RULES: Partial<Record<RoomBlockId, (snapshot: Snapshot, context: VoiceContext) => BlockVoice>> = {
  feed: feedVoice,
  timeline: timelineVoice,
  health: healthVoice,
  services: (snapshot) => servicesVoice(snapshot),
  awsCost: awsCostVoice,
  forecasts: forecastsVoice,
  checkin: checkinVoice,
  myDay: myDayVoice,
};

/** Se o bloco tem algo a dizer agora. Os blocos que sobem no momento do dia sempre falam. */
export function blockVoice(block: RoomBlockId, snapshot: Snapshot, context: VoiceContext): BlockVoice {
  if (BLOCK_COLUMN[block] !== 'main') return SPEAKS;
  if (context.moment && MOMENT_BLOCKS[context.moment].includes(block)) return SPEAKS;
  const rule = RULES[block];
  return rule ? rule(snapshot, context) : SPEAKS;
}

/** O que cada bloco tem a dizer agora, de uma vez. */
export function roomVoices(snapshot: Snapshot, context: VoiceContext): Record<RoomBlockId, BlockVoice> {
  return Object.fromEntries(ROOM_BLOCKS.map((block) => [block, blockVoice(block, snapshot, context)])) as Record<RoomBlockId, BlockVoice>;
}

/**
 * A área principal arrumada: o que sobe no momento do dia primeiro, depois os
 * outros que falam, na ordem de sempre; os calmos e os de outra hora vão para
 * as linhas do pé. `opened` são os que a pessoa abriu pelas linhas: falam.
 */
export function arrangeMain(
  blocks: readonly RoomBlockId[],
  voices: Readonly<Record<RoomBlockId, BlockVoice>>,
  { moment, opened = [] }: { moment?: DayMoment; opened?: readonly RoomBlockId[] } = {},
): { shown: RoomBlockId[]; calm: RoomBlockId[]; later: Array<{ block: RoomBlockId; back: DayMoment }> } {
  const first = moment ? MOMENT_BLOCKS[moment].filter((block) => blocks.includes(block)) : [];
  const ordered = [...first, ...blocks.filter((block) => !first.includes(block))];
  const shown: RoomBlockId[] = [];
  const calm: RoomBlockId[] = [];
  const later: Array<{ block: RoomBlockId; back: DayMoment }> = [];
  for (const block of ordered) {
    const voice = voices[block];
    if (voice.kind === 'speaks' || opened.includes(block)) shown.push(block);
    else if (voice.kind === 'calm') calm.push(block);
    else later.push({ block, back: voice.back });
  }
  return { shown, calm, later };
}
