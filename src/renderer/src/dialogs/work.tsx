import { FolderOpen, GitBranch, SquareKanban } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { RepositoryDef, Task } from '@shared/domain/model';
import { DEFAULT_START_FROM, isValidBranchName, startBaseOf, taskBranchName } from '@shared/domain/tasks/naming';
import type { BranchFrom } from '@shared/domain/tasks/naming';
import { BranchChoice } from '@/components/branch-choice';
import { taskRoute } from '@shared/contracts/routes';
import { Button, CancelButton, Code, Field, Modal, TextInput, ToneIcon, closeDialogThen, cx } from '@/components/kit';
import { notifyStarted, useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';
import { workTasks } from '@shared/domain/tasks/card-tree';

/* ---------------------------------------------------- começar uma tarefa */

function StartForm({
  task,
  repositories,
  selected,
  onSelected,
  formId,
}: {
  task: Task;
  repositories: RepositoryDef[];
  selected: string[];
  onSelected: (selected: string[]) => void;
  formId: string;
}): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [branch, setBranch] = useState(() => taskBranchName(task.cardId, task.title));
  // Feature nova e correção de bug partem de produção; a pessoa troca aqui quando precisa.
  const [from, setFrom] = useState<BranchFrom>(DEFAULT_START_FROM);

  const doing = workTasks(snapshot.tasks).filter((candidate) => candidate.stage === 'doing').length;
  const limit = snapshot.settings.maxTasksInProgress;
  const [busy, setBusy] = useState(false);
  const chosen = repositories.filter((repository) => selected.includes(repository.id));
  const names = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(chosen.map((repository) => repository.name));

  function toggle(repositoryId: string, checked: boolean): void {
    onSelected(checked ? [...selected, repositoryId] : selected.filter((id) => id !== repositoryId));
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (chosen.length === 0) return;
    const form = event.currentTarget;
    setBusy(true);
    try {
      const result = await api.startTask({ taskId: task.id, repositoryIds: chosen.map((repository) => repository.id), branch: branch.trim(), from });
      await api.focusTask(task.id);
      notifyStarted(notify, result);
      closeDialogThen(form, () => navigate(taskRoute(task)));
    } catch {
      notify(t.start.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-6" aria-busy={busy || undefined}>
      <p>
        <span className="font-semibold">{task.title}</span>{' '}
        {task.cardId === undefined ? null : <span className="text-sm text-muted-foreground">{t.common.card(task.cardId)}</span>}
      </p>

      {doing >= limit ? (
        <p className="flex items-start gap-2.5 rounded-md bg-warning-soft px-4 py-3">
          <ToneIcon tone="warn" className="mt-0.5" />
          <span>{t.start.overLimit(doing, limit)}</span>
        </p>
      ) : null}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t.start.repositories}</legend>
        {repositories.length === 0 ? (
          <p className="text-muted-foreground">{t.start.noRepositories}</p>
        ) : (
          <>
            {repositories.map((repository) => (
              <label
                key={repository.id}
                className={cx(
                  'flex cursor-pointer items-start gap-3 rounded-md border border-border px-3.5 py-3 hover:border-border-strong',
                  'has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
                )}
              >
                <Checkbox
                  checked={selected.includes(repository.id)}
                  onCheckedChange={(checked) => toggle(repository.id, checked === true)}
                  className="mt-0.5 focus-visible:outline-none"
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{repository.name}</span>
                  <span className="text-caption text-muted-foreground">
                    {t.start.basedOn(startBaseOf(repository, from) || '…')} · <Code>{repository.localPath}</Code>
                  </span>
                </span>
              </label>
            ))}
            <p className="text-caption text-muted-foreground">{t.start.repositoriesHint}</p>
          </>
        )}
      </fieldset>

      {repositories.length > 0 ? (
        <BranchChoice
          label={t.branchChoice.startLabel}
          environments={['prod', 'hml', 'dev']}
          repositories={chosen.length > 0 ? chosen : repositories}
          value={from}
          onChange={setFrom}
        />
      ) : null}

      <Field label={t.start.branch} hint={t.start.branchHint} htmlFor="start-branch">
        <TextInput
          id="start-branch"
          required
          spellCheck={false}
          autoComplete="off"
          className="font-mono text-caption"
          value={branch}
          onChange={(event) => {
            setBranch(event.target.value);
            // O navegador mostra esta mensagem se o nome for um que o git recusaria.
            event.target.setCustomValidity(isValidBranchName(event.target.value.trim()) ? '' : t.start.branchInvalid);
          }}
        />
      </Field>

      <section className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold">{t.start.whatHappens}</h3>
        <ul className="flex flex-col gap-2 rounded-md bg-muted px-4 py-3.5">
          <li className="flex items-start gap-2.5">
            <GitBranch aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
            <span>
              {chosen.length === 0 ? (
                t.start.createsBranch
              ) : (
                <>
                  {t.start.createsBranchIn} <span className="font-medium">{names}</span>.
                </>
              )}
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <FolderOpen aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
            <span>
              {chosen.length === 0 ? `${t.start.opensEditor}.` : t.start.opensEditorIn(names)}
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <SquareKanban aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
            <span>{t.start.movesCard(t.stage.doing)}</span>
          </li>
        </ul>
      </section>
    </form>
  );
}

export function StartDialog({ taskId }: { taskId: string }): ReactNode {
  const { snapshot, close } = useApp();
  const formId = useId();
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const system = snapshot.systems.find((candidate) => candidate.id === task?.systemId);
  // Só os que estão neste computador: é neles que a branch nasce.
  const repositories = snapshot.repositories.filter((repository) => system?.repositoryIds.includes(repository.id) && repository.localPath);
  // Com um único repositório não há o que escolher; senão, os que a IA disse para mudar já vêm marcados.
  const [selected, setSelected] = useState<string[]>(() => {
    if (repositories.length === 1) return repositories.map((repository) => repository.id);
    const pointed = new Set(
      (task?.prevalidation?.status === 'done' ? task.prevalidation.findings : [])
        .filter((finding) => finding.section === 'where' && finding.verdict?.kind !== 'wrong')
        .map((finding) => finding.repository),
    );
    return repositories.filter((repository) => pointed.has(repository.name)).map((repository) => repository.id);
  });
  // Uma janela de uma tarefa que não existe ficaria aberta sem ser vista; então ela fecha.
  useEffect(() => {
    if (!task) close();
  }, [task, close]);
  if (!task) return null;

  const nothingChosen = selected.length === 0;

  return (
    <Modal
      title={t.start.title}
      kind="card"
      onClose={close}
      width="lg"
      footer={
        <>
          {/* Fica no fluxo da página para os botões nunca mudarem de lugar sob o ponteiro. */}
          <p className={cx('mr-auto text-sm text-muted-foreground', !nothingChosen && 'invisible')} aria-hidden={!nothingChosen}>
            {t.start.pickOne}
          </p>
          <CancelButton />
          <Button variant="primary" type="submit" form={formId} disabled={nothingChosen}>
            {t.start.confirm}
          </Button>
        </>
      }
    >
      <StartForm task={task} repositories={repositories} selected={selected} onSelected={setSelected} formId={formId} />
    </Modal>
  );
}
