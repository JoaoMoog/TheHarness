import { BellRing, ClipboardCheck } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { dayLogStatus, dayLogWaiting } from '@shared/domain/checkin/day-log';
import { clock } from '@shared/presentation/format/dates';
import { Button, Panel } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';
import { c } from './shared';

/* ------------------------------------------------------------------ check-in */

export function CheckIn(): ReactNode {
  const { api, snapshot } = useApp();
  const conversation = snapshot.conversation;
  const active = conversation && !conversation.endedAt ? conversation : undefined;
  const turn = active?.turns.find((each) => each.id === active.current);
  const last = active?.turns.at(-1);
  const reading = last?.reading === 'waiting' || last?.reading === 'reading';
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const k = c.checkin;
  // O lembrete de registrar o dia já apareceu (ou ficou para mais tarde): o painel oferece registrar agora.
  const dayStatus = dayLogStatus(snapshot, new Date());
  const dayWaiting = dayLogWaiting(snapshot, new Date());

  function answer(value: string): void {
    if (!value.trim()) return;
    void api.answerConversation(value.trim(), 'typed');
    setText('');
  }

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
        {!active ? (
          <>
            {dayWaiting ? (
              <p data-testid="day-log-waiting" aria-live="polite" className="flex items-start gap-2 rounded-md bg-kind-request/10 px-3 py-2.5 text-sm">
                <BellRing aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-request" />
                {dayStatus === 'snoozed' && snapshot.dayLog?.snoozedUntil
                  ? t.dayLog.snoozed(clock(new Date(snapshot.dayLog.snoozedUntil)))
                  : t.dayLog.waiting}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">{conversation?.endedAt ? k.done : dayStatus === 'done' ? t.dayLog.done : k.idle}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {dayWaiting ? (
                <>
                  <Button variant="primary" icon={<BellRing aria-hidden className="size-4" />} onClick={() => void api.startConversation({ day: true })}>
                    {t.dayLog.start}
                  </Button>
                  {dayStatus !== 'snoozed' ? (
                    <Button variant="ghost" onClick={() => void api.snoozeDayLog()}>
                      {t.dayLog.later}
                    </Button>
                  ) : null}
                  <Button variant="ghost" icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={() => void api.startConversation()}>
                    {k.start}
                  </Button>
                </>
              ) : (
                <>
                  <Button icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={() => void api.startConversation()}>
                    {k.start}
                  </Button>
                  <Button variant="ghost" icon={<BellRing aria-hidden className="size-4" />} onClick={() => void api.startConversation({ day: true })}>
                    {t.dayLog.start}
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <p aria-live="polite" className="rounded-md bg-kind-request/10 px-3 py-2.5 text-sm">
              {turn ? turn.question.text : reading ? k.thinking : k.done}
            </p>
            {turn ? (
              <div className="flex flex-wrap gap-2">
                {turn.question.expects === 'yes-no' ? (
                  <>
                    <Button size="sm" onClick={() => answer(k.yes)}>
                      {k.yes}
                    </Button>
                    <Button size="sm" onClick={() => answer(k.no)}>
                      {k.no}
                    </Button>
                  </>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => void api.skipQuestion()}>
                  {k.skip}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void api.endConversation()}>
                  {k.end}
                </Button>
              </div>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                answer(text);
              }}
              className="flex items-center gap-2 rounded-md border border-border bg-background px-3 has-[input:focus-visible]:border-primary"
            >
              <label htmlFor={`${id}-reply`} className="sr-only">
                {k.replyLabel}
              </label>
              <input
                id={`${id}-reply`}
                ref={field}
                value={text}
                disabled={!turn}
                onChange={(event) => setText(event.target.value)}
                placeholder={k.reply}
                className="h-9 min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus-visible:outline-none"
              />
              <Button size="sm" type="submit" disabled={!turn || !text.trim()}>
                {k.send}
              </Button>
            </form>
            <a href={hrefFor({ screen: 'conversation' })} className="self-start text-caption font-medium text-primary hover:underline">
              {k.openFull}
            </a>
          </>
        )}
      </section>
    </Panel>
  );
}
