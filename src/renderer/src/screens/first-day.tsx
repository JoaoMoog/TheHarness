import { ArrowUpRight, Copy, Download, GraduationCap, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { firstDayMarkdown } from '@shared/domain/brain/first-day';
import type { FirstDayGuide } from '@shared/domain/brain/first-day';
import { timeAgo } from '@shared/presentation/format/dates';
import { Avatar, Button, Code, Modal, Panel, PanelHeader, Pill, Select, Tag, TextInput } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { useApp, useCloseOnNavigation } from '@/lib/app';
import { downloadFile } from '@/lib/download';
import { t } from '@/textos';

const f = t.parallel.firstDay;
const c = t.parallel.common;

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Uma seção do guia: um título e uma lista. Some quando não há nada. */
function Section({ id, title, items }: { id: string; title: string; items: readonly ReactNode[] }): ReactNode {
  if (items.length === 0) return null;
  return (
    <Panel aria-labelledby={id}>
      <PanelHeader id={id} title={title} />
      <ul className="flex flex-col gap-2 px-5 pb-5">
        {items.map((item, index) => (
          <li key={index} className="flex gap-2">
            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function GuideView({ guide }: { guide: FirstDayGuide }): ReactNode {
  const { now } = useApp();
  const [first, ...others] = guide.firstTasks;
  const empty = guide.howTo.length + guide.where.length + guide.rules.length + guide.careful.length + guide.whoNotes.length + guide.people.length === 0;
  return (
    <div className="flex flex-col gap-6">
      <Panel aria-labelledby="first-day-welcome" className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="first-day-welcome" className="font-heading text-base font-semibold">
            {guide.newcomer ? `${f.welcome}, ${guide.newcomer}` : f.welcome}
          </h2>
          <Pill tone={guide.by === 'ai' ? 'info' : 'neutral'} icon={guide.by === 'ai' ? <Sparkles aria-hidden className="size-3.5" /> : undefined}>
            {guide.by === 'ai' ? c.byAi : c.byRules}
          </Pill>
          <span className="text-caption text-muted-foreground">{timeAgo(guide.at, now)}</span>
        </div>
        {guide.welcome ? <p className="mt-2 max-w-prose">{guide.welcome}</p> : null}
        {guide.steps ? (
          <ol className="mt-4 flex max-w-prose list-none flex-col gap-2" aria-label={f.steps}>
            {guide.steps.map((step, index) => (
              <li key={index} className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-caption font-semibold text-accent-foreground">{index + 1}</span>
                <span className="min-w-0 pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {empty ? <p className="mt-3 text-sm text-muted-foreground">{f.nothing}</p> : null}
      </Panel>

      <Panel aria-labelledby="first-day-task">
        <PanelHeader id="first-day-task" title={f.firstTask} />
        {first ? (
          <div className="flex flex-col gap-3 px-5 pb-5">
            <a href={first.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-base font-semibold hover:underline" data-first-task={first.cardId}>
              <span className="text-muted-foreground">#{first.cardId}</span> {first.title}
              <ArrowUpRight aria-hidden className="size-4 text-muted-foreground" />
            </a>
            <p className="text-sm text-muted-foreground">{f.taskWhy[first.why] ?? first.why}</p>
            {others.length > 0 ? (
              <div className="flex flex-col gap-1">
                <h3 className="text-caption text-muted-foreground">{f.otherTasks}</h3>
                <ul className="flex flex-col gap-1">
                  {others.map((task) => (
                    <li key={task.cardId}>
                      <a href={task.url} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">
                        #{task.cardId} {task.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="px-5 pb-5 text-muted-foreground">{f.noTask}</p>
        )}
      </Panel>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Section
            id="first-day-repos"
            title={f.repositories}
            items={guide.repositories.map((repository) => (
              <>
                <span className="font-medium">{repository.name}</span> <Code className="text-muted-foreground">{f.branch(repository.branch)}</Code>
              </>
            ))}
          />
          <Section id="first-day-howto" title={f.howTo} items={guide.howTo} />
          <Section
            id="first-day-where"
            title={f.where}
            items={guide.where.map((each) => (
              <>
                {each.text}{' '}
                {each.paths.map((path) => (
                  <Tag key={path}>{path}</Tag>
                ))}
              </>
            ))}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Section id="first-day-rules" title={f.rules} items={guide.rules} />
          <Section id="first-day-careful" title={f.careful} items={guide.careful} />
          <Section
            id="first-day-who"
            title={f.who}
            items={[
              ...guide.whoNotes,
              ...guide.people.map((person) => (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <Avatar name={person.name} size="sm" />
                  <span className="font-medium">{person.name}</span>
                  <span className="text-caption text-muted-foreground">{f.areasOf(person.areas)}</span>
                </span>
              )),
            ]}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Inteligência › Cérebro › Primeiro dia: o guia de quem chega no time, montado a partir
 * do Cérebro e do que o time mexeu, para copiar ou baixar e mandar à pessoa.
 */
export function FirstDayDialog(): ReactNode {
  const { api, snapshot, notify, close } = useApp();
  useCloseOnNavigation();
  const guide = snapshot.firstDay;
  const systemId = useId();
  const nameId = useId();
  const [system, setSystem] = useState(guide?.systemId ?? snapshot.systems[0]?.id ?? '');
  const [newcomer, setNewcomer] = useState(guide?.newcomer ?? '');
  const [busy, setBusy] = useState(false);
  const systemName = (id: string): string => snapshot.systems.find((each) => each.id === id)?.name ?? '';
  const markdown = (shown: FirstDayGuide): string => firstDayMarkdown(shown, systemName(shown.systemId), { ...f, title: f.titleFor, whyOf: (why) => f.taskWhy[why] ?? why });
  const make = async (): Promise<void> => {
    if (!system) return;
    setBusy(true);
    try {
      await api.makeFirstDay({ systemId: system, ...(newcomer.trim() ? { newcomer: newcomer.trim() } : {}) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={f.title}
      onClose={close}
      width="xl"
      footer={
        guide ? (
          <>
            <Button icon={<Copy aria-hidden className="size-4" />} onClick={() => void copyText(markdown(guide)).then((ok) => notify(ok ? c.copied : c.offline))}>
              {f.copy}
            </Button>
            <Button icon={<Download aria-hidden className="size-4" />} onClick={() => downloadFile(`primeiro-dia-${guide.systemId}.md`, [markdown(guide)], 'text/markdown;charset=utf-8')}>
              {c.download}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-5">
      <p className="flex items-start gap-1 text-sm text-muted-foreground">
        <span>{f.intro}</span>
        <HelpTip topic="firstDay" />
      </p>
      <Panel className="flex flex-wrap items-end gap-4 p-5" aria-labelledby="first-day-form">
        <h2 id="first-day-form" className="sr-only">
          {f.make}
        </h2>
        <div className="flex min-w-48 flex-col gap-1.5">
          <label htmlFor={systemId} className="text-sm font-medium">
            {f.system}
          </label>
          <Select id={systemId} value={system} onChange={(event) => setSystem(event.target.value)}>
            {snapshot.systems.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-48 flex-1 basis-56 flex-col gap-1.5">
          <label htmlFor={nameId} className="text-sm font-medium">
            {f.newcomer}
          </label>
          <TextInput id={nameId} value={newcomer} onChange={(event) => setNewcomer(event.target.value)} aria-describedby={`${nameId}-hint`} />
          <p id={`${nameId}-hint`} className="text-caption text-muted-foreground">
            {f.newcomerHint}
          </p>
        </div>
        <Button variant="primary" busy={busy} disabled={!system} icon={<GraduationCap aria-hidden className="size-4" />} onClick={() => void make()} className="mb-6">
          {guide ? f.again : f.make}
        </Button>
      </Panel>
      {busy && !guide ? (
        <p className="text-muted-foreground" role="status">
          {f.making}
        </p>
      ) : null}
      {guide ? <GuideView guide={guide} /> : busy ? null : <p className="rounded-lg border border-dashed border-border px-5 py-8 text-center text-muted-foreground">{f.empty}</p>}
      </div>
    </Modal>
  );
}
