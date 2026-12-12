import { Check, ChevronRight, ExternalLink, LoaderCircle, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import { actionable, buildNews, newsKey, newsSince, startHere } from '@shared/domain/tasks/news';
import type { NewsItem, NewsKind } from '@shared/domain/tasks/news';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { newsLine } from '@shared/presentation/format/news';
import { Button, Disclosure, Panel, ToneIcon } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { t } from '@/textos';

/**
 * "Novidades", no alto da Sala: o que mudou desde a última vez que a pessoa
 * disse "Visto" e, primeiro, por onde começar. Nada para clicar para a IA
 * trabalhar: com ela ligada, o resumo chega sozinho quando as novidades mudam.
 */

export const NEWS_TONE: Record<NewsKind, Tone> = {
  'build-broke': 'danger',
  'release-failed': 'danger',
  'promotion-failed': 'danger',
  'card-changed': 'warn',
  'fix-failed': 'warn',
  questions: 'warn',
  'review-waiting': 'info',
  'card-arrived': 'info',
  'fix-ready': 'info',
  promoted: 'ok',
  'release-live': 'ok',
};

/** Quantas novidades cabem de uma vez na lista de todas; o resto fica nas páginas seguintes. */
const NEWS_PAGE = 8;

/** Espera as novidades pararem de mudar antes de pedir o resumo à IA. */
const SETTLE_MS = 1500;

type Link = { href: string; external: boolean };

export function linkOf(item: NewsItem, snapshot: Snapshot): Link {
  const inApp = (route: Route): Link => ({ href: hrefFor(route), external: false });
  if (item.kind === 'review-waiting') {
    const request = snapshot.reviewRequests?.find((candidate) => candidate.id === item.requestId);
    return request ? { href: request.url, external: true } : inApp({ screen: 'control' });
  }
  if (item.kind === 'release-live' || item.kind === 'release-failed') return inApp({ screen: 'promotions' });
  const task = 'taskId' in item && item.taskId ? snapshot.tasks.find((candidate) => candidate.id === item.taskId) : undefined;
  if (task) return inApp(taskRoute(task));
  if (item.kind === 'build-broke') {
    const run = snapshot.runs.find((candidate) => candidate.id === item.runId);
    return inApp(run ? { screen: 'pipelines', pipelineId: run.pipelineId } : { screen: 'pipelines' });
  }
  return inApp({ screen: 'control' });
}

function NewsRow({ item, step, number, showTime }: { item: NewsItem; step?: string; number?: number; showTime?: boolean }): ReactNode {
  const { snapshot, now } = useApp();
  const line = newsLine(item, snapshot);
  if (!line) return null;
  const link = linkOf(item, snapshot);
  return (
    <a
      href={link.href}
      {...(link.external ? { target: '_blank', rel: 'noreferrer' } : {})}
      className="flex items-start gap-3 px-4 py-2 hover:bg-muted"
    >
      {number === undefined ? (
        <ToneIcon tone={NEWS_TONE[item.kind]} className="mt-0.5 size-4 shrink-0" />
      ) : (
        <span aria-hidden className="mt-0.5 inline-grid size-5 shrink-0 place-items-center rounded-full border border-border text-caption font-medium tabular-nums">
          {number}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{line.title}</span>
        <span className="text-sm text-muted-foreground">
          {step ?? line.reason}
          {showTime ? <span className="text-caption"> · {timeAgo(item.at, now)}</span> : null}
        </span>
      </span>
      {link.external ? (
        <ExternalLink aria-hidden className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
    </a>
  );
}

export function News(): ReactNode {
  const { api, snapshot, features, now, systemId } = useApp();
  const since = newsSince(snapshot.briefing, now);
  const items = useMemo(() => buildNews(snapshot, since, systemId), [snapshot, since.getTime(), systemId]);
  const key = `${systemId ?? '*'}:${newsKey(items)}`;
  const n = t.news;
  const [page, setPage] = useState(0);

  // As novidades mudaram (ou a tela abriu): a IA resume sozinha, quando está ligada.
  const anyChange = snapshot.tasks.some((task) => task.cardChange && !task.cardChange.ai);
  useEffect(() => {
    if (!features.ai || (items.length === 0 && !anyChange)) return;
    const timer = setTimeout(() => void api.refreshNews(systemId), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [api, features.ai, key, anyChange]);

  const ai = snapshot.briefing?.ai?.key === key ? snapshot.briefing.ai : undefined;
  const byId = new Map(items.map((item) => [item.id, item]));
  // Por onde começar: a ordem da IA, quando ela já leu estas novidades; senão, a do app.
  const steps: Array<{ item: NewsItem; text?: string }> =
    ai?.status === 'done' && ai.steps && ai.steps.length > 0
      ? ai.steps.flatMap((step) => {
          const item = byId.get(step.id);
          return item ? [{ item, text: step.text }] : [];
        })
      : startHere(items).map((item) => ({ item }));
  const shown = pageOf(items, page, NEWS_PAGE);
  const sinceText = n.since(dayAndTime(since.toISOString(), now).toLowerCase());

  if (items.length === 0) {
    return (
      <section aria-label={n.title} data-tour="news" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-4 py-2.5 text-sm">
        <Sparkles aria-hidden className="size-4 text-muted-foreground" />
        <span className="flex items-center gap-1">
          <span className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{n.title}</span>
          <HelpTip topic="news" />
        </span>
        <span className="text-muted-foreground">{n.empty}</span>
      </section>
    );
  }

  return (
    <Panel aria-labelledby="news-title" data-tour="news" className="gap-0 py-0">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 pt-3 pb-2">
        <span className="flex items-center gap-1">
          <h2 id="news-title" className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {n.title}
          </h2>
          <HelpTip topic="news" />
        </span>
        <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground tabular-nums">{items.length}</span>
        <span className="text-caption text-muted-foreground">{sinceText}</span>
        <Button size="sm" variant="ghost" className="ml-auto" icon={<Check aria-hidden className="size-4" />} aria-label={n.seenNamed} onClick={() => void api.seenNews()}>
          {n.seen}
        </Button>
      </header>

      <div aria-live="polite" className="px-4 pb-1">
        {ai?.status === 'running' ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            {n.reading}
          </p>
        ) : ai?.status === 'done' && ai.headline ? (
          <div className="flex items-start gap-2.5 rounded-md bg-muted/60 px-3.5 py-2.5">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <p className="flex flex-col gap-0.5">
              <span>{ai.headline}</span>
              {ai.model ? <span className="text-caption text-muted-foreground">{n.byAi(ai.model)}</span> : null}
            </p>
          </div>
        ) : ai?.status === 'failed' && ai.problem ? (
          <p className="text-sm text-muted-foreground">{ai.problem}</p>
        ) : null}
      </div>

      {steps.length > 0 ? (
        <>
          <h3 className="px-4 pt-2 pb-1 text-caption font-medium tracking-wide text-muted-foreground uppercase">{n.startHere}</h3>
          <ol>
            {steps.map(({ item, text }, index) => (
              <li key={item.id}>
                <NewsRow item={item} number={index + 1} {...(text ? { step: text } : {})} />
              </li>
            ))}
          </ol>
        </>
      ) : null}

      {/* O resto: o que é só para saber, e o que já está no "Comece por" de novo, com a hora. */}
      {items.length > steps.length || !items.some(actionable) ? (
        <div className="border-t border-border px-4 py-2.5">
          <Disclosure summary={n.all(items.length)}>
            <ul className="-mx-4 divide-y divide-border">
              {shown.items.map((item) => (
                <li key={item.id}>
                  <NewsRow item={item} showTime />
                </li>
              ))}
            </ul>
            <Pager label={n.title} page={shown} onPage={setPage} className="pt-1" />
          </Disclosure>
        </div>
      ) : (
        <div className="pb-2" />
      )}
    </Panel>
  );
}
