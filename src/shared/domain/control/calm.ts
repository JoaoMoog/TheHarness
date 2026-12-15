import type { Snapshot } from '../snapshot';
import { forecasts, healthGrid, needsAttention } from './room';
import { serviceNeedsAttention } from '../delivery/datadog';
import { costConfig, costJumps } from '../delivery/aws-cost';
import { BLOCK_COLUMN, ROOM_BLOCKS } from './layout';
import type { RoomBlockId } from './layout';

/**
 * "Blocos que só falam quando têm algo a dizer" (0.30.0). Antes a Sala mostrava
 * tudo com o mesmo peso, e o olho não sabia onde pousar. Agora cada bloco da
 * área principal diz se tem algo a dizer:
 *
 * - `speaks`: aparece, como sempre;
 * - `calm`: tem dados e está tudo bem (a saúde toda verde, nenhum serviço em
 *   alerta): vira um nome na linha "Tudo certo", no pé da Sala.
 *
 * A linha "Para depois" (blocos de outra hora do dia) saiu na 0.64.0, junto com o momento do dia.
 *
 * Um bloco vazio porque falta conectar algo continua falando: a tela vazia
 * ensina o que fazer. Os números, a caixa, as tarefas e os erros em produção
 * sempre falam. Qualquer nome nas linhas abre o bloco com um clique.
 */

export type BlockVoice = { kind: 'speaks' } | { kind: 'calm' };

const SPEAKS: BlockVoice = { kind: 'speaks' };
const CALM: BlockVoice = { kind: 'calm' };

export interface VoiceContext {
  now: Date;
  systemId: string | null;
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

const RULES: Partial<Record<RoomBlockId, (snapshot: Snapshot, context: VoiceContext) => BlockVoice>> = {
  health: healthVoice,
  services: (snapshot) => servicesVoice(snapshot),
  awsCost: awsCostVoice,
  forecasts: forecastsVoice,
};

/** Se o bloco tem algo a dizer agora. */
export function blockVoice(block: RoomBlockId, snapshot: Snapshot, context: VoiceContext): BlockVoice {
  if (BLOCK_COLUMN[block] !== 'main') return SPEAKS;
  const rule = RULES[block];
  return rule ? rule(snapshot, context) : SPEAKS;
}

/** O que cada bloco tem a dizer agora, de uma vez. */
export function roomVoices(snapshot: Snapshot, context: VoiceContext): Record<RoomBlockId, BlockVoice> {
  return Object.fromEntries(ROOM_BLOCKS.map((block) => [block, blockVoice(block, snapshot, context)])) as Record<RoomBlockId, BlockVoice>;
}

/**
 * A área principal arrumada: os que falam, na ordem de sempre; os calmos vão
 * para a linha "Tudo certo". `opened` são os que a pessoa abriu pela linha: falam.
 */
export function arrangeMain(
  blocks: readonly RoomBlockId[],
  voices: Readonly<Record<RoomBlockId, BlockVoice>>,
  { opened = [] }: { opened?: readonly RoomBlockId[] } = {},
): { shown: RoomBlockId[]; calm: RoomBlockId[] } {
  const shown: RoomBlockId[] = [];
  const calm: RoomBlockId[] = [];
  for (const block of blocks) {
    if (voices[block].kind === 'speaks' || opened.includes(block)) shown.push(block);
    else calm.push(block);
  }
  return { shown, calm };
}
