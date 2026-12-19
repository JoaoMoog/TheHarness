import { RecipesPanel } from '@/components/habits';
import { Bot, CalendarOff, ChefHat, CircleHelp, Cpu, ListChecks, CircleOff, Copy, FolderOpen, Minus, Monitor, Moon, Plus, Sun, TreePine } from 'lucide-react';
import { magnifierKeys } from '@shared/domain/settings/outside';
import { localHostAddress } from '@shared/domain/vscode/agents';
import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { LocalAiChoice, LocalAiModel, LocalAiPurpose, Settings } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { workdaysOf } from '@shared/domain/tasks/workdays';
import { noticeTimesOf, oneThingOn } from '@shared/domain/control/thread';
import { aiPaused, automaticBudget } from '@shared/domain/tasks/auto';
import { monthlyBudget } from '@shared/domain/costs/budget';
import { usd } from '@shared/presentation/textos-costs';
import { localAiCopyOf, memoryToWork, sizeLabel, wordsPerSecond } from '@shared/domain/ai/local-ai';
import { shortcutFromPress } from '@shared/kernel/shortcut';
import { VoiceTestCard } from '@/components/voice-test';
import { Button, Disclosure, MoreOptions, Panel, ScreenHeader, Segmented, Switch, TextInput, cx } from '@/components/kit';
import { AppUpdatePanel } from '@/components/app-update';
import { SettingsTransferPanel } from '@/components/settings-transfer';
import { TeamKitPanel } from '@/components/room-role';
import { WhatISee } from '@/components/what-i-see';
import { Progress } from '@/components/ui/progress';
import { QuestionsPanel } from '@/components/questions';
import { HelpTip } from '@/components/help';
import type { SettingsPart } from '@shared/contracts/routes';
import { useApp } from '@/lib/app';
import { useThemeChoice } from '@/lib/theme';
import { useFestive } from '@/lib/festive';
import type { FestiveTheme } from '@shared/domain/settings/festive';
import { DENSITIES, FONT_SIZES, useDensity } from '@/lib/density';
import { OPEN_AT, useOpenAt } from '@/lib/restore';
import { replayTour } from '@/lib/tour';
import { VariablesPanel } from './variables';
import { variableValue } from '@shared/domain/connections/variables';
import { ReleaseRulesPanel } from './release-rules';
import { DoneListsPanel } from '@/components/done-lists';
import { SettingsCard } from '@/components/modal-row';
import { WORK_KINDS } from '@shared/domain/ai/flows';
import { doneListsOf } from '@shared/domain/quality/done';
import type { ThemeChoice } from '@/lib/theme';
import { t } from '@/textos';


