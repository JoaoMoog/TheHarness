import {
  ArrowUpFromLine,
  Brain,
  HardDrive,
  Inbox,
  LayoutDashboard,
  Menu,
  NotebookPen,
  Plug,
  Search,
  SlidersHorizontal,
  Sparkles,
  SquareKanban,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { isScreenAvailable } from '@shared/rules/features';
import { matchesShortcut } from '@shared/rules/shortcut';
import { sectionOf } from '@shared/routes';
import type { Route, ScreenId } from '@shared/routes';
import { PickButton, PickedNotice } from '@/components/pick';
import { Problems } from '@/components/problems';
import { Button, Select, cx } from '@/components/kit';
import { useApp, useMediaQuery, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

type Section = Exclude<ScreenId, 'task'>;

interface Place {
  section: Section;
  label: string;
  icon: LucideIcon;
}

const WORK: Place[] = [
  { section: 'overview', label: t.nav.overview, icon: LayoutDashboard },
  { section: 'tasks', label: t.nav.tasks, icon: SquareKanban },
  { section: 'inbox', label: t.nav.inbox, icon: Inbox },
  { section: 'promotions', label: t.nav.promotions, icon: ArrowUpFromLine },
  { section: 'pipelines', label: t.nav.pipelines, icon: Workflow },
  { section: 'agents', label: t.nav.agents, icon: Sparkles },
  { section: 'brain', label: t.nav.brain, icon: Brain },
];

const SETUP: Place[] = [
  { section: 'connections', label: t.nav.connections, icon: Plug },
  { section: 'settings', label: t.nav.settings, icon: SlidersHorizontal },
];

/** Three stops on a rising line: a change on its way up. */
function Brand(): ReactNode {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg aria-hidden viewBox="0 0 28 28" className="size-7">
        <rect width="28" height="28" rx="8" fill="var(--primary)" />
        <path d="M7 19.5 L14 14 L21 8.5" stroke="var(--primary-foreground)" strokeWidth="2" strokeLinecap="round" fill="none" />
        <circle cx="7" cy="19.5" r="2.6" fill="var(--primary-foreground)" />
        <circle cx="14" cy="14" r="2.6" fill="var(--primary-foreground)" />
        <circle cx="21" cy="8.5" r="2.6" fill="var(--primary)" stroke="var(--primary-foreground)" strokeWidth="2" />
      </svg>
      <span className="font-heading text-[1.125rem] leading-none font-bold tracking-[-0.01em]">{t.appName}</span>
    </span>
  );
}

function PlaceLink({
  place,
  active,
  badge,
  onNavigate,
}: {
  place: Place;
  active: boolean;
  badge?: { count: number; label: string };
  onNavigate?: () => void;
}): ReactNode {
  const Icon = place.icon;
  return (
    <li>
      <a
        href={hrefFor({ screen: place.section })}
        aria-current={active ? 'page' : undefined}
        onClick={onNavigate}
        className={cx(
          'relative flex h-10 items-center gap-3 rounded-[10px] px-3',
          active ? 'bg-card font-semibold text-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        {active ? <span aria-hidden className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-primary" /> : null}
        <Icon aria-hidden className="size-[1.125rem] shrink-0" />
        <span className="min-w-0 flex-1 truncate">{place.label}</span>
        {badge && badge.count > 0 ? (
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
            <span aria-hidden>{badge.count}</span>
            <span className="sr-only">{badge.label}</span>
          </span>
        ) : null}
      </a>
    </li>
  );
}

function Places({ route, onNavigate }: { route: Route; onNavigate?: () => void }): ReactNode {
  const { snapshot, features } = useApp();
  const inSystem = useSystemFilter();
  const current = sectionOf(route);
  const inboxCount = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId)).length;

  const link = (place: Place): ReactNode => (
    <PlaceLink
      key={place.section}
      place={place}
      active={place.section === current}
      onNavigate={onNavigate}
      badge={place.section === 'inbox' ? { count: inboxCount, label: t.nav.inboxCount(inboxCount) } : undefined}
    />
  );

  return (
    <>
      {/* A place that cannot work yet is not on the menu. */}
      <ul className="flex flex-col gap-0.5">{WORK.filter((place) => isScreenAvailable(place.section, features)).map(link)}</ul>
      <hr className="my-3 border-border" />
      <ul className="flex flex-col gap-0.5">{SETUP.map(link)}</ul>
    </>
  );
}

function ConnectionLights(): ReactNode {
  const { snapshot } = useApp();
  const lights = snapshot.connections.filter((connection) => connection.id === 'azure' || connection.id === 'copilot');

  // With nothing to connect to yet, two "not available" lines would only worry; say what is true instead.
  if (lights.every((connection) => connection.status === 'unavailable')) {
    return (
      <a
        href={hrefFor({ screen: 'connections' })}
        className="flex items-center gap-2 rounded-[10px] px-3 py-2 text-[0.8125rem] text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <HardDrive aria-hidden className="size-4 shrink-0" />
        <span>{t.local.keptHere}</span>
      </a>
    );
  }

  return (
    <a
      href={hrefFor({ screen: 'connections' })}
      className="flex flex-col gap-1.5 rounded-[10px] px-3 py-2 text-[0.8125rem] text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {lights.map((connection) => (
        <span key={connection.id} className="flex items-center gap-2">
          {/* Red only for what went wrong: a connection never made is not a problem. */}
          <span
            aria-hidden
            className={cx(
              'size-2 rounded-full',
              connection.status === 'connected'
                ? 'bg-success'
                : connection.status === 'attention'
                  ? 'bg-destructive'
                  : connection.status === 'connecting'
                    ? 'bg-warning'
                    : 'border border-border-strong',
            )}
          />
          <span className="truncate">
            {t.connections.name[connection.id]}: {t.connections.status[connection.status].toLowerCase()}
          </span>
        </span>
      ))}
    </a>
  );
}

