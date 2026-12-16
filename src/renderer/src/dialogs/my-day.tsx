import { Copy, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { dailyOf, dailyText } from '@shared/domain/checkin/daily';
import { parseLocalDate } from '@shared/kernel/time';
import { dayLabel, shortDate } from '@shared/presentation/format/dates';
import { Button, Field, Modal, TextArea, useDismiss } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/*
 * A daily pronta, que abre pelo Ctrl K ("daily"). O painel Meu dia, as horas no
 * card, a semana em números e a passagem de bastão saíram na 0.86.0.
 */

const m = t.myDay;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Para uma janela que só mostra: "Fechar", não "Cancelar". */
function CloseButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {t.common.close}
    </Button>
  );
}

/* --------------------------------------------------------------- a daily */

/** "Daily pronta": ontem, hoje e travado, num texto que a pessoa ajusta e copia. */
export function DailyDialog(): ReactNode {
  const { snapshot, now, close, notify } = useApp();
  const report = useMemo(() => dailyOf(snapshot, now), [snapshot, now]);
  const built = dailyText(report, now);
  const [text, setText] = useState(built);
  const edited = text !== built;

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    notify(m.daily.copied);
  }

  return (
    <Modal
      title={m.daily.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <CloseButton />
          <Button variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()} data-autofocus>
            {m.daily.copy}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{m.daily.intro}</p>
        <p className="text-caption text-muted-foreground" data-testid="daily-sources">
          {m.daily.sources(report.done.length, report.today.length, report.blocked.length)} · {capital(dayLabel(parseLocalDate(report.yesterday), now))} {shortDate(parseLocalDate(report.yesterday))}
        </p>
        <Field label={m.daily.label} htmlFor="daily-text" hint={edited ? m.daily.edited : undefined}>
          <TextArea id="daily-text" value={text} rows={18} className="text-sm leading-relaxed" onChange={(event) => setText(event.target.value)} />
        </Field>
        {edited ? (
          <Button size="sm" variant="ghost" className="self-start" icon={<RotateCcw aria-hidden className="size-3.5" />} onClick={() => setText(built)}>
            {m.daily.rebuild}
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}