/** Uma coisa ajustável: o que ela é à esquerda, o controle à direita. */
function Row({
  title,
  hint,
  titleId,
  children,
}: {
  title: string;
  hint: string;
  titleId?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <h2 id={titleId} className="font-sans text-[0.9375rem] font-semibold">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

/**
 * Um atalho e o jeito de mudá-lo: aperte "Trocar" e depois as teclas novas.
 * Ele é gravado pelo próprio botão, então não é preciso digitar em nenhum campo.
 */
/** Os dois atalhos que valem no sistema todo: um não pode ser igual ao outro. */
function useShortcutsInUse(): Array<{ id: 'capture' | 'magnifier'; name: string; keys: string }> {
  const { fullSnapshot: snapshot } = useApp();
  const { settings } = snapshot;
  return [
    { id: 'capture', name: t.settings.capture, keys: settings.captureShortcut },
    { id: 'magnifier', name: t.foraDaTela.magnifier.shortcut, keys: magnifierKeys(settings) },
  ];
}

function Shortcut({ id, name, keys, onChange }: { id: 'capture' | 'magnifier'; name: string; keys: string; onChange: (keys: string) => void }): ReactNode {
  const [recording, setRecording] = useState(false);
  const [refused, setRefused] = useState<string | false>(false);
  const others = useShortcutsInUse().filter((each) => each.id !== id);

  function stop(): void {
    setRecording(false);
    setRefused(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (!recording || event.key === 'Tab') return;
    event.preventDefault();
    // A combinação sendo gravada não deve fazer o que o atalho antigo ou o novo fazem.
    event.stopPropagation();
    if (event.key === 'Escape') return stop();
    // Ainda só Ctrl, Alt ou Shift apertados: a tecla em si vem depois.
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(event.key)) return;
    const pressed = shortcutFromPress(event);
    if (!pressed) return setRefused(t.settings.needsModifier);
    // Dois atalhos iguais: o sistema daria a combinação a um só, e o outro pararia de funcionar sem aviso.
    const owner = others.find((each) => each.keys === pressed);
    if (owner) return setRefused(t.settings.takenBy(pressed, owner.name));
    stop();
    if (pressed !== keys) onChange(pressed);
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <kbd className="rounded-md border border-border-strong bg-muted px-3 py-1.5 font-sans text-sm font-medium">{keys}</kbd>
        <Button
          size="sm"
          aria-label={t.settings.changeNamed(name)}
          aria-pressed={recording}
          onClick={() => (recording ? stop() : setRecording(true))}
          onKeyDown={onKeyDown}
          onBlur={stop}
        >
          {t.settings.change}
        </Button>
      </div>
      {/* Sempre na página, para o que ele diz ser lido em voz alta quando muda. */}
      <p aria-live="polite" className="text-caption text-muted-foreground empty:hidden">
        {recording ? (refused || t.settings.recording) : null}
      </p>
    </div>
  );
}

const THEMES: ReadonlyArray<{ value: ThemeChoice; label: string; icon: ReactNode }> = [
  { value: 'dark', label: t.settings.theme.dark, icon: <Moon aria-hidden className="size-4" /> },
  { value: 'light', label: t.settings.theme.light, icon: <Sun aria-hidden className="size-4" /> },
  { value: 'system', label: t.settings.theme.system, icon: <Monitor aria-hidden className="size-4" /> },
];

/** Os enfeites: só desenho por cima do tema, nada muda de lugar. */
const FESTIVE_OPTIONS: ReadonlyArray<{ value: FestiveTheme; label: string; icon: ReactNode }> = [
  { value: 'none', label: t.festive.themes.none, icon: <CircleOff aria-hidden className="size-4" /> },
  { value: 'natal', label: t.festive.themes.natal, icon: <TreePine aria-hidden className="size-4" /> },
  { value: 'agents', label: t.festive.themes.agents, icon: <Bot aria-hidden className="size-4" /> },
];

const STEPPER =
  'grid size-9 place-items-center rounded-md border border-border-strong bg-card hover:bg-muted disabled:opacity-50';

/**
 * Ajustes: "Geral" para como o app se comporta (as perguntas e as chaves),
 * "Funções" para esconder o que não usa e "Avançado" para os nomes técnicos. As Conexões são a outra aba do lugar.
 * As abas ficam em cima, com as do lugar (veja PlaceTabs no shell).
 */
export function SettingsScreen({ part }: { part?: SettingsPart }): ReactNode {
  if (part === 'functions') {
    return (
      <>
        <ScreenHeader title={t.whatISee.title} intro={t.whatISee.intro} help={<HelpTip topic="functions" />} />
        <Panel className="max-w-3xl p-5">
          <WhatISee />
        </Panel>
      </>
    );
  }
  if (part === 'advanced') {
    return (
      <>
        <ScreenHeader title={t.questions.advancedTitle} intro={t.questions.advancedIntro} />
        <VariablesPanel />
      </>
    );
  }
  return (
    <>
      <ScreenHeader title={t.settings.title} />
      {/*
        Tela larga: "Nesta página" vira uma coluna parada à esquerda e os ajustes
        ocupam o resto. Os cartões menores vão em duas colunas, cada um logo
        abaixo do anterior, sem buracos (veja GeneralSettings).
      */}
      <div className="grid gap-6 xl:grid-cols-[12.5rem_minmax(0,1fr)] xl:gap-8">
        <OnThisPage />
        <div className="@container flex min-w-0 flex-col gap-5">
          <GeneralSettings />
        </div>
      </div>
    </>
  );
}

/**
 * "Nesta página": a página de Ajustes é longa, então um atalho para cada parte
 * dela fica no alto. Rola até a parte, sem mudar o endereço (que é o da aba).
 * Na tela larga, é uma coluna parada à esquerda que marca a parte que está
 * na tela.
 */
function OnThisPage(): ReactNode {
  const { fullSnapshot: snapshot, features } = useApp();
  const o = t.settings.onThisPage;
  const parts: Array<{ id: string; label: string }> = [
    { id: 'automatic-title', label: o.automatic },
    { id: 'questions-title', label: o.questions },
    { id: 'current-task-title', label: o.current },
    { id: 'done-lists-title', label: t.quality.settings.title },
    ...(features.brain || snapshot.isSampleData ? [{ id: 'brain-settings-title', label: o.brain }] : []),
    ...(features.ai || snapshot.isSampleData ? [{ id: 'agent-support-title', label: t.agentSupport.title }] : []),
    ...(snapshot.localAi ? [{ id: 'local-ai-title', label: o.localAi }] : []),
    ...(snapshot.localAi ? [{ id: 'voice-test-title', label: o.voice }] : []),
    { id: 'recipes-title', label: t.habits.recipes.title },
    ...(features.release ? [{ id: 'release-rules-title', label: o.release }] : []),
    { id: 'app-settings-title', label: o.app },
    { id: 'settings-transfer-title', label: t.app.transfer.nav },
    { id: 'team-kit-title', label: t.roles.kit.title },
    { id: 'app-update-title', label: t.app.update.nav },
  ];
  const [current, choose] = useCurrentPart(parts.map((part) => part.id));
  return (
    <nav
      aria-label={o.label}
      className="flex flex-wrap items-center gap-1.5 xl:sticky xl:top-0 xl:max-h-[calc(100dvh-10rem)] xl:flex-col xl:flex-nowrap xl:items-stretch xl:gap-0.5 xl:self-start xl:overflow-y-auto"
    >
      <span className="mr-1 text-caption text-muted-foreground xl:mr-0 xl:mb-1 xl:px-3">{o.label}:</span>
      {parts.map((part) => (
        <button
          key={part.id}
          type="button"
          aria-current={current === part.id ? 'location' : undefined}
          onClick={() => {
            choose(part.id);
            const heading = document.getElementById(part.id);
            heading?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
            heading?.closest('section')?.querySelector<HTMLElement>('input, button, a')?.focus({ preventScroll: true });
          }}
          className={cx(
            'h-8 shrink-0 cursor-pointer rounded-full border border-border px-3 text-caption font-medium text-muted-foreground hover:border-border-strong hover:text-foreground',
            'xl:h-auto xl:min-h-8 xl:py-1.5 xl:rounded-md xl:border-transparent xl:text-left xl:text-sm xl:hover:border-transparent xl:hover:bg-muted',
            'aria-[current=location]:xl:bg-muted aria-[current=location]:xl:text-foreground',
          )}
        >
          {part.label}
        </button>
      ))}
    </nav>
  );
}

/**
 * A parte da página que está na tela agora: a última cujo título já passou do
 * alto da área que rola (com uma folga), ou a primeira, antes de rolar. A
 * parte escolhida no índice fica marcada até a pessoa rolar por conta própria:
 * perto do fim, ou em duas colunas, o título dela pode não chegar ao alto.
 */
function useCurrentPart(ids: readonly string[]): [string | null, (id: string) => void] {
  const [current, setCurrent] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!chosen) return;
    const release = (): void => setChosen(null);
    const events = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    // O clique que escolheu já passou; o próximo gesto devolve a marcação à rolagem.
    const timer = window.setTimeout(() => events.forEach((name) => window.addEventListener(name, release, { passive: true, once: true })), 0);
    return () => {
      window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, release));
    };
  }, [chosen]);
  const key = ids.join(' ');
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('[data-screen-scroller]');
    if (!scroller) return;
    const list = key.split(' ');
    let frame = 0;
    const update = (): void => {
      frame = 0;
      const top = scroller.getBoundingClientRect().top + 120;
      let found: string | null = list[0] ?? null;
      let best = -Infinity;
      for (const id of list) {
        const at = document.getElementById(id)?.getBoundingClientRect().top;
        // Em duas colunas, a ordem na tela não é a da lista: vale o título mais perto do alto, já passado.
        if (at !== undefined && at <= top && at > best) {
          best = at;
          found = id;
        }
      }
      // No fim da página, a última parte pode nunca chegar ao alto.
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) found = list.at(-1) ?? found;
      setCurrent(found);
    };
    const onScroll = (): void => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [key]);
  return [chosen ?? current, setChosen];
}

