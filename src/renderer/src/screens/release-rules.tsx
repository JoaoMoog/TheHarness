import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ReleaseFreeze, ReleaseSchedulerSettings } from '@shared/domain/model';
import { dayInZone, nationalHolidays } from '@shared/domain/delivery/freeze';
import { Button, Disclosure, Panel, Select, Switch, TextInput } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const brazilian = (day: string): string => day.split('-').reverse().join('/');

/**
 * As regras de produção, em Ajustes: os dias congelados e o agendador no
 * Azure DevOps que sobe a Subida agendada sem o app.
 */
export function ReleaseRulesPanel(): ReactNode {
  const { api, snapshot, now } = useApp();
  const r = t.release.rules;
  const freeze = snapshot.settings.releaseFreeze;
  const scheduler = snapshot.settings.releaseScheduler;
  const ids = { enabled: useId(), monthEnd: useId(), date: useId(), project: useId(), pool: useId(), wait: useId() };
  const [newDate, setNewDate] = useState('');
  const [pool, setPool] = useState(scheduler.pool);
  const [wait, setWait] = useState(String(scheduler.mergeWaitMinutes));
  const year = Number(dayInZone(now).slice(0, 4));

  const saveFreeze = (patch: Partial<ReleaseFreeze>): void => void api.saveSettings({ releaseFreeze: { ...freeze, ...patch } });
  const saveScheduler = (patch: Partial<ReleaseSchedulerSettings>): void => void api.saveSettings({ releaseScheduler: { ...scheduler, ...patch } });
  const addDates = (days: string[]): void => saveFreeze({ dates: [...new Set([...freeze.dates, ...days])].sort() });
  const upcoming = freeze.dates.filter((day) => day >= dayInZone(now));

  return (
    <Panel aria-labelledby="release-rules-title" className="max-w-3xl divide-y divide-border">
      <header className="px-5 pt-4 pb-3">
        <h2 id="release-rules-title" className="font-heading text-base font-semibold">
          {r.title}
        </h2>
        <p className="text-sm text-muted-foreground">{r.hint}</p>
      </header>

      <section aria-labelledby="release-freeze-title" className="flex flex-col gap-4 px-5 py-4">
        <div>
          <h3 id="release-freeze-title" className="font-sans text-[0.9375rem] font-semibold">
            {r.freezeTitle}
          </h3>
          <p className="text-sm text-muted-foreground">{r.freezeHint}</p>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{r.weekdays}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {t.release.weekdaysShort.map((label, day) => {
              const id = `freeze-weekday-${day}`;
              return (
                <label key={day} htmlFor={id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={id}
                    aria-label={t.release.weekdays[day]}
                    checked={freeze.weekdays.includes(day)}
                    onCheckedChange={(on) => saveFreeze({ weekdays: on === true ? [...freeze.weekdays, day].sort() : freeze.weekdays.filter((each) => each !== day) })}
                  />
                  {label}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.monthEnd} className="text-sm font-medium">
            {r.monthEnd}
          </label>
          <TextInput
            id={ids.monthEnd}
            type="number"
            min={0}
            max={10}
            className="max-w-24"
            value={freeze.monthEndDays}
            onChange={(event) => {
              const days = Number(event.target.value);
              if (Number.isInteger(days) && days >= 0 && days <= 10) saveFreeze({ monthEndDays: days });
            }}
          />
          <p className="text-caption text-muted-foreground">{r.monthEndHint}</p>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.date} className="text-sm font-medium">
            {r.dates}
          </label>
          <p className="text-caption text-muted-foreground">{r.datesHint}</p>
          <div className="flex flex-wrap items-center gap-2">
            <TextInput id={ids.date} type="date" className="max-w-48" value={newDate} onChange={(event) => setNewDate(event.target.value)} />
            <Button
              size="sm"
              variant="secondary"
              disabled={!/^\d{4}-\d{2}-\d{2}$/.test(newDate)}
              onClick={() => {
                addDates([newDate]);
                setNewDate('');
              }}
            >
              {r.addDate}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => addDates(nationalHolidays(year))}>
              {r.holidays(year)}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => addDates(nationalHolidays(year + 1))}>
              {r.holidays(year + 1)}
            </Button>
          </div>
          {upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">{r.noDates}</p>
          ) : (
            <ul aria-label={r.dates} className="flex flex-wrap gap-2">
              {upcoming.map((day) => (
                <li key={day} className="flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-sm">
                  {brazilian(day)}
                  <button
                    type="button"
                    className="cursor-pointer rounded-sm px-1 text-muted-foreground hover:text-foreground"
                    aria-label={r.removeDate(brazilian(day))}
                    onClick={() => saveFreeze({ dates: freeze.dates.filter((each) => each !== day) })}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby={ids.enabled} className="flex flex-col gap-4 px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <h3 id={ids.enabled} className="font-sans text-[0.9375rem] font-semibold">
              {r.schedulerTitle}
            </h3>
            <p className="text-sm text-muted-foreground">{r.schedulerHint}</p>
          </div>
          <Switch checked={scheduler.enabled} onChange={(enabled) => saveScheduler({ enabled })} labelledBy={ids.enabled} />
        </div>
        {scheduler.enabled ? (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={ids.project} className="text-sm font-medium">
                {r.project}
              </label>
              <Select id={ids.project} wrapperClassName="max-w-80" value={scheduler.project} onChange={(event) => saveScheduler({ project: event.target.value })}>
                <option value="">{r.projectHint}</option>
                {snapshot.azureProjects.map((project) => (
                  <option key={project.name} value={project.name}>
                    {project.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap gap-6">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={ids.pool} className="text-sm font-medium">
                  {r.pool}
                </label>
                <TextInput id={ids.pool} className="max-w-64" value={pool} placeholder="ubuntu-latest" onChange={(event) => setPool(event.target.value)} onBlur={() => saveScheduler({ pool: pool.trim() })} />
                <p className="max-w-64 text-caption text-muted-foreground">{r.poolHint}</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={ids.wait} className="text-sm font-medium">
                  {r.mergeWait}
                </label>
                <TextInput
                  id={ids.wait}
                  type="number"
                  min={5}
                  max={600}
                  className="max-w-24"
                  value={wait}
                  onChange={(event) => setWait(event.target.value)}
                  onBlur={() => {
                    const minutes = Number(wait);
                    if (Number.isInteger(minutes) && minutes >= 5 && minutes <= 600) saveScheduler({ mergeWaitMinutes: minutes });
                    else setWait(String(scheduler.mergeWaitMinutes));
                  }}
                />
                <p className="max-w-64 text-caption text-muted-foreground">{r.mergeWaitHint}</p>
              </div>
            </div>
            <Disclosure summary={r.needs}>
              <ul className="flex list-disc flex-col gap-1 pt-2 pl-5 text-muted-foreground">
                {r.needsList.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </Disclosure>
          </>
        ) : null}
      </section>
    </Panel>
  );
}
