import { CircleAlert, Link2, Rocket, ShieldCheck, Siren, SquareKanban } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { allChecksPassed, promotionChecks } from '@shared/domain/tasks/checks';
import { doneGateOf } from '@shared/domain/quality/rules';
import { branchOptions, isEmergency, lastChosenStage, linkOfBranch, pipelineFor } from '@shared/domain/delivery/release-desk';
import type { BranchLink, PipelinePick } from '@shared/domain/delivery/release-desk';
import { scheduleCandidates } from '@shared/domain/delivery/schedule-slots';
import type { ScheduleTarget } from '@shared/domain/delivery/schedule-slots';
import { dayAndTime, toDateTimeInputValue } from '@shared/presentation/format/dates';
import { Button, CancelButton, Modal, Segmented, Select, TextInput, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { DbPackageButtons } from '@/components/db-package';
import { PipelinePicker, picksEmpty } from '@/components/release-desk';
import { WhenGrid } from '@/components/schedule-grid';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { taskRoute } from '@shared/contracts/routes';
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

/** A que a branch escolhida está ligada: a tarefa (com o card), só o card, ou nada (aí dá para criar o card). */
function BranchLinkLine({ link, branch }: { link: BranchLink; branch: string }): ReactNode {
  const { open, close } = useApp();
  if (!branch) return <p className="text-caption text-muted-foreground">{a.branch.pickFirst}</p>;
  if (link.kind === 'task') {
    const card = link.task.cardId !== undefined ? t.common.card(link.task.cardId) : a.branch.noCard;
    return (
      <div className="flex flex-col gap-1 rounded-md border border-success/40 bg-success/5 px-3 py-2" data-branch-link="task">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          <Link2 aria-hidden className="size-4 text-success" />
          {a.branch.linkTask(card, link.task.title)}
          <Button size="sm" variant="ghost" onClick={() => { close(); navigate(taskRoute(link.task)); }}>
            {a.branch.openTask}
          </Button>
        </p>
        <p className="text-caption text-muted-foreground">{a.branch.linkTaskHint}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-warning/40 bg-warning-soft px-3 py-2" data-branch-link={link.kind}>
      <p className="flex items-start gap-2 text-sm">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        {link.kind === 'card' ? (link.otherBranch ? a.branch.linkOtherBranch(link.cardId, link.otherBranch) : a.branch.linkCard(link.cardId)) : a.branch.linkNone}
      </p>
      {link.kind === 'none' ? (
        <Button size="sm" variant="secondary" className="self-start" icon={<SquareKanban aria-hidden className="size-4" />} onClick={() => open({ kind: 'spoken-card', text: branch })}>
          {a.branch.createCard}
        </Button>
      ) : null}
    </div>
  );
}

export function SubirDialog({ target: presetTarget = 'hml', taskId: presetTask, taskIds: presetTasks }: { target?: ScheduleTarget; taskId?: string; taskIds?: string[] }): ReactNode {
  const { api, snapshot, systemId, now, close, open, notify } = useApp();
  const [target, setTarget] = useState<ScheduleTarget>(presetTarget);
  const [picks, setPicks] = useState<PipelinePick[]>([]);
  // Homologação: primeiro o repositório, depois a branch dele; a tarefa e o card vêm da branch (pedido do João, 18/12).
  const repositories = useMemo(() => {
    const ofSystem = systemId === null ? snapshot.repositories : snapshot.repositories.filter((repository) => snapshot.systems.find((system) => system.id === systemId)?.repositoryIds?.includes(repository.id) ?? true);
    return ofSystem.length > 0 ? ofSystem : snapshot.repositories;
  }, [snapshot.repositories, snapshot.systems, systemId]);
  const preset = presetTask ? snapshot.tasks.find((each) => each.id === presetTask) : undefined;
  const presetEntry = preset?.repositories.find((entry) => entry.branch);
  const [otherRepo, setOtherRepo] = useState(() => presetEntry?.repositoryId ?? repositories[0]?.id ?? '');
  const [otherBranch, setOtherBranch] = useState(() => presetEntry?.branch ?? '');
  const [remote, setRemote] = useState<{ repositoryId: string; names: string[] } | null>(null);
  useEffect(() => {
    if (!otherRepo) return;
    let live = true;
    setRemote(null);
    api
      .repositoryBranches([otherRepo])
      .then((found) => live && setRemote({ repositoryId: otherRepo, names: found[otherRepo] ?? [] }))
      .catch(() => live && setRemote({ repositoryId: otherRepo, names: [] }));
    return () => {
      live = false;
    };
  }, [api, otherRepo]);
  const repository = snapshot.repositories.find((each) => each.id === otherRepo);
  const loading = remote === null || remote.repositoryId !== otherRepo;
  const options = repository ? branchOptions(snapshot.tasks, repository, loading ? [] : remote.names) : [];
  const link = linkOfBranch(snapshot.tasks, otherRepo, otherBranch);
  const [when, setWhen] = useState<When>('now');
  const [dateTime, setDateTime] = useState(() => toDateTimeInputValue(now));
  const [noticeChoice, setNoticeChoice] = useState<NoticeChoice>({ override: false, reason: '' });
  // Produção: várias tarefas com de acordo, e um horário.
  const candidates = useMemo(() => scheduleCandidates(snapshot, 'prod', systemId), [snapshot, systemId]);
  const [chosen, setChosen] = useState<string[]>(() => presetTasks ?? []);
  const [picked, setPicked] = useState<string | null>(null);
  const [emergency, setEmergency] = useState('');
  const [busy, setBusy] = useState(false);

  const task = target === 'hml' && link.kind === 'task' ? link.task : undefined;
  const notice = useBlockingNoticeOrNone(task, 'hml', when === 'later' ? new Date(dateTime) : now);
  const repositoryIds =
    target === 'hml'
      ? task
        ? task.repositories.filter((entry) => entry.branch).map((entry) => entry.repositoryId)
        : otherRepo && otherBranch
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
            <div className="flex flex-col gap-2" data-subir-what>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <label className="flex flex-col gap-1 text-caption font-medium">
                  {a.branch.repository}
                  <Select value={otherRepo} onChange={(event) => { setOtherRepo(event.target.value); setOtherBranch(''); }} data-testid="subir-repo">
                    {repositories.map((each) => (
                      <option key={each.id} value={each.id}>
                        {each.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="flex flex-col gap-1 text-caption font-medium">
                  {a.branch.label}
                  <Select value={otherBranch} onChange={(event) => setOtherBranch(event.target.value)} disabled={loading && options.length === 0} data-testid="subir-branch">
                    <option value="">{loading && options.length === 0 ? a.branch.loading : a.branch.pick(options.length)}</option>
                    {otherBranch && !options.includes(otherBranch) ? <option value={otherBranch}>{otherBranch}</option> : null}
                    {options.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <BranchLinkLine link={link} branch={otherBranch} />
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