/**
 * Automático: a chave, o que ele faz, o que gastou hoje e o que sai do
 * computador quando ele trabalha. Desligado até a pessoa ligar.
 */
function AutomaticPanel(): ReactNode {
  const { api, fullSnapshot: snapshot, features, now } = useApp();
  const budget = automaticBudget(snapshot, now);

  let status: ReactNode;
  if (aiPaused(snapshot)) {
    status = <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{t.settings.automaticPaused}</p>;
  } else if (!features.organize) {
    status = <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{t.settings.automaticWithoutAi}</p>;
  } else if (budget.monthOver) {
    status = (
      <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm" data-testid="automatic-month-over">
        {t.settings.automaticMonthOver(usd(monthlyBudget(snapshot) ?? 0))}
      </p>
    );
  } else {
    const today = t.settings.automaticToday(budget.used, budget.limit);
    status = (
      <div className="flex flex-col gap-1.5">
        <p className="text-sm tabular-nums">{today}</p>
        <Progress value={Math.min(budget.used, budget.limit)} max={budget.limit} aria-label={today} className="max-w-xs" />
        <p className="text-caption text-muted-foreground">
          {budget.from === 'month' ? t.settings.automaticFromMonth(usd(monthlyBudget(snapshot) ?? 0)) : t.settings.automaticLimit}
        </p>
      </div>
    );
  }

  return (
    // Na tela larga, a chave fica à esquerda e o gasto de hoje à direita: uma faixa baixa, em vez de um cartão comprido.
    <Panel aria-labelledby="automatic-title" className="@container">
      <div className="grid gap-x-10 @[52rem]:grid-cols-2 @[52rem]:py-1">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 pt-4 @[52rem]:items-start @[52rem]:pb-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="automatic-title" className="font-sans text-[0.9375rem] font-semibold">
            {t.settings.automatic}
          </h2>
          <p className="text-sm text-muted-foreground">{t.settings.automaticHint}</p>
        </div>
        <Switch checked={snapshot.settings.automatic} onChange={(automatic) => void api.saveSettings({ automatic })} labelledBy="automatic-title" />
      </div>
      <div className="flex flex-col gap-3 px-5 pt-3 pb-4 @[52rem]:pt-4">
        {status}
        <Disclosure summary={t.settings.automaticSends}>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {t.settings.automaticSendsList.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">{t.settings.automaticStays}</p>
        </Disclosure>
      </div>
      </div>
    </Panel>
  );
}

/** Quanto tempo dura o "Simular reunião". */
const PRETEND_MEETING_MS = 8000;

/** O que o app faz sozinho com a tarefa atual. */
function CurrentTaskPanel(): ReactNode {
  const { api, fullSnapshot: snapshot, features, setFocusNotice, notify } = useApp();
  const settings = snapshot.settings;
  const [day, setDay] = useState(settings.workday);
  const ids = { branch: useId(), notes: useId(), workday: useId(), meetings: useId(), sound: useId() };
  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);
  /** O protótipo finge que a pessoa fez checkout da branch de um card ainda a fazer. */
  async function pretendSwitch(): Promise<void> {
    const next = snapshot.tasks.find((task) => task.stage === 'todo' && task.card && task.id !== snapshot.focus?.taskId);
    if (!next) return;
    await api.focusTask(next.id, 'branch');
    setFocusNotice({ kind: 'switched', taskId: next.id });
  }
  /** O protótipo finge uma reunião: ela começa agora, nada pergunta nada, e ela acaba alguns segundos depois. */
  function pretendMeeting(): void {
    notify(t.settings.pretendMeetingOn(PRETEND_MEETING_MS / 1000));
    window.setTimeout(() => {
      const after = api.getSnapshot();
      const still = after.focus && after.tasks.find((task) => task.id === after.focus?.taskId && task.stage !== 'done');
      // Um aviso chegou durante a reunião de mentira.
      setFocusNotice(still ? { kind: 'back', taskId: still.id, afterMeeting: true, held: 1 } : { kind: 'suggest', skip: [], afterMeeting: true, held: 1 });
    }, PRETEND_MEETING_MS);
  }
  const keepDay = (next: Settings['workday']): void => {
    setDay(next);
    if (/^\d{2}:\d{2}$/.test(next.start) && /^\d{2}:\d{2}$/.test(next.end) && next.start < next.end) save({ workday: next });
  };

  return (
    <Panel aria-labelledby="current-task-title" className="max-w-3xl divide-y divide-border">
      <header className="px-5 pt-4 pb-3">
        <h2 id="current-task-title" className="font-heading text-base font-semibold">
          {t.settings.current}
        </h2>
        <p className="text-sm text-muted-foreground">{t.settings.currentHint}</p>
      </header>
      <OneThingRows />
      <Row title={t.settings.workday} hint={t.settings.workdayHint} titleId={ids.workday}>
        <div role="group" aria-labelledby={ids.workday} className="flex items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            {t.settings.workdayStart}
            <TextInput type="time" className="w-32 tabular-nums" value={day.start} onChange={(event) => keepDay({ ...day, start: event.target.value })} />
          </label>
          <label className="flex items-center gap-2">
            {t.settings.workdayEnd}
            <TextInput type="time" className="w-32 tabular-nums" value={day.end} onChange={(event) => keepDay({ ...day, end: event.target.value })} />
          </label>
        </div>
      </Row>
      <WorkdaysRow />
      {/* O que quase ninguém muda (18/12): seguir a branch, o comentário no card, as reuniões e o som. */}
      <MoreOptions count={(features.cardsMove || snapshot.isSampleData ? 1 : 0) + 3}>
        <Row title={t.settings.followBranch} hint={t.settings.followBranchHint} titleId={ids.branch}>
          <div className="flex items-center gap-3">
            {snapshot.isSampleData ? (
              <Button size="sm" onClick={() => void pretendSwitch()}>
                {t.settings.pretendSwitch}
              </Button>
            ) : null}
            <Switch checked={settings.followBranch} onChange={(followBranch) => save({ followBranch })} labelledBy={ids.branch} />
          </div>
        </Row>
        {features.cardsMove || snapshot.isSampleData ? (
          <>
            <Row title={t.settings.cardNotes} hint={t.settings.cardNotesHint} titleId={ids.notes}>
              <Switch checked={settings.cardNotes} onChange={(cardNotes) => save({ cardNotes })} labelledBy={ids.notes} />
            </Row>
          </>
        ) : null}
        <Row title={t.settings.meetings} hint={t.settings.meetingsHint} titleId={ids.meetings}>
          {snapshot.isSampleData ? (
            <Button size="sm" onClick={pretendMeeting}>
              {t.settings.pretendMeeting}
            </Button>
          ) : features.calendar ? null : (
            <a href="#conexoes" className="text-sm font-medium text-primary hover:underline">
              {t.settings.connectCalendar}
            </a>
          )}
        </Row>
        <Row title={t.settings.sound} hint={t.settings.soundHint} titleId={ids.sound}>
          <Switch checked={settings.sound} onChange={(sound) => save({ sound })} labelledBy={ids.sound} />
        </Row>
      </MoreOptions>
    </Panel>
  );
}