function SampleNotice(): ReactNode {
  const { snapshot } = useApp();
  if (!snapshot.isSampleData) return null;
  return (
    <p className="mx-3 rounded-[10px] border border-dashed border-border-strong px-3 py-2 text-[0.8125rem] text-muted-foreground">
      <strong className="font-semibold text-foreground">{t.common.sampleData}.</strong> {t.common.sampleDataHint}
    </p>
  );
}

function TopBar({ route, isWide }: { route: Route; isWide: boolean }): ReactNode {
  const { snapshot, systemId, setSystemId, open } = useApp();
  const menu = useRef<HTMLDivElement>(null);

  const closeMenu = (): void => {
    const element = menu.current;
    if (element?.matches(':popover-open')) element.hidePopover();
  };

  return (
    <header className="gutter flex h-16 shrink-0 items-center gap-3 border-b border-border">
      {isWide ? null : (
        <nav aria-label={t.nav.label} className="flex items-center gap-3">
          <button
            type="button"
            popovertarget="places"
            aria-controls="places"
            className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border-strong bg-card px-3 font-medium hover:bg-muted"
          >
            <Menu aria-hidden className="size-4" />
            <span>{t.nav.menu}</span>
          </button>
          <div ref={menu} id="places" popover="auto" className="places">
            <Places route={route} onNavigate={closeMenu} />
          </div>
        </nav>
      )}

      {/* With no systems registered there is nothing to choose between. */}
      {snapshot.systems.length === 0 ? null : (
        <>
          <label htmlFor="system-filter" className="sr-only">
            {t.topbar.system}
          </label>
          <Select
            id="system-filter"
            value={systemId ?? ''}
            onChange={(event) => setSystemId(event.target.value || null)}
            className="max-w-[15rem] min-w-0 shrink border-border-strong! font-medium"
          >
            <option value="">{t.topbar.allSystems}</option>
            {snapshot.systems.map((system) => (
              <option key={system.id} value={system.id}>
                {system.name}
              </option>
            ))}
          </Select>
        </>
      )}

      <button
        type="button"
        onClick={() => open({ kind: 'search' })}
        aria-label={t.topbar.search}
        aria-keyshortcuts="Control+K"
        className={cx(
          'h-10 shrink-0 items-center gap-2 rounded-[10px] border border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground',
          isWide ? 'inline-flex w-64 px-3' : 'grid w-10 place-items-center',
        )}
      >
        <Search aria-hidden className="size-4 shrink-0" />
        {isWide ? (
          <>
            <span className="flex-1 text-left">{t.topbar.search}</span>
            <kbd className="rounded-md border border-border px-1.5 font-sans text-xs text-muted-foreground">Ctrl K</kbd>
          </>
        ) : null}
      </button>

      <div className="ml-auto flex items-center gap-2">
        {isWide ? <PickButton /> : null}
        <Button
          variant="primary"
          icon={<NotebookPen aria-hidden className="size-4" />}
          onClick={() => open({ kind: 'capture' })}
          aria-label={t.topbar.capture}
          className={isWide ? undefined : 'w-10 px-0'}
        >
          {isWide ? t.topbar.capture : null}
        </Button>
      </div>
    </header>
  );
}

