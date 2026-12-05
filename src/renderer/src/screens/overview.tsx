import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/api';
import { longDate, timeAgo } from '@shared/format/dates';
import { buildOverview } from '@shared/rules/overview';
import type { Overview } from '@shared/rules/overview';
import { attentionLine, attentionTone } from '@/components/attention';
import { Board, RefreshCards } from '@/components/board';
import { QuickCapture } from '@/components/capture';
import { NowCard } from '@/components/now';
import { OpenPendingList } from '@/components/pending';
import { Button, EmptyNote, Panel, ScreenHeader, ToneIcon } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * Hoje: a única tela do dia a dia. No alto, a tarefa atual e onde anotar um
 * pedido; logo abaixo, o que precisa da pessoa e as pendências; embaixo, o
 * quadro inteiro, dos pedidos soltos até o que está pronto para produção.
 */

/** Quantas linhas o "Precisa de você" mostra antes de oferecer ver o resto: poucas, para as primeiras contarem. */
const ATTENTION_AT_A_GLANCE = 3;

function SectionHeader({ id, title, count }: { id: string; title: string; count?: number }): ReactNode {
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-1">
      <h2 id={id} className="font-heading text-base font-semibold">
        {title}
      </h2>
      {count === undefined ? null : <span className="inline-grid h-5 min-w-5 place-items-center rounded-md bg-muted px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>}
    </header>
  );
}

function Attention({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const [showAll, setShowAll] = useState(false);
  const lines = overview.attention.flatMap((item) => {
    const line = attentionLine(item, snapshot, now);
    return line ? [{ ...line, tone: attentionTone(item) }] : [];
  });
  const shown = showAll ? lines : lines.slice(0, ATTENTION_AT_A_GLANCE);
  const hidden = lines.length - shown.length;

  return (
    <Panel aria-labelledby="attention-title">
      <SectionHeader id="attention-title" title={t.overview.attention.title} count={lines.length} />
      {lines.length === 0 ? (
        <EmptyNote>{t.overview.attention.empty}</EmptyNote>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {shown.map((line) => (
              <li key={`${line.title}-${line.reason}`}>
                <a href={hrefFor(line.to)} className="flex items-center gap-3 px-5 py-3 hover:bg-muted">
                  <ToneIcon tone={line.tone} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{line.title}</span>
                    <span className="text-sm text-muted-foreground">{line.reason}</span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
          {lines.length > ATTENTION_AT_A_GLANCE ? (
            <p className="border-t border-border px-3 py-2">
              <Button variant="ghost" size="sm" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? t.overview.attention.less : t.overview.attention.more(hidden)}
              </Button>
            </p>
          ) : (
            <div className="pb-2" />
          )}
        </>
      )}
    </Panel>
  );
}

function Pending({ overview, systemId }: { overview: Overview; systemId: string | null }): ReactNode {
  return (
    <Panel aria-labelledby="pending-title">
      <SectionHeader id="pending-title" title={t.pending.title} count={overview.pending.length} />
      <OpenPendingList systemId={systemId} />
    </Panel>
  );
}

export function OverviewScreen(): ReactNode {
  const { snapshot, features, now, systemId } = useApp();
  const overview = useMemo(() => buildOverview(snapshot, now, systemId), [snapshot, now, systemId]);
  const readAt = snapshot.connections.find((connection) => connection.id === 'azure')?.cardsReadAt;

  return (
    <>
      <ScreenHeader
        title={t.overview.title}
        intro={
          <>
            {longDate(now)}
            {/* Quando os cards foram lidos do Azure pela última vez, onde há cards. */}
            {features.cards && readAt ? <span className="block text-caption">{t.cards.checked(timeAgo(readAt, now))}</span> : null}
          </>
        }
        actions={features.cards ? <RefreshCards /> : undefined}
      />
      <NowCard />
      <QuickCapture />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Attention overview={overview} snapshot={snapshot} now={now} />
        <Pending overview={overview} systemId={systemId} />
      </div>
      <Board />
    </>
  );
}