/**
 * "Uma coisa por vez" (`domain/control/thread`): ligado por padrão. E os
 * horários em que os avisos que não são urgentes chegam juntos.
 */
function OneThingRows(): ReactNode {
  const { api, fullSnapshot: snapshot } = useApp();
  const f = t.foco.settings;
  const ids = { one: useId(), times: useId() };
  const on = oneThingOn(snapshot.settings);
  const [times, setTimes] = useState<string[]>(() => noticeTimesOf(snapshot.settings));
  const keep = (next: string[]): void => {
    setTimes(next);
    const valid = next.filter((time) => /^\d{2}:\d{2}$/.test(time));
    if (valid.length > 0) void api.saveSettings({ noticeTimes: valid });
  };
  return (
    <>
      <Row title={f.oneThing} hint={f.oneThingHint} titleId={ids.one}>
        <Switch checked={on} onChange={(checked) => void api.saveSettings({ oneThing: checked ? undefined : false })} labelledBy={ids.one} />
      </Row>
      {on ? (
        <Row title={f.noticeTimes} hint={f.noticeTimesHint} titleId={ids.times}>
          <div role="group" aria-labelledby={ids.times} className="flex flex-wrap items-center gap-2">
            {times.map((time, index) => (
              <span key={index} className="flex items-center gap-1">
                <TextInput type="time" aria-label={f.timeLabel(index)} className="w-28 tabular-nums" value={time} onChange={(event) => keep(times.map((each, at) => (at === index ? event.target.value : each)))} />
                {times.length > 1 ? (
                  <Button size="sm" variant="ghost" aria-label={f.removeTime(time)} onClick={() => keep(times.filter((_, at) => at !== index))}>
                    ×
                  </Button>
                ) : null}
              </span>
            ))}
            {times.length < 4 ? (
              <Button size="sm" variant="ghost" onClick={() => keep([...times, '17:00'])}>
                {f.addTime}
              </Button>
            ) : null}
          </div>
        </Row>
      ) : null}
    </>
  );
}

/** Os dias de trabalho: contam o tempo de cada tarefa e dizem qual foi o "ontem" da daily. */
function WorkdaysRow(): ReactNode {
  const { api, fullSnapshot: snapshot } = useApp();
  const w = t.workdays;
  const titleId = useId();
  const chosen = workdaysOf(snapshot.settings);
  const save = (workdays: number[]): void => void api.saveSettings({ workdays });
  // A semana começando na segunda, como no Brasil se trabalha.
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <Row title={w.title} hint={chosen.length === 0 ? w.none : w.hint} titleId={titleId}>
      <div role="group" aria-labelledby={titleId} className="flex flex-wrap items-center gap-1.5">
        {order.map((day) => {
          const on = chosen.includes(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={on}
              aria-label={w.weekdayNames[day]}
              title={w.weekdayNames[day]}
              onClick={() => save(on ? chosen.filter((each) => each !== day) : [...chosen, day].sort())}
              className="size-8 cursor-pointer rounded-full border border-border text-caption font-medium text-muted-foreground hover:border-border-strong hover:text-foreground aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-foreground"
            >
              {w.weekdays[day]}
            </button>
          );
        })}
      </div>
    </Row>
  );
}

/**
 * Como os agentes trabalham: o ajudante de leitura, a memória que vira nota do
 * Cérebro, as skills do projeto e o Maestro consultado pelo Copilot do VS Code.
 */
