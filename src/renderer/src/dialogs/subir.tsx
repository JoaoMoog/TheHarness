import { Rocket, ShieldCheck, Siren } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { allChecksPassed, promotionChecks } from '@shared/domain/tasks/checks';
import { doneGateOf } from '@shared/domain/quality/rules';
import { branchChoices, isEmergency, lastChosenStage, pipelineFor } from '@shared/domain/delivery/release-desk';
import type { PipelinePick } from '@shared/domain/delivery/release-desk';
import { scheduleCandidates } from '@shared/domain/delivery/schedule-slots';
import type { ScheduleTarget } from '@shared/domain/delivery/schedule-slots';
import { dayAndTime, toDateTimeInputValue } from '@shared/presentation/format/dates';
import { Button, CancelButton, Modal, Segmented, Select, TextInput, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { DbPackageButtons } from '@/components/db-package';
import { PipelinePicker, picksEmpty } from '@/components/release-desk';
import { WhenGrid } from '@/components/schedule-grid';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { PromoteForm, useBlockingNoticeOrNone } from './delivery';
import type { NoticeChoice, When } from './delivery';

/**
 * O "Subir" da Gestão de release (18/12, plano aprovado pelo João): um modal
 * só, para homologação e produção. Para onde, a branch e o card, a pipeline
 * e as etapas, o que os agentes conferem e, em produção, o horário (das
 * 18 h em diante; antes disso, emergencial com motivo).
 *
 * Homologação de uma tarefa usa o formulário de sempre (conferências, aviso
 * do time, ensaio da junção, fila); uma branch solta roda só a pipeline.
 * Produção segue para o "Agendar Subida" (pré-mortem e passo a passo).
 */

const a = t.agendar;
const OTHER = 'other';

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }): ReactNode {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className="grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export function SubirDialog({ target: presetTarget = 'hml', taskId: presetTask, taskIds: presetTasks }: { target?: ScheduleTarget; taskId?: string; taskIds?: string[] }): ReactNode {
  const { api, snapshot, systemId, now, close, open, notify } = useApp();
  const [target, setTarget] = useState<ScheduleTarget>(presetTarget);
  const [picks, setPicks] = useState<PipelinePick[]>([]);
  // Homologação: uma branch (de uma tarefa, ou solta).
  const choices = useMemo(() => branchChoices(snapshot.tasks, systemId), [snapshot.tasks, systemId]);
  const [choice, setChoice] = useState<string>(() => (presetTask ? `task:${presetTask}` : (choices[0]?.key ?? OTHER)));
  const [otherRepo, setOtherRepo] = useState(() => snapshot.repositories[0]?.id ?? '');
  const [otherBranch, setOtherBranch] = useState('');
  const [when, setWhen] = useState<When>('now');
  const [dateTime, setDateTime] = useState(() => toDateTimeInputValue(now));
  const [noticeChoice, setNoticeChoice] = useState<NoticeChoice>({ override: false, reason: '' });
  // Produção: várias tarefas com de acordo, e um horário.
  const candidates = useMemo(() => scheduleCandidates(snapshot, 'prod', systemId), [snapshot, systemId]);
  const [chosen, setChosen] = useState<string[]>(() => presetTasks ?? []);
  const [picked, setPicked] = useState<string | null>(null);
  const [emergency, setEmergency] = useState('');
  const [busy, setBusy] = useState(false);

  const picking = choices.find((each) => each.key === choice);
  const task = target === 'hml' && picking?.task ? snapshot.tasks.find((each) => each.id === picking.task!.id) : undefined;
  const notice = useBlockingNoticeOrNone(task, 'hml', when === 'later' ? new Date(dateTime) : now);
  const repositoryIds =
    target === 'hml'
      ? picking
        ? picking.repositoryIds
        : otherRepo
          ? [otherRepo]
          : []
      : [...new Set(snapshot.tasks.filter((each) => chosen.includes(each.id)).flatMap((each) => each.repositories.map((entry) => entry.repositoryId)))];
  const noPicks = picksEmpty(picks, snapshot.pipelines);

  const changeTarget = (next: ScheduleTarget): void => {
    setTarget(next);
    setPicks([]);
  };

  // O que o botão de baixo faz e se pode.
  const urgent = target === 'prod' && picked !== null && isEmergency(picked);
  let ready = false;
  if (target === 'hml' && task) ready = allChecksPassed(promotionChecks(task, 'hml', doneGateOf(snapshot, task))) && !(notice && !(noticeChoice.override && noticeChoice.reason.trim())) && !noPicks;
  else if (target === 'hml') ready = Boolean(otherRepo && otherBranch.trim()) && !noPicks;
  else ready = chosen.length > 0 && picked !== null && new Date(picked).getTime() > now.getTime() && (!urgent || Boolean(emergency.trim())) && !noPicks;

  async function runLoose(): Promise<void> {
    const pipeline = pipelineFor(snapshot.pipelines, otherRepo, picks);
    if (!pipeline) return notify(a.pipeline.none);
    const pick = picks.find((each) => each.pipelineId === pipeline.id);
    const last = pick ? lastChosenStage(pipeline, pick) : pipeline.stages.find((stage) => stage.environment === 'hml');
    if (!last) return notify(a.pipeline.empty);
    setBusy(true);
    try {
      await api.runPipeline({ pipelineId: pipeline.id, branch: otherBranch.trim(), upToStageId: last.id, ...(pick ? { skipStageIds: pick.skipStageIds } : {}) });
      notify(a.started.free(otherBranch.trim()));
      close();
    } catch {
      notify(a.started.failed);
    } finally {
      setBusy(false);
    }
  }

  const footer = (
    <>
      <CancelButton />
      {target === 'hml' && task ? (
        <Button variant="primary" type="submit" form="promote-form" disabled={!ready} data-testid="subir-go">
          {when === 'queue' ? t.subidas.queue.join : when === 'later' ? t.promote.confirmLater : t.promote.confirmNow}
        </Button>
      ) : target === 'hml' ? (
        <Button variant="primary" busy={busy} disabled={!ready} onClick={() => void runLoose()} data-testid="subir-go">
          {a.go.free}
        </Button>
      ) : (
        <Button
          variant="primary"
          disabled={!ready}
          data-testid="subir-go"
          onClick={() => picked && open({ kind: 'schedule-release', taskIds: chosen, scheduledFor: picked, ...(picks.length ? { pipelines: picks } : {}), ...(urgent ? { emergency: emergency.trim() } : {}) })}
          className={cx(urgent && 'border-destructive bg-destructive text-background hover:bg-destructive/85')}
        >
          {urgent ? a.emergency.badge : chosen.length > 0 ? a.scheduleCount(chosen.length) : a.schedule}
        </Button>
      )}
    </>
  );

  return (
    <Modal title={target === 'hml' ? t.promote.title(t.environment.hml) : t.promote.title(t.environment.prod)} kind="release" onClose={close} width="xl" footer={footer}>
      <div className="flex flex-col gap-5" data-subir={target}>
        <Step n={1} title={a.steps.target}>
          <Segmented<ScheduleTarget>
            label={a.steps.target}
            value={target}
            onChange={changeTarget}
            options={[
              { value: 'hml', label: a.targets.hml, icon: <ShieldCheck aria-hidden /> },
              { value: 'prod', label: a.targets.prod, icon: <Rocket aria-hidden /> },
            ]}
          />
          <p className="text-caption text-muted-foreground">{a.targetHint[target]}</p>
        </Step>

        <Step n={2} title={a.steps.what}>
          {target === 'hml' ? (
            <div className="flex flex-col gap-2">
              <Select aria-label={a.steps.what} value={choice} onChange={(event) => setChoice(event.target.value)} data-testid="subir-branch">
                {choices.map((each) => (
                  <option key={each.key} value={each.key}>
                    {each.task?.cardId !== undefined ? `#${each.task.cardId} · ` : ''}
                    {each.task?.title} · {each.branch}
                  </option>
                ))}
                <option value={OTHER}>{a.branch.other}</option>
              </Select>
              {choice === OTHER ? (
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                  <Select aria-label={a.branch.repository} value={otherRepo} onChange={(event) => setOtherRepo(event.target.value)}>
                    {snapshot.repositories.map((repository) => (
                      <option key={repository.id} value={repository.id}>
                        {repository.name}
                      </option>
                    ))}
                  </Select>
                  <TextInput aria-label={a.branch.other} placeholder={a.branch.placeholder} value={otherBranch} onChange={(event) => setOtherBranch(event.target.value)} className="font-mono text-caption" />
                  <p className="text-caption text-muted-foreground sm:col-span-2">{a.branch.otherHint}</p>
                </div>
              ) : null}
            </div>
          ) : candidates.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">{a.none.prod}</p>
          ) : (
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" data-schedule-candidates>
              {candidates.map(({ task: each, blocked }) => {
                const on = chosen.includes(each.id);
                return (
                  <li key={each.id}>
                    <label data-schedule-task={each.id} className={cx('flex items-center gap-2.5 rounded-md border px-3 py-1.5 text-sm', blocked ? 'border-transparent bg-muted/40' : 'cursor-pointer border-border hover:border-border-strong', on && 'border-primary bg-primary/5')}>
                      <Checkbox checked={on} disabled={Boolean(blocked)} onCheckedChange={(value) => setChosen(value === true ? [...chosen, each.id] : chosen.filter((id) => id !== each.id))} aria-label={each.title} />
                      <span className={cx('min-w-0 flex-1 truncate font-medium', blocked && 'text-muted-foreground')}>{each.title}</span>
                      {each.cardId !== undefined ? <span className="shrink-0 text-caption text-muted-foreground">#{each.cardId}</span> : null}
                      {blocked ? <span className="shrink-0 text-caption text-muted-foreground">{a.notReady[blocked]}</span> : null}
                      {blocked === 'needs-consent' ? (
                        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'consent', taskId: each.id })}>
                          {a.consent}
                        </Button>
                      ) : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </Step>

        <Step n={3} title={a.steps.pipeline}>
          <PipelinePicker repositoryIds={repositoryIds} target={target} picks={picks} onPicks={setPicks} />
        </Step>

        {target === 'hml' ? (
          <Step n={4} title={a.steps.agents}>
            {task ? (
              <>
                <p className="text-caption text-muted-foreground">{a.agents.intro}</p>
                <PromoteForm task={task} environment="hml" when={when} onWhen={setWhen} dateTime={dateTime} setDateTime={setDateTime} choice={noticeChoice} onChoice={setNoticeChoice} pipelines={picks} compact />
                <DbPackageButtons environment="hml" taskIds={[task.id]} quiet className="rounded-md border border-border p-3" />
              </>
            ) : (
              <p className="text-caption text-muted-foreground">{a.agents.free}</p>
            )}
          </Step>
        ) : (
          <Step n={4} title={a.steps.when}>
            <WhenGrid target="prod" chosen={chosen} picked={picked} onPick={setPicked} />
            {urgent ? (
              <div className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive-soft px-3 py-2.5" data-emergency>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
                  <Siren aria-hidden className="size-4" />
                  {a.emergency.badge}
                </p>
                <p className="text-caption text-foreground">{a.emergency.hint}</p>
                <label className="flex flex-col gap-1 text-caption font-medium">
                  {a.emergency.reason}
                  <TextInput value={emergency} onChange={(event) => setEmergency(event.target.value)} data-testid="emergency-reason" />
                </label>
              </div>
            ) : picked ? (
              <p className="text-caption text-muted-foreground">{dayAndTime(picked, now)}</p>
            ) : null}
          </Step>
        )}
      </div>
    </Modal>
  );
}
