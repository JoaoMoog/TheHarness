import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { dayMoment } from '@shared/domain/control/moment';
import type { DayMoment } from '@shared/domain/control/moment';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { toLocalDateString } from '@shared/kernel/time';
import { useApp } from '@/lib/app';
import { useRememberedText, writeRemembered } from '@/lib/remembered';

/**
 * O que a Sala lembra enquanto a pessoa usa (0.30.0): o momento do dia que ela
 * está espiando, os blocos guardados que ela abriu e o que deixou para depois
 * no "Agora". O espiar e o abrir valem até fechar o app; o "depois", até o fim
 * do dia.
 */

const CHANGED = 'maestro-sala-dia-mudou';
let preview: { moment: DayMoment; from: DayMoment } | null = null;
let opened: readonly RoomBlockId[] = [];

function emit(): void {
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

export interface MomentState {
  /** O momento de verdade, pelo relógio. */
  real: DayMoment;
  /** O que a Sala mostra: o de verdade, ou o que a pessoa escolheu espiar. */
  shown: DayMoment;
  previewing: boolean;
  /** Espiar outro momento; `null` volta para agora. */
  setPreview: (moment: DayMoment | null) => void;
}

/** O momento do dia da Sala. Espiar outro momento acaba sozinho quando o momento de verdade muda. */
export function useDayMoment(): MomentState {
  const { snapshot, now } = useApp();
  const real = dayMoment(snapshot.settings, now);
  const current = useSyncExternalStore(subscribe, () => preview, () => null);
  const active = current && current.from === real ? current : null;
  const setPreview = useCallback(
    (moment: DayMoment | null) => {
      preview = moment && moment !== real ? { moment, from: real } : null;
      emit();
    },
    [real],
  );
  return { real, shown: active?.moment ?? real, previewing: active !== null, setPreview };
}

/** Os blocos guardados ("Tudo certo", "Para depois") que a pessoa abriu agora. */
export function useOpenedBlocks(): [readonly RoomBlockId[], (block: RoomBlockId | 'all' | 'none', blocks?: readonly RoomBlockId[]) => void] {
  const value = useSyncExternalStore(subscribe, () => opened, () => opened);
  const change = useCallback((block: RoomBlockId | 'all' | 'none', blocks: readonly RoomBlockId[] = []) => {
    if (block === 'none') opened = [];
    else if (block === 'all') opened = [...new Set([...opened, ...blocks])];
    else opened = opened.includes(block) ? opened : [...opened, block];
    emit();
  }, []);
  return [value, change];
}

/** O que a pessoa deixou para depois no "Agora", hoje. Ontem não conta mais. */
export function useSkippedNow(): { skipped: ReadonlySet<string>; skip: (id: string) => void; restore: () => void } {
  const { now } = useApp();
  const key = `sala-agora-depois:${toLocalDateString(now)}`;
  const [raw] = useRememberedText(key, '[]');
  const skipped = useMemo(() => {
    try {
      const list = JSON.parse(raw) as unknown;
      return new Set(Array.isArray(list) ? list.filter((each): each is string => typeof each === 'string') : []);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
  const skip = useCallback(
    (id: string) => {
      writeRemembered(key, JSON.stringify([...new Set([...skipped, id])]));
    },
    [key, skipped],
  );
  const restore = useCallback(() => writeRemembered(key, null), [key]);
  return { skipped, skip, restore };
}
