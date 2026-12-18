import { FestiveGarland, FestiveHat } from '@/components/festive';
import {
  ArrowUpFromLine,
  PanelLeftClose,
  PanelLeftOpen,
  CircleCheck,
  CircleHelp,
  BookOpen,
  Footprints,
  Route as RouteIcon,
  HardDrive,
  Menu,
  MessageCircle,
  Moon,
  NotebookPen,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  CalendarClock,
  Gauge,
  ListTodo,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isScreenAvailable } from '@shared/domain/connections/features';
import { connectionsAsShown } from '@shared/domain/connections/microsoft365';
import { isScreenHidden } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { useHiddenFunctions } from '@/lib/functions';
import { matchesShortcut } from '@shared/kernel/shortcut';
import { magnifierKeys } from '@shared/domain/settings/outside';
import { followedMagnifier } from '@/components/magnifier';
import { PLACES, isSameTab, placeOf, taskRoute } from '@shared/contracts/routes';
import type { PlaceId, Route } from '@shared/contracts/routes';
import type { Features } from '@shared/domain/connections/features';
import { PickedNotice } from '@/components/picked-notice';
import { WindowControls, hasOwnTitleBar } from '@/components/window-controls';
import { Problems } from '@/components/problems';
import { Button, Select, cx } from '@/components/kit';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Tooltip } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useApp, useMediaQuery, useSystemFilter } from '@/lib/app';
import { isDark, useThemeChoice } from '@/lib/theme';
import { hrefFor, navigate } from '@/lib/router';
import { replayTour } from '@/lib/tour';
import { markScreenUsed } from '@/lib/usage';
import { ChatDock } from '@/components/chat/chat-panel';
import { AskAboutMenu } from '@/components/chat/ask-about';
import { openChat, toggleChat, useChat } from '@/lib/chat';
import { startFirstDayChat } from '@/components/chat/first-day-chat';
import { t } from '@/textos';
import { FocusNoticeInPage, NowBar } from '@/components/now';
import { AlertsButton } from '@/components/alerts';
import { useNeedsMe } from '@/components/needs-me';
import { UpdateReadyButton } from '@/components/app-update';
import { FocusModeBadge } from '@/components/focus-mode';
import { MyBoardsButton } from '@/components/my-boards';
import { useRememberedFlag } from '@/lib/remembered';
import { requestCardText } from '@shared/domain/tasks/card-required';

interface PlaceEntry {
  id: PlaceId;
  label: string;
  icon: LucideIcon;
}

const PLACE_ICONS: Record<PlaceId, LucideIcon> = {
  room: Gauge,
  tasks: ListTodo,
  schedule: CalendarClock,
  delivery: ArrowUpFromLine,
  intelligence: Sparkles,
  settings: SlidersHorizontal,
};

/** Os lugares de trabalho à esquerda; os Ajustes (com as Conexões dentro) separados, à direita ou embaixo. */
const WORK: PlaceId[] = ['room', 'tasks', 'schedule', 'delivery', 'intelligence'];
const SETUP: PlaceId[] = ['settings'];

const entry = (id: PlaceId): PlaceEntry => ({ id, label: t.nav.place[id], icon: PLACE_ICONS[id] });

/**
 * As abas de um lugar que podem funcionar agora: uma tela que precisa de conexão some até a conexão
 * existir, e uma tela que a pessoa escondeu em Ajustes › Funções some do menu.
 */
export function availableTabs(id: PlaceId, features: Features, hidden: readonly AppFunctionId[] = []): Route[] {
  const place = PLACES.find((each) => each.id === id);
  return place ? place.tabs.filter((tab) => isScreenAvailable(tab.screen, features) && !isScreenHidden(tab.screen, hidden)) : [];
}

/** O nome de uma aba dentro do lugar dela. */
export function tabLabel(tab: Route): string {
  if (tab.screen === 'settings') return tab.part === 'advanced' ? t.nav.advanced : tab.part === 'functions' ? t.nav.functions : t.nav.general;
  if (tab.screen === 'task') return t.nav.control;
  return t.nav[tab.screen];
}

