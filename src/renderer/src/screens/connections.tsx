import { Folder, MessagesSquare, Plug, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain';
import type { Connection, ConnectionId, ConnectionStatus, RepositoryDef, SystemDef } from '@shared/domain';
import { Button, Code, Field, Panel, Pill, ScreenHeader, Select, TextInput } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const ICON: Record<ConnectionId, LucideIcon> = {
  copilot: Sparkles,
  azure: Plug,
  folders: Folder,
  teams: MessagesSquare,
};

const STATUS_TONE: Record<ConnectionStatus, Tone> = {
  connected: 'ok',
  attention: 'warn',
  disconnected: 'danger',
  manual: 'neutral',
  unavailable: 'neutral',
};

function ConnectionCard({ connection }: { connection: Connection }): ReactNode {
  const { snapshot, notify } = useApp();
  const [testing, setTesting] = useState(false);
  const Icon = ICON[connection.id];
  const name = t.connections.name[connection.id];

  const lines: string[] = [];
  if (connection.account) lines.push(t.connections.connectedAs(connection.account));
  if (connection.status === 'unavailable') {
    // Not something to fix: say what it will do when it arrives.
    lines.push(t.local.comingSoon[connection.id]);
  } else if (connection.id === 'azure') {
    lines.push(`${connection.detail} · ${t.connections.projectsFound(snapshot.azureProjects.length)}`);
  } else if (connection.id === 'folders') {
    lines.push(`${connection.detail} · ${t.connections.repositoriesFound(snapshot.repositories.length)}`);
  } else if (connection.id === 'teams') {
    lines.push(snapshot.isSampleData ? t.connections.teamsDetail : t.local.teamsDetail);
  } else if (connection.detail) {
    lines.push(connection.detail);
  }

  function test(): void {
    setTesting(true);
    // The prototype only pretends to check; the real test comes with the engine.
    setTimeout(() => {
      setTesting(false);
      notify(t.connections.testOk(name));
    }, 900);
  }

  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">
            <Icon aria-hidden className="size-5" />
          </span>
          <span className="flex min-w-0 flex-col">
            <h2 className="truncate text-base font-semibold">{name}</h2>
            <span className="text-sm text-muted">{t.connections.role[connection.id]}</span>
          </span>
        </span>
        <Pill tone={STATUS_TONE[connection.status]}>{t.connections.status[connection.status]}</Pill>
      </div>
      <div className="flex flex-1 flex-col gap-0.5 text-sm text-muted">
        {lines.map((line) => (
          <p key={line} className="[overflow-wrap:anywhere]">
            {line}
          </p>
        ))}
      </div>
      {connection.status === 'manual' || connection.status === 'unavailable' ? null : (
        <div>
          <Button size="sm" busy={testing} onClick={test}>
            {testing ? t.connections.testing : t.connections.test}
          </Button>
        </div>
      )}
    </li>
  );
}

