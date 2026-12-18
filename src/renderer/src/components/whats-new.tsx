import { ArrowLeft, ArrowRight, MapPin, Sparkles, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { hashFor, placeOf } from '@shared/contracts/routes';
import type { PlaceId, Route } from '@shared/contracts/routes';
import { isScreenAvailable } from '@shared/domain/connections/features';
import type { Features } from '@shared/domain/connections/features';
import { catchUp, compareVersions, groupNews, newsWalk } from '@shared/domain/help/whats-new';
import { isScreenHidden } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { RELEASE_NOTES } from '@shared/presentation/textos-whats-new';
import type { NewsItem } from '@shared/presentation/textos-whats-new';
import { Button, Modal, closeDialogThen } from '@/components/kit';
import { tabLabel } from '@/components/shell';
import { useApp } from '@/lib/app';
import { openChat } from '@/lib/chat';
import { useHiddenFunctions } from '@/lib/functions';
import { navigate } from '@/lib/router';
import { endNewsWalk, markNewsSeen, startNewsWalk, unseen, useNewsWalk } from '@/lib/whats-new';
import type { NewsWalkPlace } from '@/lib/whats-new';
import { t } from '@/textos';

/**
 * "Novidades": depois de uma atualização, o que mudou desde a última vez que a
 * pessoa abriu o Maestro, num resumo só (mesmo que tenha pulado versões),
 * separado pelo lugar do app onde cada coisa fica, com um passeio curto pelos
 * lugares novos. Em Ajustes, "Ver as novidades" mostra o histórico versão por
 * versão. Fechar (ou ir ver) conta como visto.
 */

const w = t.whatsNew;

type Group = PlaceId | 'everywhere';
const GROUP_ORDER: readonly Group[] = ['room', 'tasks', 'schedule', 'delivery', 'intelligence', 'settings', 'everywhere'];
/** Quantas notas cada lugar mostra antes de "Mais N aqui". */
const PER_GROUP = 3;

/** O lugar de uma nota, se ele está ligado e disponível agora. */
function routeOf(item: NewsItem, features: Features, hidden: readonly AppFunctionId[]): Route | null {
  const to = item.go?.to;
  if (!to || to === 'glossary' || to === 'chat' || 'modal' in to) return null;
  if (!isScreenAvailable(to.screen, features) || isScreenHidden(to.screen, hidden)) return null;
  return to;
}

export function WhatsNewDialog({ all = false }: { all?: boolean }): ReactNode {
  const { close, open, features } = useApp();
  const hidden = useHiddenFunctions();
  // Decide uma vez, ao abrir: marcar como visto não pode esvaziar a janela aberta.
  const [versions] = useState(() => (all ? [...RELEASE_NOTES].sort((a, b) => compareVersions(b.version, a.version)) : unseen()));
  const summary = catchUp(versions, (item) => item.title);
  const groupOf = (item: NewsItem): Group => {
    const route = routeOf(item, features, hidden);
    return route ? placeOf(route) : 'everywhere';
  };
  const walk: NewsWalkPlace[] = newsWalk(summary.items, (item) => {
    const route = routeOf(item, features, hidden);
    return route ? hashFor(route) : null;
  }).map((stop) => ({ route: routeOf(stop.items[0]!, features, hidden)!, items: stop.items }));

  function done(): void {
    markNewsSeen();
    close();
  }

  function go(item: NewsItem, element: Element | null): void {
    markNewsSeen();
    const to = item.go?.to;
    if (!to) return;
    closeDialogThen(element, () => (to === 'glossary' ? open({ kind: 'glossary' }) : to === 'chat' ? openChat() : 'modal' in to ? open({ kind: to.modal }) : navigate(to)));
  }

  const several = !all && summary.versions.length > 1;

  return (
    <Modal
      title={several ? w.catchUpTitle : w.title}
      onClose={done}
      width="lg"
      footer={
        <>
          {!all && walk.length > 1 ? (
            <Button
              icon={<MapPin aria-hidden className="size-4" />}
              title={w.walkHint(walk.length)}
              onClick={(event) =>
                closeDialogThen(event.currentTarget, () => {
                  markNewsSeen();
                  startNewsWalk(walk);
                })
              }
            >
              {w.walk}
            </Button>
          ) : null}
          <Button variant="primary" onClick={(event) => closeDialogThen(event.currentTarget, markNewsSeen)} data-autofocus>
            {w.ok}
          </Button>
        </>
      }
    >
      {versions.length === 0 ? (
        <p className="text-muted-foreground">{w.none}</p>
      ) : all ? (
        <div className="flex flex-col gap-5">
          {versions.map((version) => (
            <section key={version.version} aria-labelledby={`news-${version.version}`} className="flex flex-col gap-2">
              <h3 id={`news-${version.version}`} className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles aria-hidden className="size-3.5 text-kind-release" />
                {w.version(version.version)}
              </h3>
              <NewsList items={version.items} onGo={go} />
            </section>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-muted-foreground">
            {several ? w.catchUpIntro(summary.items.length, summary.versions.length) : w.singleIntro(summary.versions[0] ?? '')}
            {walk.length > 1 ? ` ${w.walkHint(walk.length)}` : null}
          </p>
          {groupNews(summary.items, groupOf, GROUP_ORDER).map((group) => (
            <PlaceGroup key={group.key} title={w.places[group.key]} items={group.items} onGo={go} />
          ))}
        </div>
      )}
    </Modal>
  );
}

function PlaceGroup({ title, items, onGo }: { title: string; items: NewsItem[]; onGo: (item: NewsItem, element: Element | null) => void }): ReactNode {
  const id = useId();
  const [more, setMore] = useState(false);
  const shown = more ? items : items.slice(0, PER_GROUP);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Sparkles aria-hidden className="size-3.5 text-kind-release" />
        {title}
        <span className="font-normal tabular-nums">· {items.length}</span>
      </h3>
      <NewsList items={shown} onGo={onGo} />
      {items.length > PER_GROUP ? (
        <Button size="sm" variant="ghost" className="self-start" aria-expanded={more} onClick={() => setMore((value) => !value)}>
          {more ? w.lessHere : w.moreHere(items.length - PER_GROUP)}
        </Button>
      ) : null}
    </section>
  );
}

function NewsList({ items, onGo }: { items: readonly NewsItem[]; onGo: (item: NewsItem, element: Element | null) => void }): ReactNode {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
      {items.map((item) => (
        <li key={item.title} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <p className="font-medium">{item.title}</p>
            <p className="text-sm text-muted-foreground">{item.text}</p>
          </div>
          {item.go ? (
            <Button size="sm" variant="ghost" className="-ml-2.5 shrink-0 sm:ml-0" onClick={(event) => onGo(item, event.currentTarget)}>
              {item.go.label}
              <ArrowRight aria-hidden className="size-3.5" />
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * O passeio curto pelos lugares das novidades: um cartão no canto de baixo,
 * que leva a cada lugar e diz o que chegou ali. Sem escurecer a tela.
 */
export function NewsWalk(): ReactNode {
  const places = useNewsWalk();
  return places ? <NewsWalkRun key={places.map((each) => hashFor(each.route)).join()} places={places} /> : null;
}

function NewsWalkRun({ places }: { places: readonly NewsWalkPlace[] }): ReactNode {
  const [index, setIndex] = useState(0);
  const place = places[Math.min(index, places.length - 1)]!;
  const last = index === places.length - 1;
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    navigate(place.route);
    cardRef.current?.focus({ preventScroll: true });
  }, [place]);

  const where = t.nav.place[placeOf(place.route)];
  const tab = tabLabel(place.route);
  const placeName = tab === where ? where : `${where} › ${tab}`;
  return (
    <aside
      ref={cardRef}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-testid="news-walk"
      onKeyDown={(event) => {
        if (event.key === 'Escape') endNewsWalk();
      }}
      className="fixed right-3 bottom-3 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[22rem] max-w-[calc(100vw-1.5rem)] flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-overlay outline-none motion-safe:animate-in motion-safe:fade-in-0"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold tracking-[0.08em] text-kind-release uppercase">{w.walkLabel}</span>
        <span className="flex items-center gap-1">
          <span className="text-xs font-medium text-muted-foreground tabular-nums">{w.walkStep(index + 1, places.length)}</span>
          <Button size="sm" variant="ghost" className="size-7 px-0" aria-label={w.walkLeave} onClick={endNewsWalk}>
            <X aria-hidden className="size-4" />
          </Button>
        </span>
      </div>
      <h2 id={titleId} className="font-heading text-base leading-tight font-semibold" aria-live="polite">
        {placeName}
      </h2>
      <ul className="flex flex-col gap-2 text-sm">
        {place.items.map((item) => (
          <li key={item.title}>
            <p className="font-medium">{item.title}</p>
            <p className="line-clamp-3 text-muted-foreground">{item.text}</p>
          </li>
        ))}
      </ul>
      <div aria-hidden className="flex gap-1">
        {places.map((each, position) => (
          <span key={hashFor(each.route)} className={position <= index ? 'h-1 flex-1 rounded-full bg-kind-release' : 'h-1 flex-1 rounded-full bg-border'} />
        ))}
      </div>
      <div className="flex items-center justify-end gap-2">
        {index > 0 ? (
          <Button size="sm" icon={<ArrowLeft aria-hidden className="size-4" />} onClick={() => setIndex((value) => value - 1)}>
            {w.walkBack}
          </Button>
        ) : null}
        <Button variant="primary" size="sm" onClick={() => (last ? endNewsWalk() : setIndex((value) => value + 1))}>
          {last ? w.walkFinish : w.walkNext}
          {last ? null : <ArrowRight aria-hidden className="size-4" />}
        </Button>
      </div>
    </aside>
  );
}