function AgentSupportPanel(): ReactNode {
  const { api, fullSnapshot: snapshot, features, notify } = useApp();
  const ids = { helper: useId(), memory: useId(), skills: useId(), mcp: useId(), sessions: useId(), realTeams: useId(), drafts: useId() };
  const [url, setUrl] = useState<string | null>(null);
  const on = snapshot.settings.mcpServer === true;
  useEffect(() => {
    let live = true;
    if (!on || !api.mcpConfig) {
      setUrl(null);
      return;
    }
    // O servidor leva um instante para ligar depois do clique.
    const look = (): void => void api.mcpConfig?.().then((found) => live && setUrl(found?.url ?? null)).catch(() => undefined);
    look();
    const again = setTimeout(look, 800);
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [api, on]);
  if (!features.ai && !snapshot.isSampleData) return null;
  const a = t.agentSupport;
  const settings = snapshot.settings;
  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);
  async function copy(): Promise<void> {
    const found = await api.mcpConfig?.();
    if (!found) return notify(a.mcpStarting);
    await navigator.clipboard.writeText(found.config);
    notify(a.mcpCopied);
  }
  return (
    <Panel aria-labelledby="agent-support-title" className="max-w-3xl divide-y divide-border">
      <header className="px-5 pt-4 pb-3">
        <h2 id="agent-support-title" className="font-heading text-base font-semibold">
          {a.title}
        </h2>
        <p className="text-sm text-muted-foreground">{a.lead}</p>
      </header>
      <Row title={a.helper} hint={a.helperHint} titleId={ids.helper}>
        <Switch checked={settings.agentHelper !== false} onChange={(agentHelper) => save({ agentHelper })} labelledBy={ids.helper} />
      </Row>
      <Row title={a.memory} hint={a.memoryHint} titleId={ids.memory}>
        <Switch checked={settings.agentMemory !== false} onChange={(agentMemory) => save({ agentMemory })} labelledBy={ids.memory} />
      </Row>
      <Row title={t.sessions.setting} hint={t.sessions.settingHint} titleId={ids.sessions}>
        <Switch checked={settings.codeSessions !== false} onChange={(codeSessions) => save({ codeSessions })} labelledBy={ids.sessions} />
      </Row>
      {settings.codeSessions !== false ? (
        <Row title={t.realTime.teamsLabel} hint={t.realTime.teamsHint} titleId={ids.realTeams}>
          <Switch checked={settings.realTimeTeams === true} onChange={(realTimeTeams) => save({ realTimeTeams })} labelledBy={ids.realTeams} />
        </Row>
      ) : null}
      {/* O que quase ninguém muda (18/12): skills, o Maestro no VS Code, rascunhos e os agentes do VS Code. */}
      <MoreOptions count={4}>
        <Row title={a.skills} hint={a.skillsHint} titleId={ids.skills}>
          {api.openBrainFolder ? (
            <Button size="sm" icon={<FolderOpen aria-hidden className="size-4" />} onClick={() => void api.openBrainFolder?.()}>
              {a.openBrainFolder}
            </Button>
          ) : null}
        </Row>
        <Row title={a.mcp} hint={a.mcpHint} titleId={ids.mcp}>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {on && api.mcpConfig ? (
              <Button size="sm" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy().catch(() => notify(a.mcpStarting))}>
                {a.mcpCopy}
              </Button>
            ) : null}
            <Switch checked={on} onChange={(mcpServer) => save({ mcpServer })} labelledBy={ids.mcp} />
          </div>
          {on && url ? <p className="basis-full text-caption text-muted-foreground">{a.mcpWhere(url)}</p> : null}
          {on ? <p className="basis-full text-caption text-muted-foreground">{t.dezembro.mcpApps.hint}</p> : null}
        </Row>
        <Row title={t.cardsAhead.setting} hint={t.cardsAhead.settingHint} titleId={ids.drafts}>
          <Switch checked={settings.cardDraftsAhead !== false} onChange={(cardDraftsAhead) => save({ cardDraftsAhead })} labelledBy={ids.drafts} />
        </Row>
        <VsCodeHostRow />
      </MoreOptions>
    </Panel>
  );
}

/**
 * Os agentes do VS Code (Agent Host Protocol): o endereço que "code agent host"
 * mostra, guardado cifrado como VSCODE_AGENT_HOST. Só endereço deste computador.
 */
function VsCodeHostRow(): ReactNode {
  const { api, fullSnapshot: snapshot, notify } = useApp();
  const titleId = useId();
  const inputId = useId();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const v = t.dezembro.vscode;
  const saved = snapshot.variables.find((each) => each.name === 'VSCODE_AGENT_HOST')?.set === true;
  const reading = snapshot.vscodeAgents;
  const valid = localHostAddress(address) !== null;
  const typed = address.trim().length > 0;
  function keep(value: string | null): void {
    setBusy(true);
    void api
      .setVariable('VSCODE_AGENT_HOST', value)
      .then(() => setAddress(''))
      .catch(() => notify(v.unreachable))
      .finally(() => setBusy(false));
  }
  const state = !saved && !reading ? null : !reading ? v.connecting : reading.status === 'connected' ? v.connected(reading.sessions.length) : reading.status === 'bad-version' ? v.badVersion : v.unreachable;
  return (
    <Row title={v.connection} hint={`${v.connectionHint} ${v.experimental}`} titleId={titleId}>
      {saved ? (
        <Button size="sm" busy={busy} onClick={() => keep(null)}>
          {v.disconnect}
        </Button>
      ) : null}
      <div className="flex basis-full flex-col gap-1.5">
        {state ? <p className="text-caption text-muted-foreground" data-vscode-host-state>{state}</p> : <p className="text-caption text-muted-foreground">{v.how}</p>}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) keep(address.trim());
          }}
        >
          <label htmlFor={inputId} className="sr-only">
            {v.address}
          </label>
          <TextInput
            id={inputId}
            className="min-w-0 flex-1 basis-60 font-mono text-sm"
            value={address}
            placeholder={v.addressPlaceholder}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={typed && !valid ? true : undefined}
            aria-describedby={typed && !valid ? `${inputId}-problem` : undefined}
            onChange={(event) => setAddress(event.target.value)}
          />
          <Button size="sm" type="submit" disabled={!valid} busy={busy}>
            {saved ? v.change : v.connect}
          </Button>
        </form>
        {typed && !valid ? (
          <p id={`${inputId}-problem`} className="text-caption text-destructive">
            {v.onlyLocal}
          </p>
        ) : null}
      </div>
    </Row>
  );
}

