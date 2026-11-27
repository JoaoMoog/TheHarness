import { Minus, Monitor, Moon, Plus, Sun } from 'lucide-react';
import { useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { LocalAiChoice, LocalAiModel, LocalAiPurpose, Settings } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { aiPaused, automaticBudget } from '@shared/rules/auto';
import { LOCAL_AI_FILES_PAGE, memoryToWork, sizeLabel, wordsPerSecond } from '@shared/rules/local-ai';
import { shortcutFromPress } from '@shared/rules/shortcut';
import { PRETEND_MEETING } from '@shared/sample/meetings';
import { CaptureTestCard } from '@/components/capture-test';
import { VoiceTestCard } from '@/components/voice-test';
import { Button, Disclosure, Panel, ScreenHeader, Segmented, Switch, TextInput } from '@/components/kit';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useApp } from '@/lib/app';
import { useThemeChoice } from '@/lib/theme';
import { VariablesPanel } from './variables';
import type { ThemeChoice } from '@/lib/theme';
import { t } from '@/textos';


/** One adjustable thing: what it is on the left, the control on the right. */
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
 * A shortcut and the way to change it: press "Trocar", then the new keys.
 * It is recorded from the button itself, so no field has to be typed into.
 */
function Shortcut({ name, keys, onChange }: { name: string; keys: string; onChange: (keys: string) => void }): ReactNode {
  const [recording, setRecording] = useState(false);
  const [refused, setRefused] = useState(false);

  function stop(): void {
    setRecording(false);
    setRefused(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (!recording || event.key === 'Tab') return;
    event.preventDefault();
    if (event.key === 'Escape') return stop();
    // Still only Ctrl, Alt or Shift held down: the key itself comes next.
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(event.key)) return;
    const pressed = shortcutFromPress(event);
    if (!pressed) return setRefused(true);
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
      {/* Always on the page, so what it says is read out when it changes. */}
      <p aria-live="polite" className="text-caption text-muted-foreground empty:hidden">
        {recording ? (refused ? t.settings.needsModifier : t.settings.recording) : null}
      </p>
    </div>
  );
}

const THEMES: ReadonlyArray<{ value: ThemeChoice; label: string; icon: ReactNode }> = [
  { value: 'system', label: t.settings.theme.system, icon: <Monitor aria-hidden className="size-4" /> },
  { value: 'light', label: t.settings.theme.light, icon: <Sun aria-hidden className="size-4" /> },
  { value: 'dark', label: t.settings.theme.dark, icon: <Moon aria-hidden className="size-4" /> },
];

const STEPPER =
  'grid size-9 place-items-center rounded-md border border-border-strong bg-card hover:bg-muted disabled:opacity-50';

type Tab = 'general' | 'admin';
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'general', label: t.variables.generalTab },
  { id: 'admin', label: t.variables.tab },
];

