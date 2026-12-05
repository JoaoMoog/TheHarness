import {
  ArrowUpFromLine,
  Layers,
  ClipboardCheck,
  Brain,
  CircleCheck,
  HardDrive,
  LayoutDashboard,
  Menu,
  NotebookPen,
  Plug,
  Search,
  SlidersHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isScreenAvailable } from '@shared/rules/features';
import { buildOverview } from '@shared/rules/overview';
import { matchesShortcut } from '@shared/rules/shortcut';
import { sectionOf, taskRoute } from '@shared/routes';
import type { Route, ScreenId } from '@shared/routes';
import { PickedNotice } from '@/components/picked-notice';
import { WindowControls, hasOwnTitleBar } from '@/components/window-controls';
import { Problems } from '@/components/problems';
import { Button, Select, cx } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp, useMediaQuery, useSystemFilter, useTalk } from '@/lib/app';
import { hrefFor, navigate } from '@/lib/router';
import { t } from '@/textos';
import { FocusNoticeInPage, NowBar } from '@/components/now';

type Section = Exclude<ScreenId, 'task'>;

interface Place {
  section: Section;
  label: string;
  icon: LucideIcon;
}

const WORK: Place[] = [
  { section: 'overview', label: t.nav.overview, icon: LayoutDashboard },
  { section: 'promotions', label: t.nav.promotions, icon: ArrowUpFromLine },
  { section: 'environments', label: t.nav.environments, icon: Layers },
  { section: 'pipelines', label: t.nav.pipelines, icon: Workflow },
  { section: 'agents', label: t.nav.agents, icon: Sparkles },
  { section: 'brain', label: t.nav.brain, icon: Brain },
];

const SETUP: Place[] = [
  { section: 'connections', label: t.nav.connections, icon: Plug },
  { section: 'settings', label: t.nav.settings, icon: SlidersHorizontal },
];

/** O ícone do app: um H cuja barra sobe, com a tarefa em andamento no meio. */
function Brand(): ReactNode {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg aria-hidden viewBox="0 0 64 64" className="size-7">
        <defs>
          <linearGradient id="brand-bg" x1="10" y1="2" x2="54" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#3D8BFD" />
            <stop offset="0.5" stopColor="#195AB4" />
            <stop offset="1" stopColor="#0A2557" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="15" fill="url(#brand-bg)" />
        <rect x="14" y="15" width="7.5" height="34" rx="3.75" fill="#FFFFFF" />
        <rect x="42.5" y="15" width="7.5" height="34" rx="3.75" fill="#FFFFFF" />
        <path d="M17.75 40 L46.25 25" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
        <circle cx="32" cy="32.5" r="5" fill="#FFC857" stroke="#174FA0" strokeWidth="2.5" />
      </svg>
      <span className="font-heading text-[1.1875rem] leading-none font-bold tracking-[-0.02em] text-foreground">{t.appName}</span>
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
          'relative flex h-9 items-center gap-3 rounded-md px-3 text-sm',
          active
            ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground'
            : 'font-medium text-sidebar-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        {active ? <span aria-hidden className="absolute inset-y-2 -left-3 w-[3px] rounded-r-full bg-sidebar-primary" /> : null}
        <Icon aria-hidden className={cx('size-[1.125rem] shrink-0', active ? 'text-sidebar-primary' : 'text-muted-foreground')} />
        <span className="min-w-0 flex-1 truncate">{place.label}</span>
        {badge && badge.count > 0 ? (
          <span className="grid h-5 min-w-5 place-items-center rounded-md bg-sidebar-primary px-1.5 text-xs font-semibold text-sidebar-primary-foreground tabular-nums">
            <span aria-hidden>{badge.count}</span>
            <span className="sr-only">{badge.label}</span>
          </span>
        ) : null}
      </a>
    </li>
  );
}

function Places({ route, onNavigate }: { route: Route; onNavigate?: () => void }): ReactNode {
  const { snapshot, features, now, systemId } = useApp();
  const inSystem = useSystemFilter();
  const current = sectionOf(route);
  const requests = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId)).length;
  // O número em "Hoje": pedidos novos e o que quebrou. O resto espera a pessoa abrir a tela.
  const urgent = useMemo(() => buildOverview(snapshot, now, systemId).attention.filter((item) => item.severity === 'danger').length, [snapshot, now, systemId]);

  const link = (place: Place): ReactNode => (
    <PlaceLink
      key={place.section}
      place={place}
      active={place.section === current}
      onNavigate={onNavigate}
      badge={place.section === 'overview' ? { count: requests + urgent, label: t.nav.homeCount(requests, urgent) } : undefined}
    />
  );

  return (
    <>
      {/* Um lugar que ainda não pode funcionar não aparece no menu. */}
      <ul className="flex flex-col gap-0.5">{WORK.filter((place) => isScreenAvailable(place.section, features)).map(link)}</ul>
      <Separator className="my-3 bg-sidebar-border" />
      <ul className="flex flex-col gap-0.5">{SETUP.map(link)}</ul>
    </>
  );
}