/** O Cérebro: se ele aprende sozinho, e se também com as mensagens de outras pessoas. */
function BrainPanel(): ReactNode {
  const { api, fullSnapshot: snapshot, features } = useApp();
  const ids = { alone: useId(), messages: useId() };
  if (!features.brain && !snapshot.isSampleData) return null;
  const settings = snapshot.settings;
  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);
  return (
    <Panel aria-labelledby="brain-settings-title" className="max-w-3xl divide-y divide-border">
      <header className="px-5 pt-4 pb-3">
        <h2 id="brain-settings-title" className="font-heading text-base font-semibold">
          {t.settings.brain}
        </h2>
        <p className="text-sm text-muted-foreground">{t.settings.brainHint}</p>
      </header>
      <Row title={t.settings.learnAlone} hint={t.settings.learnAloneHint} titleId={ids.alone}>
        <Switch checked={settings.learnAlone} onChange={(learnAlone) => save({ learnAlone })} labelledBy={ids.alone} />
      </Row>
      <Row title={t.settings.learnFromMessages} hint={t.settings.learnFromMessagesHint} titleId={ids.messages}>
        <Switch
          checked={settings.learnAlone && settings.learnFromMessages}
          disabled={!settings.learnAlone}
          onChange={(learnFromMessages) => save({ learnFromMessages })}
          labelledBy={ids.messages}
        />
      </Row>
    </Panel>
  );
}

/** Como está um modelo da IA local: se está lá ou não, de onde veio e como foi o último "Testar". */
function localAiStatus(purpose: LocalAiPurpose, model: LocalAiModel): string {
  if (model.model?.from === 'variable') return t.settings.localAiFromVariable(model.model.name);
  if (model.model) return t.settings.localAiReady(model.model.name, sizeLabel(model.model.bytes));
  if (model.badVariable) return t.settings.localAiBadVariable(model.badVariable);
  return purpose === 'voice' ? t.settings.localAiVoiceMissing : t.settings.localAiMissing;
}

function localAiTested(purpose: LocalAiPurpose, model: LocalAiModel): string | null {
  const test = model.test;
  if (!test) return null;
  if (!test.ok) return t.settings.localAiTested.problem[test.problem ?? 'crashed'];
  const seconds = test.loadSeconds ?? 0;
  const speed = test.perSecond ?? 0;
  if (purpose === 'voice') return t.settings.localAiTested.voice(seconds, test.answerSeconds ?? 0);
  return purpose === 'search' ? t.settings.localAiTested.search(seconds, speed) : t.settings.localAiTested.gardener(seconds, wordsPerSecond(speed));
}

/** O que resultou do "Escolher arquivos", em poucas linhas. */
function choiceLines(choice: LocalAiChoice): string[] {
  const lines: string[] = [];
  if (choice.kept.length > 0) lines.push(t.settings.localAiChosen.kept(choice.kept));
  for (const missing of choice.incomplete) lines.push(t.settings.localAiChosen.incomplete(missing.model, missing.missing, missing.of));
  if (choice.unknown.length > 0) lines.push(t.settings.localAiChosen.unknown(choice.unknown));
  if (choice.noSpace) lines.push(t.settings.localAiChosen.noSpace(sizeLabel(choice.noSpace.needed), sizeLabel(choice.noSpace.free)));
  return lines.length > 0 ? lines : [t.settings.localAiChosen.nothing];
}

/**
 * A IA local: os modelos dela, trazer os arquivos deles e o "Testar". Aparece
 * mesmo sem o Copilot: a voz funciona sem ele.
 */
