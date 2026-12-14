import { BellRing, ClipboardCheck, MessageCircle } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { dayLogStatus, dayLogWaiting } from '@shared/domain/checkin/day-log';
import { clock } from '@shared/presentation/format/dates';
import { Button, Panel } from '@/components/kit';
import { useApp, useDayLog, useTalk } from '@/lib/app';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';
import { c } from './shared';

/* ------------------------------------------------------------------ check-in */

/** O bloco do check-in na Sala: puxa a conversa, que acontece na janela do check-in (um chat por cima da Sala). */
export function CheckIn(): ReactNode {
  const { api, snapshot } = useApp();
  const talk = useTalk();
  const dayLog = useDayLog();
  const conversation = snapshot.conversation;
  const active = conversation && !conversation.endedAt ? conversation : undefined;
  const turn = active?.turns.find((each) => each.id === active.current);
  const id = useId();
  const k = c.checkin;
  // O lembrete de registrar o dia já apareceu (ou ficou para mais tarde): o painel oferece registrar agora.
  const dayStatus = dayLogStatus(snapshot, new Date());
  const dayWaiting = dayLogWaiting(snapshot, new Date());

  return (
    <Panel aria-labelledby={id} data-tour="checkin" className="gap-0 py-0">
      <section id="room-checkin" className="flex flex-col gap-3 p-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={id} className="flex items-center gap-2 text-sm font-semibold">
            <ClipboardCheck aria-hidden className="size-4 text-kind-request" />
            {k.title}
          </h2>
          <HelpTip topic="checkin" className="mr-auto -ml-1.5" />
          <span className="text-caption text-muted-foreground">{k.hint}</span>
        </header>
        {active ? (
          <>
            {/* Um check-in em andamento: a pergunta que espera, e o botão que abre a janela onde ele estava. */}
            <p className="rounded-md bg-kind-request/10 px-3 py-2.5 text-sm">{turn ? turn.question.text : k.thinking}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={<MessageCircle aria-hidden className="size-4" />} onClick={talk}>
                {t.conversation.continue}
              </Button>
              <Button variant="ghost" onClick={() => void api.endConversation()}>
                {k.end}
              </Button>
            </div>
          </>
        ) : (
          <>
            {dayWaiting ? (
              <p data-testid="day-log-waiting" aria-live="polite" className="flex items-start gap-2 rounded-md bg-kind-request/10 px-3 py-2.5 text-sm">
                <BellRing aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-request" />
                {dayStatus === 'snoozed' && snapshot.dayLog?.snoozedUntil ? t.dayLog.snoozed(clock(new Date(snapshot.dayLog.snoozedUntil))) : t.dayLog.waiting}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">{conversation?.endedAt ? k.done : dayStatus === 'done' ? t.dayLog.done : k.idle}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {dayWaiting ? (
                <>
                  <Button variant="primary" icon={<BellRing aria-hidden className="size-4" />} onClick={dayLog}>
                    {t.dayLog.start}
                  </Button>
                  {dayStatus !== 'snoozed' ? (
                    <Button variant="ghost" onClick={() => void api.snoozeDayLog()}>
                      {t.dayLog.later}
                    </Button>
                  ) : null}
                  <Button variant="ghost" icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={talk}>
                    {k.start}
                  </Button>
                </>
              ) : (
                <>
                  <Button icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={talk}>
                    {k.start}
                  </Button>
                  <Button variant="ghost" icon={<BellRing aria-hidden className="size-4" />} onClick={dayLog}>
                    {t.dayLog.start}
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </section>
    </Panel>
  );
}
