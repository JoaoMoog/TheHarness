import { Minus, Monitor, Moon, Plus, Sun } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { Settings } from '@shared/domain';
import { CaptureTestCard } from '@/components/capture-test';
import { Panel, ScreenHeader, Segmented, Switch, TextInput } from '@/components/ui';
import { useApp } from '@/lib/app';
import { useThemeChoice } from '@/lib/theme';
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
        <p className="text-sm text-muted">{hint}</p>
      </div>
      {children}
    </div>
  );
}

const THEMES: ReadonlyArray<{ value: ThemeChoice; label: string; icon: ReactNode }> = [
  { value: 'system', label: t.settings.theme.system, icon: <Monitor aria-hidden className="size-4" /> },
  { value: 'light', label: t.settings.theme.light, icon: <Sun aria-hidden className="size-4" /> },
  { value: 'dark', label: t.settings.theme.dark, icon: <Moon aria-hidden className="size-4" /> },
];

const STEPPER =
  'grid size-9 place-items-center rounded-[10px] border border-line-strong bg-surface hover:bg-surface-2 disabled:opacity-50';

export function SettingsScreen(): ReactNode {
  const { api, snapshot, capabilities } = useApp();
  const [theme, setTheme] = useThemeChoice();
  const settings = snapshot.settings;
  const [folder, setFolder] = useState(settings.tasksFolder);
  const startupId = useId();
  const limitId = useId();
  const folderId = useId();

  const save = (patch: Partial<Settings>): void => void api.saveSettings(patch);

  return (
    <>
      <ScreenHeader title={t.settings.title} />
      <CaptureTestCard />
      <Panel className="max-w-3xl divide-y divide-line">
        <Row title={t.settings.appearance} hint={t.settings.themeHint}>
          <Segmented label={t.settings.appearance} value={theme} options={THEMES} onChange={setTheme} />
        </Row>

        <Row title={t.settings.capture} hint={t.settings.captureHint}>
          <kbd className="rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 font-sans text-sm font-medium">
            {settings.captureShortcut}
          </kbd>
        </Row>

        <Row title={t.settings.pick} hint={t.settings.pickHint}>
          <kbd className="rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 font-sans text-sm font-medium">
            {settings.pickShortcut}
          </kbd>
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

        {capabilities.code ? (
          <Row title={t.settings.folder} hint={t.settings.folderHint} titleId={folderId}>
            <TextInput
              id="tasks-folder"
              aria-labelledby={folderId}
              className="w-64 font-mono text-[0.8125rem]"
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              onBlur={() => folder !== settings.tasksFolder && save({ tasksFolder: folder })}
            />
          </Row>
        ) : null}
      </Panel>

      <Panel className="flex max-w-3xl flex-col gap-1 p-5">
        <h2 className="text-base font-semibold">{t.settings.about}</h2>
        <p className="text-muted">
          {t.appName} · {t.settings.version(__APP_VERSION__)}
        </p>
        <p className="text-muted">{snapshot.isSampleData ? t.settings.prototype : t.local.about}</p>
      </Panel>
    </>
  );
}