function LocalAiPanel(): ReactNode {
  const { api, fullSnapshot: snapshot, features, now } = useApp();
  const ids = { search: useId(), gardener: useId(), voice: useId(), how: useId() };
  const localAi = snapshot.localAi;
  if (!localAi) return null;
  const settings = snapshot.settings;
  const checking = localAi.checking;
  const busy = checking !== undefined || localAi.testing === true;
  const anyModel = Boolean(localAi.search.model || localAi.gardener.model || localAi.voice.model);
  // A página da cópia conferida fica ao lado das atualizações (ATUALIZACOES); sem elas, não há página a mostrar.
  const copyPage = localAiCopyOf(variableValue(snapshot.variables, 'ATUALIZACOES'))?.page;
  const rows: Array<{ purpose: LocalAiPurpose; title: string; hint: string }> = [
    { purpose: 'voice', title: t.settings.localAiVoice, hint: t.settings.localAiVoiceHint },
    { purpose: 'search', title: t.settings.localAiSearch, hint: t.settings.localAiSearchHint },
    { purpose: 'gardener', title: t.settings.localAiGardener, hint: t.settings.localAiGardenerHint },
  ];
  return (
    <Panel aria-labelledby="local-ai-title" className="max-w-3xl divide-y divide-border">
      <header className="px-5 pt-4 pb-3">
        <h2 id="local-ai-title" className="font-heading text-base font-semibold">
          {t.settings.localAi}
        </h2>
        <p className="text-sm text-muted-foreground">{t.settings.localAiHint}</p>
      </header>
      {rows.map(({ purpose, title, hint }) => {
        const model = localAi[purpose];
        const tested = localAiTested(purpose, model);
        return (
          <div key={purpose} className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 px-5 py-4">
            <div className="min-w-0 flex-1 basis-64">
              <h3 id={ids[purpose]} className="font-sans text-[0.9375rem] font-semibold">
                {title}
              </h3>
              <p className="text-sm text-muted-foreground">{hint}</p>
              {model.downloading === undefined ? <p className="mt-1 text-sm">{localAiStatus(purpose, model)}</p> : null}
              {model.downloadProblem && !model.model ? <p className="text-sm">{t.settings.localAiDownloadProblem[model.downloadProblem]}</p> : null}
              {model.downloading !== undefined ? (
                <div className="mt-2 flex items-center gap-3">
                  <Progress value={model.downloading} aria-label={t.settings.localAiDownloading(model.downloading)} className="max-w-56" />
                  <span className="text-sm tabular-nums" role="status">
                    {t.settings.localAiDownloading(model.downloading)}
                  </span>
                </div>
              ) : null}
              {purpose !== 'voice' && !features.brain && !snapshot.isSampleData ? (
                <p className="text-sm text-muted-foreground">{t.settings.localAiNeedsCopilot}</p>
              ) : null}
              {tested && <p className="text-sm text-muted-foreground">{tested}</p>}
              {purpose === 'gardener' && model.model && (
                <>
                  <p className="text-sm text-muted-foreground">
                    {t.settings.localAiNeeds(sizeLabel(memoryToWork(Math.max(model.model.bytes, localAi.search.model?.bytes ?? 0))))}
                  </p>
                  {localAi.lastRound && (
                    <p className="text-sm text-muted-foreground">
                      {t.settings.localAiLastRound(timeAgo(localAi.lastRound.at, now), localAi.lastRound.looked, localAi.lastRound.changed)}
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="flex items-center gap-3">
              {!model.model && model.available && model.downloading === undefined && (
                <Button size="sm" disabled={busy} onClick={() => void api.downloadLocalAi(purpose)}>
                  {t.settings.localAiDownload(sizeLabel(model.available.bytes))}
                </Button>
              )}
              {model.model?.from === 'chosen' && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void api.removeLocalAi(purpose)}>
                  {t.settings.localAiRemove(model.model.name)}
                </Button>
              )}
              <Switch
                checked={(purpose === 'voice' || Boolean(model.model)) && settings.localAi[purpose]}
                disabled={purpose !== 'voice' && !model.model}
                onChange={(on) => void api.saveSettings({ localAi: { ...settings.localAi, [purpose]: on } })}
                labelledBy={ids[purpose]}
              />
            </div>
          </div>
        );
      })}
      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy || !anyModel} onClick={() => void api.testLocalAi()}>
            {t.settings.localAiTest}
          </Button>
          {api.pretendLocalAiRound && snapshot.isSampleData ? (
            <Button disabled={busy || !localAi.gardener.model} onClick={() => void api.pretendLocalAiRound?.()}>
              {t.settings.pretendLocalAiRound}
            </Button>
          ) : null}
        </div>
        <Disclosure summary={<span id={ids.how}>{t.settings.localAiOtherWay}</span>} defaultOpen={checking !== undefined || Boolean(localAi.chosen)}>
          <div className="space-y-3">
            <ol aria-labelledby={ids.how} className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              {t.settings.localAiSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => void api.chooseLocalAiFiles()}>
                {t.settings.localAiChoose}
              </Button>
              {copyPage ? (
                <a href={copyPage} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                  {t.settings.localAiPage}
                </a>
              ) : null}
            </div>
          </div>
        </Disclosure>
        {checking !== undefined && (
          <div className="flex items-center gap-3">
            <Progress value={checking} aria-label={t.settings.localAiChecking(checking)} className="max-w-sm" />
            <span className="text-sm" role="status">
              {t.settings.localAiChecking(checking)}
            </span>
            <Button variant="ghost" size="sm" onClick={() => void api.cancelLocalAi()}>
              {t.settings.localAiStop}
            </Button>
          </div>
        )}
        {localAi.testing && (
          <div className="flex items-center gap-3">
            <span className="text-sm" role="status">
              {t.settings.localAiTesting}
            </span>
            <Button variant="ghost" size="sm" onClick={() => void api.cancelLocalAi()}>
              {t.settings.localAiStop}
            </Button>
          </div>
        )}
        {localAi.chosen && checking === undefined && (
          <ul aria-live="polite" className="space-y-1 text-sm">
            {choiceLines(localAi.chosen).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

/** "Bug 9 · Feature 9 · Ajuste 5": quantos itens cada lista de pronto tem. */
function DoneSummary(): ReactNode {
  const { snapshot } = useApp();
  const lists = doneListsOf(snapshot.settings);
  const kinds = t.quality.settings.kinds;
  const custom = Object.keys(snapshot.settings.doneLists ?? {}).length > 0;
  return t.settings.summary.done(
    WORK_KINDS.map((kind) => t.settings.summary.doneKind(kinds[kind], lists[kind].length)),
    custom,
  );
}

/** "Congela sáb, dom · últimos 2 dias do mês · 3 datas · agendador no Azure ligado". */
function releaseRulesSummary(settings: Settings): string {
  const freeze = settings.releaseFreeze;
  const days = freeze.weekdays.map((day) => t.release.weekdaysShort[day] ?? '').filter(Boolean);
  return `${t.settings.summary.freeze(days, freeze.monthEndDays, freeze.dates.length, freeze.windows?.length ?? 0)} · ${t.settings.summary.scheduler(settings.releaseScheduler.enabled)}`;
}

function localAiSummary(localAi: NonNullable<ReturnType<typeof useApp>['fullSnapshot']['localAi']>): string {
  const purposes: LocalAiPurpose[] = ['voice', 'search', 'gardener'];
  return t.settings.summary.localAi(purposes.filter((purpose) => Boolean(localAi[purpose].model)).length, purposes.length);
}

function GeneralSettings(): ReactNode {
  const { api, fullSnapshot: snapshot, features } = useApp();
  const [theme, setTheme] = useThemeChoice();
  const [festive, setFestive] = useFestive();
  const density = useDensity();
  const [openAt, setOpenAt] = useOpenAt();
  const o = t.organize;
  const settings = snapshot.settings;
  const startupId = useId();
  const limitId = useId();

  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);

  return (
    <>
      <AutomaticPanel />
      <QuestionsPanel />
      {/*
        O resto em duas colunas quando cabe (CSS columns): cada cartão logo
        abaixo do anterior, de cima para baixo, e as duas colunas terminam juntas.
      */}
      <div className="gap-5 *:mb-5 *:max-w-none *:break-inside-avoid @[62rem]:columns-2">
      <CurrentTaskPanel />
      <SettingsCard titleId="done-lists-title" title={t.quality.settings.title} icon={<ListChecks aria-hidden className="size-4" />} summary={<DoneSummary />}>
        <DoneListsPanel />
      </SettingsCard>
      <BrainPanel />
      <AgentSupportPanel />
      {snapshot.localAi ? (
        <SettingsCard titleId="local-ai-title" title={t.settings.localAi} icon={<Cpu aria-hidden className="size-4" />} summary={localAiSummary(snapshot.localAi)}>
          <LocalAiPanel />
        </SettingsCard>
      ) : null}
      <VoiceTestCard />
      <SettingsCard titleId="recipes-title" title={t.habits.recipes.title} icon={<ChefHat aria-hidden className="size-4" />} summary={t.settings.summary.recipes(settings.recipes?.length ?? 0)}>
        <RecipesPanel />
      </SettingsCard>
      {features.release ? (
        <SettingsCard titleId="release-rules-title" title={t.release.rules.title} icon={<CalendarOff aria-hidden className="size-4" />} summary={releaseRulesSummary(settings)}>
          <ReleaseRulesPanel />
        </SettingsCard>
      ) : null}
      <Panel aria-labelledby="app-settings-title" className="max-w-3xl divide-y divide-border">
        <h2 id="app-settings-title" className="px-5 pt-4 pb-3 font-heading text-base font-semibold">
          {t.settings.onThisPage.app}
        </h2>
        <Row title={t.settings.appearance} hint={t.settings.themeHint}>
          <Segmented label={t.settings.appearance} value={theme} options={THEMES} onChange={setTheme} />
        </Row>

        <Row title={t.festive.title} hint={t.festive.hint}>
          <div className="flex max-w-sm flex-col items-start gap-1.5">
            <Segmented label={t.festive.label} value={festive} options={FESTIVE_OPTIONS} onChange={setFestive} />
            <p className="text-caption text-muted-foreground" aria-live="polite">
              {t.festive.about[festive]}
            </p>
          </div>
        </Row>

        <Row title={o.density.title} hint={o.density.hint}>
          <div className="flex flex-col items-start gap-2">
            <Segmented
              label={o.density.label}
              value={density.density}
              options={DENSITIES.map((value) => ({ value, label: o.density[value] }))}
              onChange={density.setDensity}
            />
            <Segmented
              label={o.density.font}
              value={density.font}
              options={FONT_SIZES.map((value) => ({ value, label: o.density.fonts[value] }))}
              onChange={density.setFont}
            />
          </div>
        </Row>

        <Row title={t.settings.limit} hint={t.settings.limitHint} titleId={limitId}>
          <div role="group" aria-labelledby={limitId} className="flex items-center gap-2">
            <button
              type="button"
              className={STEPPER}
              aria-label={t.settings.decrease}
              disabled={settings.maxTasksInProgress <= 1}
              onClick={() => save({ maxTasksInProgress: settings.maxTasksInProgress - 1 })}
            >
              <Minus aria-hidden className="size-4" />
            </button>
            <output className="w-8 text-center text-lg font-semibold tabular-nums">{settings.maxTasksInProgress}</output>
            <button
              type="button"
              className={STEPPER}
              aria-label={t.settings.increase}
              disabled={settings.maxTasksInProgress >= 9}
              onClick={() => save({ maxTasksInProgress: settings.maxTasksInProgress + 1 })}
            >
              <Plus aria-hidden className="size-4" />
            </button>
          </div>
        </Row>

        {/* O que quase ninguém muda (18/12): o atalho, o passeio, abrir com o Windows. */}
        <MoreOptions count={5}>
          <Row title={o.restore.title} hint={o.restore.hint}>
            <Segmented label={o.restore.label} value={openAt} options={OPEN_AT.map((value) => ({ value, label: o.restore[value] }))} onChange={setOpenAt} />
          </Row>

          <Row title={t.tour.again} hint={t.tour.againHint}>
            <Button icon={<CircleHelp aria-hidden className="size-4" />} onClick={replayTour}>
              {t.tour.replay}
            </Button>
          </Row>

          <Row title={t.settings.capture} hint={t.settings.captureHint}>
            <Shortcut id="capture" name={t.settings.capture} keys={settings.captureShortcut} onChange={(captureShortcut) => save({ captureShortcut })} />
          </Row>

          <Row title={t.foraDaTela.magnifier.shortcut} hint={t.foraDaTela.magnifier.shortcutHint}>
            <Shortcut id="magnifier" name={t.foraDaTela.magnifier.shortcut} keys={magnifierKeys(settings)} onChange={(magnifierShortcut) => save({ magnifierShortcut })} />
          </Row>

          <Row title={t.settings.startup} hint={t.settings.startupHint} titleId={startupId}>
            <Switch
              checked={settings.startWithSystem}
              onChange={(startWithSystem) => save({ startWithSystem })}
              labelledBy={startupId}
            />
          </Row>
        </MoreOptions>

      </Panel>

      <SettingsTransferPanel />
      <TeamKitPanel />
      <AppUpdatePanel />
      </div>
    </>
  );
}