function ConnectionLights(): ReactNode {
  const { snapshot } = useApp();
  // As duas IAs são uma escolha: a que ficou de fora não acende uma luz de "desconectado" ao lado da que trabalha.
  const aiConnected = snapshot.connections.some((connection) => (connection.id === 'copilot' || connection.id === 'bedrock') && connection.status === 'connected');
  const lights = snapshot.connections.filter(
    (connection) =>
      connection.id === 'azure' ||
      connection.id === 'calendar' ||
      ((connection.id === 'copilot' || connection.id === 'bedrock') && !(aiConnected && connection.status !== 'connected' && connection.status !== 'attention')),
  );

  // Sem nada para conectar ainda, linhas de "Ainda não disponível" só iam preocupar; melhor dizer o que é verdade.
  if (lights.every((connection) => connection.status === 'unavailable')) {
    return (
      <a
        href={hrefFor({ screen: 'connections' })}
        className="flex items-center gap-2 rounded-md border border-sidebar-border bg-background px-3 py-2.5 text-caption text-muted-foreground hover:border-border-strong hover:text-foreground"
      >
        <HardDrive aria-hidden className="size-4 shrink-0" />
        <span>{t.local.keptHere}</span>
      </a>
    );
  }

  return (
    <a
      href={hrefFor({ screen: 'connections' })}
      className="flex flex-col gap-1.5 rounded-md border border-sidebar-border bg-background px-3 py-2.5 text-caption text-muted-foreground hover:border-border-strong hover:text-foreground"
    >
      {lights.map((connection) => (
        <span key={connection.id} className="flex items-center gap-2">
          {/* Vermelho só para o que deu errado: uma conexão que nunca foi feita não é um problema. */}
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
    <p className="rounded-md bg-accent px-3 py-2.5 text-caption text-accent-foreground">
      <strong className="font-semibold">{t.common.sampleData}.</strong> {t.common.sampleDataHint}
    </p>
  );
}

function TopBar({ route, isWide }: { route: Route; isWide: boolean }): ReactNode {
  const ownTitleBar = hasOwnTitleBar();
  const { snapshot, systemId, setSystemId, open } = useApp();
  const talk = useTalk();
  const [menuOpen, setMenuOpen] = useState(false);
  /** Definido quando um lugar foi escolhido: a tela nova põe o foco no título dela, e não no botão Menu. */
  const chose = useRef(false);

  const search = (
    <button
      type="button"
      onClick={() => open({ kind: 'search' })}
      aria-label={t.topbar.search}
      aria-keyshortcuts="Control+K"
      className={cx(
        'h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-background text-muted-foreground shadow-xs hover:border-border-strong hover:text-foreground',
        // Uma caixa completa só numa tela bem larga: abaixo disso, o espaço vai para a tarefa atual.
        isWide ? 'inline-flex w-9 justify-center 2xl:w-72 2xl:justify-start 2xl:px-3' : 'grid w-9 place-items-center',
      )}
    >
      <Search aria-hidden className="size-4 shrink-0" />
      {isWide ? (
        <>
          <span className="hidden flex-1 text-left text-sm 2xl:inline">{t.topbar.search}</span>
          <Kbd className="hidden 2xl:inline-flex">Ctrl K</Kbd>
        </>
      ) : null}
    </button>
  );

  const capture = (
    <Button
      variant="primary"
      icon={<NotebookPen aria-hidden className="size-4" />}
      onClick={() => open({ kind: 'capture' })}
      aria-label={t.topbar.capture}
      className={isWide ? undefined : 'w-9 px-0'}
    >
      {isWide ? t.topbar.capture : null}
    </Button>
  );

  // O check-in: aberto aqui, no cartão "Agora", pelo atalho ou pela bandeja; nunca sozinho.
  const talking = (
    <Button
      icon={<ClipboardCheck aria-hidden className="size-4" />}
      onClick={talk}
      aria-label={t.topbar.talk}
      className={isWide ? undefined : 'w-9 px-0'}
    >
      {isWide ? t.topbar.talk : null}
    </Button>
  );

  return (
    <header className={cx('gutter flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card', ownTitleBar && 'window-drag pr-0')}>
      {/* O landmark de navegação fica na página, com o botão Menu, para que um
          leitor de tela possa pular para ele; os lugares em si abrem numa gaveta. */}
      {isWide ? null : (
        <nav aria-label={t.nav.label} className="flex shrink-0 items-center">
          <Sheet
            open={menuOpen}
            onOpenChange={(value) => {
              setMenuOpen(value);
              if (value) chose.current = false;
            }}
          >
            <SheetTrigger asChild>
              <Button icon={<Menu aria-hidden className="size-4" />}>{t.nav.menu}</Button>
            </SheetTrigger>
            <SheetContent
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                if (chose.current) event.preventDefault();
              }}
            >
              <SheetTitle className="sr-only">{t.nav.label}</SheetTitle>
              <div className="flex h-16 shrink-0 items-center border-b border-sidebar-border px-5">
                <Brand />
              </div>
              <nav id="places" aria-label={t.nav.label} className="flex-1 overflow-y-auto px-3 py-2">
                <Places
                  route={route}
                  onNavigate={() => {
                    chose.current = true;
                    setMenuOpen(false);
                  }}
                />
              </nav>
            </SheetContent>
          </Sheet>
        </nav>
      )}

      {/* Sem sistemas cadastrados, não há entre o que escolher. */}
      {snapshot.systems.length === 0 ? null : (
        <>
          <label htmlFor="system-filter" className="sr-only">
            {t.topbar.system}
          </label>
          <Select
            id="system-filter"
            value={systemId ?? ''}
            onChange={(event) => setSystemId(event.target.value || null)}
            wrapperClassName="max-w-[11rem] min-w-0 shrink xl:max-w-[15rem]"
            className="font-medium"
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

      <Tooltip label={t.topbar.search}>{search}</Tooltip>

      {/* Na tela larga, a tarefa atual pode encolher para caber; na estreita, ela não está aqui e os botões mantêm o tamanho. */}
      <div className={cx('ml-auto flex items-center gap-2', isWide && 'min-w-0')}>
        {/* Numa tela estreita não há espaço: a Visão geral diz qual é a tarefa atual. */}
        {isWide ? <NowBar compact={false} /> : null}
        {isWide ? talking : <Tooltip label={t.topbar.talk}>{talking}</Tooltip>}
        {isWide ? capture : <Tooltip label={t.topbar.capture}>{capture}</Tooltip>}
      </div>
      {/* No app de computador, a barra de cima é a da janela: minimizar, maximizar e fechar ficam no canto. */}
      {ownTitleBar ? <WindowControls className="ml-1" /> : null}
    </header>
  );
}

/** O canto da tela: o aviso de uma mensagem que acabou de ser pega, e confirmações curtas embaixo dele. */
function Corner(): ReactNode {
  const { toasts } = useApp();
  return (
    <div className="pointer-events-none fixed right-0 bottom-0 z-50 flex max-w-full flex-col items-end gap-2 p-4 pr-[var(--gutter-end)] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      <PickedNotice />
      <FocusNoticeInPage />
      <div role="status" aria-live="polite" className="flex max-w-[26rem] flex-col gap-2">
        {toasts.map((toast) => (
          <p
            key={toast.id}
            className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-border bg-popover px-4 py-3 text-sm font-medium text-popover-foreground shadow-overlay"
          >
            <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>{toast.text}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }): ReactNode {
  const ownTitleBar = hasOwnTitleBar();
  const { api, open, overlay, snapshot } = useApp();
  const talk = useTalk();
  const isWide = useMediaQuery('(min-width: 64rem)');
  const { captureShortcut, pauseShortcut: talkShortcut } = snapshot.settings;

  // Colar sem nenhum campo com foco quer dizer "anota isto": o texto vai direto
  // para um pedido novo, em qualquer lugar do app em que a pessoa esteja.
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

  // "Anotar pedido" chamado de fora da janela (o atalho que vale no sistema todo, a bandeja):
  // abre e avisa quando fecha de novo, para o app poder voltar para onde estava.
  // A Conversa, chamada do mesmo jeito, abre na própria tela, e o app continua aberto.
  const summoned = useRef(false);
  useEffect(
    () =>
      window.desktop?.onCommand((command) => {
        if (typeof command === 'object' && command.kind === 'open-task') {
          // "Abrir tarefa" no aviso do canto.
          const task = api.getSnapshot().tasks.find((candidate) => candidate.id === command.taskId);
          if (task) navigate(taskRoute(task));
          return;
        }
        if (typeof command === 'object' && command.kind === 'open-releases') {
          // O aviso de uma Subida agendada: a tela de Subidas.
          navigate({ screen: 'promotions' });
          return;
        }
        if (command === 'talk') {
          talk();
          return;
        }
        if (command !== 'capture') return;
        summoned.current = true;
        open({ kind: 'capture' });
      }),
    [api, open, talk],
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
        // Dentro do app os atalhos já funcionam; com o app instalado, funcionam de qualquer janela.
        event.preventDefault();
        open({ kind: 'capture' });
      } else if (matchesShortcut(event, talkShortcut)) {
        event.preventDefault();
        talk();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, talk, captureShortcut, talkShortcut]);

  return (
    <div className={cx('grid h-full', isWide && 'grid-cols-[16rem_minmax(0,1fr)]')}>
      {isWide ? (
        <aside className="flex min-h-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
          <div className={cx('flex h-16 shrink-0 items-center border-b border-sidebar-border px-6', ownTitleBar && 'window-drag')}>
            <a href={hrefFor({ screen: 'overview' })} className="inline-flex">
              <Brand />
            </a>
          </div>
          <nav aria-label={t.nav.label} className="flex-1 px-3 py-4">
            <Places route={route} />
          </nav>
          <div className="flex flex-col gap-3 px-3 pb-4">
            <SampleNotice />
            <ConnectionLights />
          </div>
        </aside>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-col">
        <TopBar route={route} isWide={isWide} />
        <main data-screen-scroller className="gutter relative min-h-0 flex-1 overflow-y-auto pt-7 pb-16">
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