/** The screen's corner: the notice for a message just picked, and short confirmations below it. */
function Corner(): ReactNode {
  const { toasts } = useApp();
  return (
    <div className="pointer-events-none fixed right-0 bottom-0 z-50 flex max-w-full flex-col items-end gap-2 p-4 pr-[var(--gutter-end)] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      <PickedNotice />
      <div role="status" aria-live="polite" className="flex max-w-[26rem] flex-col gap-2">
        {toasts.map((toast) => (
          <p
            key={toast.id}
            className="pointer-events-auto rounded-xl border border-border bg-foreground px-4 py-3 text-sm font-medium text-background shadow-overlay"
          >
            {toast.text}
          </p>
        ))}
      </div>
    </div>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }): ReactNode {
  const { open, overlay, snapshot } = useApp();
  const isWide = useMediaQuery('(min-width: 64rem)');
  const captureShortcut = snapshot.settings.captureShortcut;

  // Pasting while no field is in focus means "note this down": the text goes
  // straight into a new request, wherever in the app the person is.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      if (overlay) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) return;
      const text = event.clipboardData?.getData('text/plain').trim();
      if (!text) return;
      event.preventDefault();
      open({ kind: 'capture', pasted: text });
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [open, overlay]);

  // "Anotar pedido" asked for from outside the window (the system-wide shortcut, the tray):
  // open it, and say when it is closed again, so the app can go back to where it was.
  const summoned = useRef(false);
  useEffect(
    () =>
      window.desktop?.onCommand((command) => {
        if (command !== 'capture') return;
        summoned.current = true;
        open({ kind: 'capture' });
      }),
    [open],
  );
  useEffect(() => {
    if (overlay !== null || !summoned.current) return;
    summoned.current = false;
    window.desktop?.commandDone('capture');
  }, [overlay]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open({ kind: 'search' });
      } else if (matchesShortcut(event, captureShortcut)) {
        // Inside the app the shortcut already works; installed, it works from any window.
        event.preventDefault();
        open({ kind: 'capture' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, captureShortcut]);

  return (
    <div className={cx('grid h-full', isWide && 'grid-cols-[15.5rem_minmax(0,1fr)]')}>
      {isWide ? (
        <aside className="rail-gutter flex min-h-0 flex-col gap-4 overflow-y-auto border-r border-border py-4">
          <a href={hrefFor({ screen: 'overview' })} className="flex h-8 items-center px-3">
            <Brand />
          </a>
          <nav aria-label={t.nav.label} className="flex-1">
            <Places route={route} />
          </nav>
          <SampleNotice />
          <ConnectionLights />
        </aside>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-col">
        <TopBar route={route} isWide={isWide} />
        <main className="gutter relative min-h-0 flex-1 overflow-y-auto pt-7 pb-16">
          <div className="mx-auto flex max-w-[70rem] flex-col gap-6">
            {isWide ? null : <SampleNotice />}
            <Problems />
            {children}
          </div>
        </main>
      </div>

      <Corner />
    </div>
  );
}