/** "Geral" for how the app behaves; "Administração" for what it uses to connect. */
export function SettingsScreen(): ReactNode {
  const [tab, setTab] = useState<Tab>('general');

  return (
    <>
      <ScreenHeader title={t.settings.title} />
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="flex flex-col gap-5">
        <TabsList aria-label={t.variables.tabs}>
          {TABS.map((each) => (
            <TabsTrigger key={each.id} value={each.id}>
              {each.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="general" className="flex flex-col gap-5">
          <GeneralSettings />
        </TabsContent>
        <TabsContent value="admin" className="flex flex-col gap-5">
          <VariablesPanel />
        </TabsContent>
      </Tabs>
    </>
  );
}

/**
 * Automático: the switch, what it does, what it spent today and what leaves
 * the computer when it works. Off until the person turns it on.
 */
function AutomaticPanel(): ReactNode {
  const { api, snapshot, features, now } = useApp();
  const titleId = useId();
  const budget = automaticBudget(snapshot, now);

  let status: ReactNode;
  if (aiPaused(snapshot)) {
    status = <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{t.settings.automaticPaused}</p>;
  } else if (!features.organize) {
    status = <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{t.settings.automaticWithoutAi}</p>;
  } else {
    const today = t.settings.automaticToday(budget.used, budget.limit);
    status = (
      <div className="flex flex-col gap-1.5">
        <p className="text-sm tabular-nums">{today}</p>
        <Progress value={Math.min(budget.used, budget.limit)} max={budget.limit} aria-label={today} className="max-w-xs" />
        <p className="text-caption text-muted-foreground">{t.settings.automaticLimit}</p>
      </div>
    );
  }

  return (
    <Panel aria-labelledby={titleId} className="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 pt-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id={titleId} className="font-sans text-[0.9375rem] font-semibold">
            {t.settings.automatic}
          </h2>
          <p className="text-sm text-muted-foreground">{t.settings.automaticHint}</p>
        </div>
        <Switch checked={snapshot.settings.automatic} onChange={(automatic) => void api.saveSettings({ automatic })} labelledBy={titleId} />
      </div>
      <div className="flex flex-col gap-3 px-5 pt-3 pb-4">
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
    </Panel>
  );
}

/** How long "Simular reunião" lasts. */
const PRETEND_MEETING_MS = 8000;

/** What the app does by itself with the task the person is on. */
function CurrentTaskPanel(): ReactNode {
  const { api, snapshot, features, setFocusNotice } = useApp();
  const settings = snapshot.settings;
  const [day, setDay] = useState(settings.workday);
  const ids = { branch: useId(), notes: useId(), workday: useId(), meetings: useId(), sound: useId() };
  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);
  /** The prototype pretends the person checked out the branch of a card still to do. */
  async function pretendSwitch(): Promise<void> {
    const next = snapshot.tasks.find((task) => task.stage === 'todo' && task.card && task.id !== snapshot.focus?.taskId);
    if (!next) return;
    const left = snapshot.focus?.taskId;
    await api.focusTask(next.id, 'branch');
    setFocusNotice({ kind: 'switched', taskId: next.id, ...(left ? { leftId: left } : {}) });
  }
  /** The prototype pretends a meeting: it begins now (the corner asks where the person stopped), and is over a few seconds later. */
  function pretendMeeting(): void {
    const on = snapshot.focus?.taskId;
    if (on) setFocusNotice({ kind: 'stopped', taskId: on, for: 'meeting', meeting: PRETEND_MEETING });
    window.setTimeout(() => {
      const after = api.getSnapshot();
      const still = after.focus && after.tasks.find((task) => task.id === after.focus?.taskId && task.stage !== 'done');
      // One notice arrived while the pretend meeting was on.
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
      <Row title={t.settings.pauseShortcut} hint={t.settings.pauseShortcutHint}>
        <Shortcut name={t.settings.pauseShortcut} keys={settings.pauseShortcut} onChange={(pauseShortcut) => save({ pauseShortcut })} />
      </Row>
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
    </Panel>
  );
}

/** The second brain: whether it learns by itself, and whether from other people's messages too. */
function BrainPanel(): ReactNode {
  const { api, snapshot, features } = useApp();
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

/** What one model of the local AI is: there or not, from where, and how its last "Testar" went. */
function localAiStatus(model: LocalAiModel): string {
  if (model.model?.from === 'variable') return t.settings.localAiFromVariable(model.model.name);
  if (model.model) return t.settings.localAiReady(model.model.name, sizeLabel(model.model.bytes));
  if (model.badVariable) return t.settings.localAiBadVariable(model.badVariable);
  return t.settings.localAiMissing;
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

/** What came of "Escolher arquivos", in a few lines. */
function choiceLines(choice: LocalAiChoice): string[] {
  const lines: string[] = [];
  if (choice.kept.length > 0) lines.push(t.settings.localAiChosen.kept(choice.kept));
  for (const missing of choice.incomplete) lines.push(t.settings.localAiChosen.incomplete(missing.model, missing.missing, missing.of));
  if (choice.unknown.length > 0) lines.push(t.settings.localAiChosen.unknown(choice.unknown));
  if (choice.noSpace) lines.push(t.settings.localAiChosen.noSpace(sizeLabel(choice.noSpace.needed), sizeLabel(choice.noSpace.free)));
  return lines.length > 0 ? lines : [t.settings.localAiChosen.nothing];
}

/**
 * The local AI: its models, bringing their files in, and "Testar". Shown
 * even without Copilot: the voice works without it.
 */
function LocalAiPanel(): ReactNode {
  const { api, snapshot, features, now } = useApp();
  const ids = { search: useId(), gardener: useId(), voice: useId(), how: useId() };
  const localAi = snapshot.localAi;
  if (!localAi) return null;
  const settings = snapshot.settings;
  const checking = localAi.checking;
  const busy = checking !== undefined || localAi.testing === true;
  const anyModel = Boolean(localAi.search.model || localAi.gardener.model || localAi.voice.model);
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
              <p className="mt-1 text-sm">{localAiStatus(model)}</p>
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
              {model.model?.from === 'chosen' && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void api.removeLocalAi(purpose)}>
                  {t.settings.localAiRemove(model.model.name)}
                </Button>
              )}
              <Switch
                checked={Boolean(model.model) && settings.localAi[purpose]}
                disabled={!model.model}
                onChange={(on) => void api.saveSettings({ localAi: { ...settings.localAi, [purpose]: on } })}
                labelledBy={ids[purpose]}
              />
            </div>
          </div>
        );
      })}
      <div className="space-y-3 px-5 py-4">
        <h3 id={ids.how} className="font-sans text-[0.9375rem] font-semibold">
          {t.settings.localAiHow}
        </h3>
        <ol aria-labelledby={ids.how} className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          {t.settings.localAiSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={busy} onClick={() => void api.chooseLocalAiFiles()}>
            {t.settings.localAiChoose}
          </Button>
          <Button disabled={busy || !anyModel} onClick={() => void api.testLocalAi()}>
            {t.settings.localAiTest}
          </Button>
          {api.pretendLocalAiRound && snapshot.isSampleData ? (
            <Button disabled={busy || !localAi.gardener.model} onClick={() => void api.pretendLocalAiRound?.()}>
              {t.settings.pretendLocalAiRound}
            </Button>
          ) : null}
          <a href={LOCAL_AI_FILES_PAGE} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            {t.settings.localAiPage}
          </a>
        </div>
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

/** The Conversa: its questions read aloud, and an answer sent by itself when the person stops talking. */
function ConversationPanel(): ReactNode {
  const { api, snapshot } = useApp();
  const ids = { read: useId(), send: useId() };
  const settings = snapshot.settings;
  const save = (patch: Partial<Settings['conversation']>): void => void api.saveSettings({ conversation: { ...settings.conversation, ...patch } });
  const s = t.conversation.settings;
  return (
    <Panel aria-labelledby="conversation-settings-title" className="max-w-3xl divide-y divide-border">
      <header className="px-5 pt-4 pb-3">
        <h2 id="conversation-settings-title" className="font-heading text-base font-semibold">
          {s.title}
        </h2>
        <p className="text-sm text-muted-foreground">{s.hint}</p>
      </header>
      <Row title={s.readAloud} hint={s.readAloudHint} titleId={ids.read}>
        <Switch checked={settings.conversation.readAloud} onChange={(readAloud) => save({ readAloud })} labelledBy={ids.read} />
      </Row>
      <Row title={s.sendAlone} hint={s.sendAloneHint} titleId={ids.send}>
        <Switch checked={settings.conversation.sendAlone} onChange={(sendAlone) => save({ sendAlone })} labelledBy={ids.send} />
      </Row>
    </Panel>
  );
}

function GeneralSettings(): ReactNode {
  const { api, snapshot, features } = useApp();
  const [theme, setTheme] = useThemeChoice();
  const settings = snapshot.settings;
  const [folder, setFolder] = useState(settings.tasksFolder);
  const startupId = useId();
  const limitId = useId();
  const folderId = useId();

  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);

  return (
    <>
      <AutomaticPanel />
      <CurrentTaskPanel />
      <BrainPanel />
      <LocalAiPanel />
      <ConversationPanel />
      <VoiceTestCard />
      <CaptureTestCard />
      <Panel className="max-w-3xl divide-y divide-border">
        <Row title={t.settings.appearance} hint={t.settings.themeHint}>
          <Segmented label={t.settings.appearance} value={theme} options={THEMES} onChange={setTheme} />
        </Row>

        <Row title={t.settings.capture} hint={t.settings.captureHint}>
          <Shortcut name={t.settings.capture} keys={settings.captureShortcut} onChange={(captureShortcut) => save({ captureShortcut })} />
        </Row>

        <Row title={t.settings.pick} hint={t.settings.pickHint}>
          <Shortcut name={t.settings.pick} keys={settings.pickShortcut} onChange={(pickShortcut) => save({ pickShortcut })} />
        </Row>

        <Row title={t.settings.startup} hint={t.settings.startupHint} titleId={startupId}>
          <Switch
            checked={settings.startWithSystem}
            onChange={(startWithSystem) => save({ startWithSystem })}
            labelledBy={startupId}
          />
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

        {features.branches ? (
          <Row title={t.settings.folder} hint={t.settings.folderHint} titleId={folderId}>
            <TextInput
              id="tasks-folder"
              aria-labelledby={folderId}
              className="w-64 font-mono text-caption"
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              onBlur={() => folder !== settings.tasksFolder && save({ tasksFolder: folder })}
            />
          </Row>
        ) : null}
      </Panel>

      <Panel className="flex max-w-3xl flex-col gap-1 p-5">
        <h2 className="text-base font-semibold">{t.settings.about}</h2>
        <p className="text-muted-foreground">
          {t.appName} · {t.settings.version(__APP_VERSION__)}
        </p>
        <p className="text-muted-foreground">{snapshot.isSampleData ? t.settings.prototype : t.local.about}</p>
      </Panel>
    </>
  );
}