/**
 * As abas de dentro de um lugar (Entregas: Subidas, Ambientes, Pipelines). Na
 * tela larga elas ficam na mesma faixa dos lugares, depois de um traço (como o
 * Vercel e o Linear: uma linha só de navegação antes do conteúdo); na estreita,
 * em cima da tela. Um lugar com uma tela só não tem abas.
 */
export function PlaceTabs({ route, inStrip = false }: { route: Route; inStrip?: boolean }): ReactNode {
  const { features } = useApp();
  const hidden = useHiddenFunctions();
  const id = placeOf(route);
  const tabs = availableTabs(id, features, hidden);
  if (tabs.length < 2 || route.screen === 'task') return null;
  return (
    <nav aria-label={t.nav.inside(t.nav.place[id])} className={inStrip ? 'flex min-w-0 items-center' : '-mt-2 border-b border-border'}>
      <ul className={cx('flex items-center gap-0.5', !inStrip && 'flex-wrap gap-1')}>
        {tabs.map((tab) => {
          const active = isSameTab(tab, route);
          return (
            <li key={hrefFor(tab)}>
              <a
                href={hrefFor(tab)}
                data-guide-tab={tab.screen === 'settings' && tab.part ? `settings:${tab.part}` : tab.screen}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'relative flex items-center rounded-md text-sm whitespace-nowrap',
                  inStrip ? 'h-10 px-2.5' : 'h-9 px-3',
                  active ? 'font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {active ? <span aria-hidden className={cx('absolute inset-x-2 h-0.5 rounded-full bg-foreground', inStrip ? '-bottom-0.5' : '-bottom-px')} /> : null}
                {tabLabel(tab)}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** O ícone do app: um M de Maestro com a batuta e o gesto que os agentes seguem; no meio, a tarefa em andamento. */
function Brand(): ReactNode {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative inline-flex">
      <FestiveHat />
      <svg aria-hidden viewBox="0 0 64 64" className="size-6">
        {/* Preto nos dois temas, como o ícone do app; a borda clara fina o separa do fundo escuro. */}
        <rect width="64" height="64" rx="15" fill="#111113" />
        <rect x="1.25" y="1.25" width="61.5" height="61.5" rx="13.75" fill="none" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="2.5" />
        <path d="M10 22 Q 32 6 54 16" fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="0.1 5.5" />
        <path d="M14 50 V26 L31 42 L48 26 V50" fill="none" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M42 18 L55 10" stroke="#FFC857" strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="31" cy="42" r="4.4" fill="#FFC857" stroke="#111113" strokeWidth="2.2" />
      </svg>
      </span>
      <span className="font-heading text-base leading-none font-semibold tracking-[-0.02em] text-foreground">{t.appName}</span>
    </span>
  );
}

function PlaceLink({
  place,
  href,
  active,
  badge,
  onNavigate,
}: {
  place: PlaceEntry;
  href: string;
  active: boolean;
  badge?: { count: number; label: string };
  onNavigate?: () => void;
}): ReactNode {
  const Icon = place.icon;
  return (
    <li>
      <a
        href={href}
        data-guide-place={place.id}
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
  const { snapshot, features } = useApp();
  const hidden = useHiddenFunctions();
  const inSystem = useSystemFilter();
  const current = placeOf(route);
  const requests = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId)).length;
  // O número na Sala é o mesmo do sino e do "Agora" (0.60.0): tudo o que espera você. Os pedidos novos ficam no texto lido.
  const waiting = useNeedsMe().length;

  const link = (id: PlaceId): ReactNode => {
    const [first] = availableTabs(id, features, hidden);
    // Um lugar que ainda não pode funcionar não aparece no menu.
    if (!first) return null;
    return (
      <PlaceLink
        key={id}
        place={entry(id)}
        href={hrefFor(first)}
        active={id === current}
        onNavigate={onNavigate}
        badge={id === 'room' ? { count: waiting, label: t.nav.homeCount(waiting, requests) } : undefined}
      />
    );
  };

  return (
    <>
      <ul className="flex flex-col gap-0.5">{WORK.map(link)}</ul>
      <Separator className="my-3 bg-sidebar-border" />
      <ul className="flex flex-col gap-0.5">{SETUP.map(link)}</ul>
    </>
  );
}

/**
 * O menu lateral da tela larga (proposta 0.45): os lugares em coluna, com as partes do lugar
 * aberto logo embaixo dele (como Linear, Vercel e o próprio Azure DevOps), os Ajustes no pé
 * e as conexões por último. Recolhe para só os ícones; o app lembra.
 */
function SideNav({ route }: { route: Route }): ReactNode {
  const { snapshot, features, systemId, setSystemId } = useApp();
  const hidden = useHiddenFunctions();
  const inSystem = useSystemFilter();
  const [narrow, setNarrow] = useRememberedFlag('menu-recolhido');
  const current = placeOf(route);
  const requests = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId)).length;
  // O mesmo número do sino e do "Agora" (0.60.0).
  const waiting = useNeedsMe().length;

  const place = (id: PlaceId): ReactNode => {
    const tabs = availableTabs(id, features, hidden);
    const [first] = tabs;
    if (!first) return null;
    const p = entry(id);
    const Icon = p.icon;
    const active = id === current;
    const count = id === 'room' ? waiting : 0;
    const showParts = !narrow && active && tabs.length > 1;
    const link = (
      <a
        href={hrefFor(first)}
        data-guide-place={id}
        aria-current={active ? 'page' : undefined}
        aria-label={narrow ? p.label : undefined}
        className={cx(
          'relative flex h-9 items-center gap-3 rounded-md text-sm',
          narrow ? 'w-9 justify-center' : 'px-2.5',
          active ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground' : 'font-medium text-sidebar-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        <Icon aria-hidden className={cx('size-[1.125rem] shrink-0', active ? 'text-sidebar-primary' : 'text-muted-foreground')} />
        {narrow ? null : <span className="min-w-0 flex-1 truncate">{p.label}</span>}
        {/* Na própria Sala o número já está no sino: o menu não repete (só o leitor de tela ouve). */}
        {count > 0 && active ? <span className="sr-only">{t.nav.homeCount(waiting, requests)}</span> : null}
        {count > 0 && !active ? (
          <span
            className={cx(
              'grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-xs font-medium text-background tabular-nums',
              narrow && 'absolute -top-1 -right-1 h-4 min-w-4 px-1 text-[0.625rem]',
            )}
          >
            <span aria-hidden>{count}</span>
            <span className="sr-only">{t.nav.homeCount(waiting, requests)}</span>
          </span>
        ) : null}
      </a>
    );
    return (
      <li key={id}>
        {narrow ? <Tooltip label={p.label}>{link}</Tooltip> : link}
        {showParts ? (
          <nav aria-label={t.nav.inside(p.label)}>
            <ul className="mt-0.5 mb-1 ml-[1.15rem] flex flex-col gap-0.5 border-l border-sidebar-border pl-2.5">
              {tabs.map((tab) => {
                const on = isSameTab(tab, route);
                return (
                  <li key={hrefFor(tab)}>
                    <a
                      href={hrefFor(tab)}
                      data-guide-tab={tab.screen === 'settings' && tab.part ? `settings:${tab.part}` : tab.screen}
                      aria-current={on ? 'page' : undefined}
                      className={cx('flex h-8 items-center rounded-md px-2.5 text-sm', on ? 'bg-sidebar-accent/70 font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
                    >
                      {tabLabel(tab)}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
      </li>
    );
  };

  return (
    <aside className={cx('flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-150', narrow ? 'w-[3.75rem]' : 'w-60')}>
      <div className={cx('flex h-14 shrink-0 items-center', narrow ? 'justify-center' : 'gap-2 pr-2 pl-4')}>
        <a href={hrefFor({ screen: 'control' })} className={cx('inline-flex min-w-0', !narrow && 'flex-1')} aria-label={t.appName}>
          {narrow ? <BrandMark /> : <Brand />}
        </a>
      </div>
      {!narrow && snapshot.systems.length > 0 ? (
        <div className="px-3 pb-2">
          <label htmlFor="system-filter" className="sr-only">
            {t.topbar.system}
          </label>
          <Select id="system-filter" value={systemId ?? ''} onChange={(event) => setSystemId(event.target.value || null)} wrapperClassName="w-full" className="font-medium">
            <option value="">{t.topbar.allSystems}</option>
            {snapshot.systems.map((system) => (
              <option key={system.id} value={system.id}>
                {system.name}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
      <nav aria-label={t.nav.label} data-tour="places" className={cx('flex min-h-0 flex-1 flex-col overflow-y-auto py-2', narrow ? 'items-center px-0' : 'px-3')}>
        <ul className="flex flex-col gap-0.5">{WORK.map(place)}</ul>
        <span className="flex-1" />
        <ul className="flex flex-col gap-0.5">{SETUP.map(place)}</ul>
      </nav>
      <div className={cx('flex shrink-0 flex-col gap-2 border-t border-sidebar-border py-3', narrow ? 'items-center' : 'px-3')}>
        {narrow ? <ConnectionDots /> : <ConnectionLights />}
        <Tooltip label={narrow ? 'Abrir o menu' : 'Recolher o menu'}>
          <button
            type="button"
            aria-label={narrow ? 'Abrir o menu' : 'Recolher o menu'}
            aria-expanded={!narrow}
            onClick={() => setNarrow(!narrow)}
            className={cx('flex h-8 cursor-pointer items-center gap-2 rounded-md text-caption text-muted-foreground hover:bg-muted hover:text-foreground', narrow ? 'w-9 justify-center' : 'px-2.5')}
          >
            {narrow ? <PanelLeftOpen aria-hidden className="size-4" /> : <PanelLeftClose aria-hidden className="size-4" />}
            {narrow ? null : <span>Recolher</span>}
          </button>
        </Tooltip>
      </div>
    </aside>
  );
}

/** Só o ícone do app, para o menu recolhido. */
function BrandMark(): ReactNode {
  return (
    <span className="relative inline-flex">
    <FestiveHat />
    <svg aria-hidden viewBox="0 0 64 64" className="size-7">
      <rect width="64" height="64" rx="15" fill="#111113" />
      <rect x="1.25" y="1.25" width="61.5" height="61.5" rx="13.75" fill="none" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="2.5" />
      <path d="M14 50 V26 L31 42 L48 26 V50" fill="none" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M42 18 L55 10" stroke="#FFC857" strokeWidth="3.6" strokeLinecap="round" />
      <circle cx="31" cy="42" r="4.4" fill="#FFC857" stroke="#111113" strokeWidth="2.2" />
    </svg>
    </span>
  );
}

/** As conexões como pontos, ao lado das abas: verde ligada, vermelho com problema. O nome fica na dica e no leitor de tela. */
function ConnectionDots(): ReactNode {
  const { snapshot } = useApp();
  const aiConnected = snapshot.connections.some((connection) => (connection.id === 'copilot' || connection.id === 'bedrock') && connection.status === 'connected');
  // O calendário e o Teams são uma luz só: o Microsoft 365.
  const lights = connectionsAsShown(snapshot.connections).filter(
    (connection) =>
      connection.status !== 'unavailable' &&
      (connection.id === 'azure' ||
        connection.id === 'calendar' ||
        ((connection.id === 'copilot' || connection.id === 'bedrock') && !(aiConnected && connection.status !== 'connected' && connection.status !== 'attention'))),
  );
  if (lights.length === 0) {
    // Sem nada para conectar ainda, pontos apagados só iam preocupar; melhor dizer o que é verdade.
    return (
      <a href={hrefFor({ screen: 'connections' })} data-tour="connections" className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2.5 text-caption whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground">
        <HardDrive aria-hidden className="size-4 shrink-0" />
        <span>{t.local.keptHere}</span>
      </a>
    );
  }
  const problems = lights.filter((connection) => connection.status === 'attention').length;
  const summary = t.topbar.lights(problems, lights.some((connection) => connection.status === 'connecting'));
  const label = `${summary}: ${lights.map((connection) => `${t.connections.name[connection.id]}: ${t.connections.status[connection.status].toLowerCase()}`).join(' · ')}`;
  return (
    <Tooltip label={label}>
      <a
        href={hrefFor({ screen: 'connections' })}
        aria-label={label}
        data-tour="connections"
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 hover:border-border-strong"
      >
        {lights.map((connection) => (
          <span
            key={connection.id}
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
        ))}
        {/* Só quando algo pede atenção a frase aparece; tudo certo, as luzes bastam e a barra fica calma. */}
        {problems > 0 ? <span className="ml-0.5 text-caption font-medium whitespace-nowrap text-destructive">{summary}</span> : <span className="sr-only">{summary}</span>}
      </a>
    </Tooltip>
  );
}

function ConnectionLights(): ReactNode {
  const { snapshot } = useApp();
  // As duas IAs são uma escolha: a que ficou de fora não acende uma luz de "desconectado" ao lado da que trabalha.
  const aiConnected = snapshot.connections.some((connection) => (connection.id === 'copilot' || connection.id === 'bedrock') && connection.status === 'connected');
  // O calendário e o Teams são uma luz só: o Microsoft 365.
  const lights = connectionsAsShown(snapshot.connections).filter(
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
        data-tour="connections"
        className="flex items-start gap-2 rounded-md border border-sidebar-border bg-background px-3 py-2.5 text-caption text-muted-foreground hover:border-border-strong hover:text-foreground"
      >
        <HardDrive aria-hidden className="size-4 shrink-0" />
        <span>{t.local.keptHere}</span>
      </a>
    );
  }

  return (
    <a
      href={hrefFor({ screen: 'connections' })}
      data-tour="connections"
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

/**
 * Claro ou escuro, num clique, do cabeçalho. "Do computador" continua em
 * Ajustes; daqui a escolha passa a ser a da pessoa.
 */
function ThemeToggle(): ReactNode {
  const [choice, choose] = useThemeChoice();
  // Seguindo o computador, o botão acompanha quando o Windows troca de tema: a mudança redesenha o botão.
  useMediaQuery('(prefers-color-scheme: dark)');
  const dark = isDark(choice);
  const label = dark ? t.topbar.toLight : t.topbar.toDark;
  return (
    <Tooltip label={label}>
      <Button
        aria-label={label}
        icon={dark ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
        onClick={() => choose(dark ? 'light' : 'dark')}
        className="w-9 px-0"
      />
    </Tooltip>
  );
}

/**
 * O "?" do alto: a ajuda do app inteiro, num balão. O mapa do caminho (o app
 * numa figura), o passeio da primeira vez e o glossário.
 */
function TourButton(): ReactNode {
  const { open } = useApp();
  const [shown, setShown] = useState(false);
  const h = t.clareza.help;
  const item = 'flex w-full cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted';
  const pick = (action: () => void) => () => {
    setShown(false);
    action();
  };
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <Tooltip label={h.label}>
        <PopoverTrigger asChild>
          <Button aria-label={h.label} data-tour="help" icon={<CircleHelp aria-hidden className="size-4" />} className="w-9 px-0" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-[min(19rem,calc(100vw-1.5rem))] p-1.5" aria-label={h.label}>
        <ul className="flex flex-col">
          <li>
            <button type="button" className={item} onClick={pick(() => open({ kind: 'work-map' }))}>
              <RouteIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-release" />
              <span className="flex flex-col">
                <span className="font-medium">{t.clareza.map.open}</span>
                <span className="text-caption text-muted-foreground">{t.clareza.map.openHint}</span>
              </span>
            </button>
          </li>
          <li>
            <button type="button" className={item} onClick={pick(() => openChat())} data-help-chat>
              <MessageCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <span className="flex flex-col">
                <span className="font-medium">{t.chat.helpMenu.chat}</span>
                <span className="text-caption text-muted-foreground">{t.chat.helpMenu.chatHint}</span>
              </span>
            </button>
          </li>
          <li>
            <button type="button" className={item} onClick={pick(startFirstDayChat)}>
              <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {t.chat.helpMenu.firstDay}
            </button>
          </li>
          <li>
            <button type="button" className={item} onClick={pick(replayTour)}>
              <Footprints aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {h.tour}
            </button>
          </li>
          <li>
            <button type="button" className={item} onClick={pick(() => open({ kind: 'glossary' }))}>
              <BookOpen aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {h.glossary}
            </button>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function TopBar({ route, isWide }: { route: Route; isWide: boolean }): ReactNode {
  const ownTitleBar = hasOwnTitleBar();
  const room = route.screen === 'control';
  const { snapshot, systemId, setSystemId, open } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  /** Definido quando um lugar foi escolhido: a tela nova põe o foco no título dela, e não no botão Menu. */
  const chose = useRef(false);

  const search = (
    <button
      type="button"
      onClick={() => open({ kind: 'search' })}
      aria-label={t.topbar.search}
      data-guide="search"
      aria-keyshortcuts="Control+K"
      className={cx(
        'h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-background text-muted-foreground shadow-xs hover:border-border-strong hover:text-foreground',
        // Uma caixa completa só numa tela bem larga: abaixo disso, o espaço vai para a tarefa atual.
        // Um campo só para buscar e pedir (0.60.0): à vista desde o notebook, sem dica de tecla.
        isWide ? 'inline-flex w-9 justify-center lg:w-72 lg:justify-start lg:px-3 2xl:w-96' : 'grid w-9 place-items-center',
      )}
    >
      <Search aria-hidden className="size-4 shrink-0" />
      {isWide ? <span className="hidden flex-1 truncate text-left text-sm lg:inline">{t.topbar.search}</span> : null}
    </button>
  );

  const capture = (
    <Button
      variant="primary"
      icon={<NotebookPen aria-hidden className="size-4" />}
      onClick={() => open({ kind: 'capture' })}
      aria-label={t.topbar.capture}
      data-guide="capture"
      className={isWide ? undefined : 'w-9 px-0'}
    >
      {isWide ? t.topbar.capture : null}
    </Button>
  );

  return (
    <header className={cx('gutter relative flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card', ownTitleBar && 'window-drag pr-0')}>
      {/* As luzinhas do enfeite de Natal, penduradas embaixo da barra. */}
      <FestiveGarland />
      {/* O landmark de navegação fica na página, com o botão Menu, para que um
          leitor de tela possa pular para ele; os lugares em si abrem numa gaveta. */}
      {isWide ? null : (
        <nav aria-label={t.nav.label} data-tour="places" className="flex shrink-0 items-center">
          <Sheet
            open={menuOpen}
            onOpenChange={(value) => {
              setMenuOpen(value);
              if (value) chose.current = false;
            }}
          >
            <SheetTrigger asChild>
              {/* Num celular, só o ícone: o espaço vai para o sistema escolhido. */}
              <Button data-guide="menu" icon={<Menu aria-hidden className="size-4" />} className="max-sm:w-9 max-sm:px-0">
                <span className="max-sm:sr-only">{t.nav.menu}</span>
              </Button>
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
              <div className="flex flex-col gap-3 px-3 pb-4">
                {/* Num celular não cabem no alto: o passeio e o tema ficam aqui. */}
                <div className="flex items-center gap-2 sm:hidden">
                  <TourButton />
                  <ThemeToggle />
                </div>
                <ConnectionLights />
              </div>
            </SheetContent>
          </Sheet>
        </nav>
      )}

      {/* No menu lateral (tela larga) ficam a marca e o sistema; aqui só na estreita. */}
      {isWide || snapshot.systems.length === 0 ? null : (
        <>
          <label htmlFor="system-filter" className="sr-only">
            {t.topbar.system}
          </label>
          <Select
            id="system-filter"
            value={systemId ?? ''}
            onChange={(event) => setSystemId(event.target.value || null)}
            wrapperClassName="max-w-[11rem] min-w-[6.5rem] shrink xl:max-w-[15rem]"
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

      {/* Meus boards: em quais boards do projeto dos cards a pessoa trabalha. Separa o app inteiro. */}
      <MyBoardsButton compact={!isWide} />

      {/* A busca fica em todas as telas (na Sala, a caixa "Peça ao Maestro" é da conversa); o anotar, na Sala, fica na própria tela. */}
      <Tooltip label={t.topbar.search}>{search}</Tooltip>

      {/* Na tela larga, a tarefa atual pode encolher para caber; na estreita, ela não está aqui e os botões mantêm o tamanho. */}
      <div className={cx('ml-auto flex items-center gap-2', isWide && 'min-w-0')}>
        {/* Numa tela estreita não há espaço: a Sala diz qual é a tarefa atual. */}
        {/* O modo foco vale em qualquer tela: o selo diz até quando. */}
        <FocusModeBadge />
        {isWide ? <NowBar compact={false} /> : null}
        {room ? null : isWide ? capture : <Tooltip label={t.topbar.capture}>{capture}</Tooltip>}
        {/* A caixa de avisos: em toda tela, a Sala inclusive. */}
        <UpdateReadyButton />
        <AlertsButton />
        <span className="contents max-sm:hidden">
          <TourButton />
          <ThemeToggle />
        </span>
      </div>
      {/* No app de computador, a barra de cima é a da janela: minimizar, maximizar e fechar ficam no canto. */}
      {ownTitleBar ? <WindowControls className="ml-1" /> : null}
    </header>
  );
}

/** O canto da tela: o aviso de uma mensagem que acabou de ser pega, e confirmações curtas embaixo dele. */
function Corner({ isWide }: { isWide: boolean }): ReactNode {
  const { toasts } = useApp();
  const chat = useChat();
  return (
    <div
      className={cx(
        'pointer-events-none fixed bottom-0 z-50 flex max-w-full flex-col items-end gap-2 p-4 pr-[var(--gutter-end)]',
        // Os avisos ficam em cima do botão da conversa, ou ao lado dela quando ela está aberta.
        chat.open && isWide ? 'right-[clamp(22rem,30vw,30rem)] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]' : 'right-0 pb-[calc(5rem+env(safe-area-inset-bottom,0px))]',
      )}
    >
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

/** O que está copiado, quando a página pode ler (o app em primeiro plano); senão, nada, e a lupa abre para colar. */
async function readClipboard(): Promise<string> {
  try {
    return (await navigator.clipboard.readText()).slice(0, 4000);
  } catch {
    return '';
  }
}

export function Shell({ route, children }: { route: Route; children: ReactNode }): ReactNode {
  const { api, open, overlay, snapshot } = useApp();
  const isWide = useMediaQuery('(min-width: 64rem)');
  const { captureShortcut } = snapshot.settings;
  const lensShortcut = magnifierKeys(snapshot.settings);

  // Abrir uma tela conta como uso da função dela (a limpeza sugerida, 0.47.0).
  useEffect(() => markScreenUsed(route.screen), [route.screen]);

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

  // "Novo pedido ou card" chamado de fora da janela (o atalho que vale no sistema todo, a bandeja):
  // abre e avisa quando fecha de novo, para o app poder voltar para onde estava.
  const summoned = useRef<'capture' | 'magnifier' | null>(null);
  useEffect(
    () =>
      window.desktop?.onCommand((command) => {
        if (typeof command === 'object' && command.kind === 'open-task') {
          // "Abrir tarefa" no aviso do canto.
          const task = api.getSnapshot().tasks.find((candidate) => candidate.id === command.taskId);
          if (task) navigate(taskRoute(task));
          return;
        }
        if (typeof command === 'object' && command.kind === 'card-draft') {
          // "Criar card no Azure" no aviso do canto: o rascunho do card daquele pedido.
          const item = api.getSnapshot().inbox.find((each) => each.id === command.inboxId);
          const ready = item?.suggestion
            ? { title: item.suggestion.title, summary: item.suggestion.summary, acceptance: item.suggestion.acceptance, ...(item.suggestion.cardType ? { type: item.suggestion.cardType } : {}) }
            : undefined;
          if (item) open({ kind: 'spoken-card', text: requestCardText(item), inboxId: item.id, ...(item.systemId ? { systemId: item.systemId } : {}), ...(ready ? { ready } : {}) });
          return;
        }
        if (typeof command === 'object' && command.kind === 'save-thread') {
          // "Reunião em 10 min" no aviso do Windows: guardar onde parou na tarefa atual.
          const focus = api.getSnapshot().focus;
          if (focus) open({ kind: 'switch-thread', from: focus.taskId });
          return;
        }
        if (typeof command === 'object' && command.kind === 'open-approvals') {
          // O botão "Aprovar" da miniatura na barra de tarefas: a lista, para a pessoa aprovar um por um.
          open({ kind: 'alerts', tab: 'approve' });
          return;
        }
        if (typeof command === 'object' && command.kind === 'magnifier') {
          // A lupa, chamada de outro programa: quando fecha sem ir a lugar nenhum, o app volta para onde estava.
          summoned.current = 'magnifier';
          open({ kind: 'magnifier', text: command.text });
          return;
        }
        if (typeof command === 'object' && command.kind === 'open-releases') {
          // O aviso de uma Subida agendada: a tela de Subidas.
          navigate({ screen: 'promotions' });
          return;
        }
        if (command !== 'capture') return;
        summoned.current = 'capture';
        open({ kind: 'capture' });
      }),
    [api, open],
  );
  useEffect(() => {
    if (overlay !== null || !summoned.current) return;
    const was = summoned.current;
    summoned.current = null;
    // A lupa que levou a pessoa a um card (ou à conversa) deixa o app aberto.
    if (was === 'magnifier' && followedMagnifier()) return;
    window.desktop?.commandDone(was === 'capture' ? 'capture' : { kind: 'magnifier', text: '' });
  }, [overlay]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open({ kind: 'search' });
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'j') {
        // A conversa com o Maestro abre e fecha de qualquer tela.
        event.preventDefault();
        toggleChat();
      } else if (matchesShortcut(event, captureShortcut)) {
        // Dentro do app os atalhos já funcionam; com o app instalado, funcionam de qualquer janela.
        event.preventDefault();
        open({ kind: 'capture' });
      } else if (matchesShortcut(event, lensShortcut)) {
        // Dentro do app a lupa lê a área de transferência pela página (quando o sistema deixa); senão, abre para colar.
        event.preventDefault();
        void readClipboard().then((text) => open({ kind: 'magnifier', text }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, captureShortcut, lensShortcut]);

  return (
    <div className="flex h-full">
      {/* Para quem usa só o teclado ou um leitor de tela: o primeiro Tab pula o cabeçalho e o menu. */}
      <a
        href="#conteudo"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('conteudo')?.focus();
        }}
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t.a11y.skipToContent}
      </a>
      {isWide ? <SideNav route={route} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar route={route} isWide={isWide} />
        <main id="conteudo" tabIndex={-1} data-screen-scroller className={cx('gutter relative outline-none min-h-0 flex-1 overflow-y-auto pb-16', route.screen === 'control' ? 'pt-5 xl:pb-5' : 'pt-8')}>
          {/*
            A Sala de controle usa a tela toda; as outras ficam numa coluna confortável de ler.
            Ajustes e Conexões, feitas de cartões em colunas, se abrem num monitor grande.
          */}
          <div
            className={cx(
              'mx-auto flex flex-col gap-6',
              // A Sala cabe numa tela só, sem rolar (0.110.0): na tela larga ela ocupa a altura toda e cada coluna rola por dentro.
              route.screen === 'control' ? 'max-w-[120rem] xl:h-full xl:min-h-0' : route.screen === 'settings' || route.screen === 'connections' ? 'max-w-[75rem] 2xl:max-w-[112rem]' : 'max-w-[75rem]',
            )}
          >
            <SampleNotice />
            <Problems />
            {/* Na tela larga, as partes do lugar ficam no menu lateral. */}
            {isWide ? null : <PlaceTabs route={route} />}
            {children}
          </div>
        </main>
      </div>

      <ChatDock wide={isWide} />
      <AskAboutMenu />
      <Corner isWide={isWide} />
    </div>
  );
}
