import { Sparkles, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { answerOffer, cleanupOffer, idleDays } from '@shared/domain/settings/cleanup';
import { APP_FUNCTIONS, toggleFunction } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import type { RoomBlockId } from '@shared/domain/control/layout';
import { isScreenAvailable } from '@shared/domain/connections/features';
import { toLocalDateString } from '@shared/kernel/time';
import { Button } from '@/components/kit';
import { useApp } from '@/lib/app';
import { useHiddenFunctionsState, useModalShown } from '@/lib/functions';
import { useFunctionUsage } from '@/lib/usage';
import { t } from '@/textos';

/**
 * A limpeza sugerida (0.47.0), no pé da Sala: "Você não usa Custos e Qualidade
 * há 14 dias. Esconder?". Só aparece quando há o que sugerir, no máximo uma vez
 * por semana. Esconder é um clique da pessoa, com Desfazer; nada some sozinho.
 */
export function CleanupSuggestion({ roomBlocks }: { roomBlocks: readonly RoomBlockId[] }): ReactNode {
  const { now, features, notify } = useApp();
  const [usage, changeUsage] = useFunctionUsage();
  const [hidden, changeHidden] = useHiddenFunctionsState();
  const planShown = useModalShown('week-plan');
  const firstDayShown = useModalShown('first-day');
  // Depois de esconder, a linha fica para o Desfazer, com o que havia antes.
  const [done, setDone] = useState<{ names: string; before: readonly AppFunctionId[] } | null>(null);
  const today = toLocalDateString(now);
  const c = t.clareza.cleanup;

  // Só conta o que está à vista agora: uma tela no menu, um modal que abre ou um bloco na Sala.
  const shown = useMemo(
    () =>
      APP_FUNCTIONS.filter((fn) => {
        if (hidden.includes(fn.id)) return false;
        if (fn.id === 'plan') return planShown;
        if (fn.id === 'firstDay') return firstDayShown;
        if (fn.id === 'checkin') return true;
        if (fn.screens.length > 0) return fn.screens.some((screen) => isScreenAvailable(screen, features));
        return fn.blocks.some((block) => roomBlocks.includes(block));
      }).map((fn) => fn.id),
    [hidden, planShown, firstDayShown, features, roomBlocks],
  );
  const offer = useMemo(() => cleanupOffer(usage, shown, today), [usage, shown, today]);

  const nameList = (ids: readonly AppFunctionId[]): string => t.clareza.list(ids.map((id) => t.functions.names[id]));

  if (done) {
    return (
      <section aria-label={c.label} data-cleanup="done" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-border-strong bg-card/40 px-4 py-2.5 text-sm">
        <span className="min-w-0 flex-1">{c.hidden(done.names)}</span>
        <Button
          size="sm"
          variant="ghost"
          icon={<Undo2 aria-hidden className="size-4" />}
          onClick={() => {
            changeHidden(() => done.before);
            setDone(null);
          }}
        >
          {c.undo}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDone(null)}>
          {c.dismiss}
        </Button>
      </section>
    );
  }

  if (offer.length === 0) return null;
  const days = Math.min(...offer.map((id) => idleDays(usage, id, today)));
  const names = nameList(offer);
  return (
    <section aria-label={c.label} data-cleanup="offer" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-border-strong bg-card/40 px-4 py-2.5">
      <Sparkles aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm">{c.offer(names, days)}</span>
        <span className="text-caption text-muted-foreground">{c.hint}</span>
      </span>
      <span className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={() => {
            const before = hidden;
            changeHidden((list) => offer.reduce((acc, id) => toggleFunction(acc, id, false), list));
            changeUsage((current) => answerOffer(current, offer, 'hide', today));
            setDone({ names, before });
          }}
        >
          {c.hide(offer.length)}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            changeUsage((current) => answerOffer(current, offer, 'keep', today));
            notify(c.kept);
          }}
        >
          {c.keep}
        </Button>
      </span>
    </section>
  );
}