/** One of the three "where does it live?" questions of a system. */
function Where({
  id,
  question,
  project,
  projects,
  onProject,
  children,
}: {
  id: string;
  question: string;
  project: string;
  projects: string[];
  onProject: (project: string) => void;
  children?: ReactNode;
}): ReactNode {
  return (
    <div className="grid items-end gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <p className="self-center font-medium">{question}</p>
      <Field label={t.connections.project} htmlFor={id}>
        <Select id={id} value={project} onChange={(event) => onProject(event.target.value)}>
          {projects.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function RepositoryRow({ repository }: { repository: RepositoryDef }): ReactNode {
  const { api, notify } = useApp();
  const [draft, setDraft] = useState(repository);
  const dirty = JSON.stringify(draft) !== JSON.stringify(repository);

  async function save(): Promise<void> {
    await api.saveRepository(draft);
    notify(t.connections.saved(draft.name));
  }

  const input = 'h-9 min-w-28 font-mono text-[0.8125rem]';
  return (
    <tr className="border-t border-line align-middle">
      <th scope="row" className="px-5 py-2.5 text-left font-medium">
        <span className="flex flex-col">
          {repository.name}
          <Code className="font-normal whitespace-nowrap text-subtle">{repository.localPath}</Code>
        </span>
      </th>
      <td className="px-2 py-2.5">
        <TextInput
          id={`base-${repository.id}`}
          aria-label={`${t.connections.baseBranch}: ${repository.name}`}
          className={input}
          value={draft.baseBranch}
          onChange={(event) => setDraft({ ...draft, baseBranch: event.target.value })}
        />
      </td>
      {ENVIRONMENT_ORDER.map((environment) => (
        <td key={environment} className="px-2 py-2.5">
          <TextInput
            id={`${environment}-${repository.id}`}
            aria-label={`${t.connections.environmentBranch(t.environment[environment])}: ${repository.name}`}
            className={input}
            value={draft.environmentBranches[environment]}
            onChange={(event) =>
              setDraft({ ...draft, environmentBranches: { ...draft.environmentBranches, [environment]: event.target.value } })
            }
          />
        </td>
      ))}
      <td className="px-5 py-2.5 text-right">
        <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} onClick={save}>
          {t.common.save}
        </Button>
      </td>
    </tr>
  );
}

function SystemCard({ system }: { system: SystemDef }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [draft, setDraft] = useState(system);
  const dirty = JSON.stringify(draft) !== JSON.stringify(system);
  const projects = snapshot.azureProjects;
  const withBoards = projects.filter((project) => project.boards.length > 0).map((project) => project.name);
  const withCode = projects.filter((project) => project.repositories.length > 0).map((project) => project.name);
  const withPipelines = projects.filter((project) => project.pipelines.length > 0).map((project) => project.name);
  const boards = projects.find((project) => project.name === draft.cards.azureProject)?.boards ?? [];
  const repositories = snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id));
  const tableId = `repositories-${system.id}`;

  async function save(): Promise<void> {
    await api.saveSystem(draft);
    notify(t.connections.saved(draft.name));
  }

  return (
    <Panel>
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h3 className="text-lg font-semibold">{system.name}</h3>
        <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} onClick={save}>
          {t.common.save}
        </Button>
      </header>

      <div className="flex flex-col gap-5 px-5 py-5">
        <Where
          id={`cards-project-${system.id}`}
          question={t.connections.whereCards}
          project={draft.cards.azureProject}
          projects={withBoards}
          onProject={(azureProject) => {
            const first = projects.find((project) => project.name === azureProject)?.boards[0] ?? '';
            setDraft({ ...draft, cards: { azureProject, board: first } });
          }}
        >
          <Field label={t.connections.board} htmlFor={`cards-board-${system.id}`}>
            <Select
              id={`cards-board-${system.id}`}
              value={draft.cards.board}
              onChange={(event) => setDraft({ ...draft, cards: { ...draft.cards, board: event.target.value } })}
            >
              {boards.map((board) => (
                <option key={board} value={board}>
                  {board}
                </option>
              ))}
            </Select>
          </Field>
        </Where>

        <Where
          id={`code-project-${system.id}`}
          question={t.connections.whereCode}
          project={draft.code.azureProject}
          projects={withCode}
          onProject={(azureProject) => setDraft({ ...draft, code: { azureProject } })}
        >
          <p className="pb-2.5 text-sm text-muted">{t.connections.repositoriesChosen(system.repositoryIds.length)}</p>
        </Where>

        <Where
          id={`pipelines-project-${system.id}`}
          question={t.connections.wherePipelines}
          project={draft.pipelines.azureProject}
          projects={withPipelines}
          onProject={(azureProject) => setDraft({ ...draft, pipelines: { azureProject } })}
        >
          <p className="pb-2.5 text-sm text-muted">{t.connections.pipelinesChosen(system.pipelineIds.length)}</p>
        </Where>
      </div>

      <div tabIndex={0} role="region" aria-labelledby={tableId} className="relative overflow-x-auto border-t border-line pb-2">
        <table className="w-full min-w-[50rem] border-collapse">
          <caption id={tableId} className="sr-only">
            {t.connections.repository}: {system.name}
          </caption>
          <thead>
            <tr className="text-left text-sm text-muted">
              <th scope="col" className="px-5 py-2.5 font-medium">
                {t.connections.repository}
              </th>
              <th scope="col" className="px-2 py-2.5 font-medium" title={t.connections.baseBranchHint}>
                {t.connections.baseBranch}
              </th>
              {ENVIRONMENT_ORDER.map((environment) => (
                <th key={environment} scope="col" className="px-2 py-2.5 font-medium">
                  {t.connections.environmentBranch(t.environment[environment])}
                </th>
              ))}
              <td className="px-5 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {repositories.map((repository) => (
              <RepositoryRow key={repository.id} repository={repository} />
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function ConnectionsScreen(): ReactNode {
  const { snapshot, capabilities } = useApp();
  const nothingYet = snapshot.connections.every((connection) => connection.status !== 'connected');
  return (
    <>
      <ScreenHeader title={t.connections.title} intro={nothingYet ? t.local.connectionsIntro : t.connections.intro} />
      <ul className="grid gap-4 md:grid-cols-2">
        {snapshot.connections.map((connection) => (
          <ConnectionCard key={connection.id} connection={connection} />
        ))}
      </ul>

      {/* Saying where each system lives only makes sense once there is an Azure to look into. */}
      {capabilities.cards ? (
        <section className="flex flex-col gap-4 pt-2">
          <div>
            <h2 className="text-xl font-semibold">{t.connections.systems}</h2>
            <p className="mt-1 text-muted">{t.connections.systemsIntro}</p>
          </div>
          {snapshot.systems.map((system) => (
            <SystemCard key={system.id} system={system} />
          ))}
        </section>
      ) : null}
    </>
  );
}
