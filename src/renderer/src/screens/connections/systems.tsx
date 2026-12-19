import { Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { RepositoryDef, SystemDef } from '@shared/domain/model';
import { Button, Code, Disclosure, Field, Panel, Select, Switch, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { RepositoryPicker } from '@/components/repository-picker';
import { Table, TableBody, TableHeader, TableRow } from '@/components/ui/table';
import { NotCloned } from './shared';
import { TEST_COMMAND_MAX, testCommandOf, withTestCommand } from '@shared/domain/quality/test-command';
import { cardsProjectOf } from '@shared/domain/connections/cards-project';
import { datadogServicesOf } from '@shared/domain/connections/my-boards';

/**
 * Qual projeto do Azure só guarda os cards dos outros. Escolhido aqui (ou ao
 * conectar o Azure), ele sai de tudo que é de código e os cards de cada
 * sistema passam a morar nele.
 */
export function CardsProjectPanel(): ReactNode {
  const { api, fullSnapshot: snapshot, notify } = useApp();
  const current = cardsProjectOf(snapshot) ?? '';
  const [draft, setDraft] = useState(current);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const words = t.connections.cardsProject;
  // Todos os projetos da organização: o que guarda os cards quase nunca é um dos sistemas, e pode não ter time seu.
  const all = snapshot.azureProjects.map((project) => project.name);
  const options = current && !all.includes(current) ? [current, ...all] : all;
  // O sistema que era o próprio projeto escolhido sai: ele vira só o lugar dos cards.
  const leaving = draft
    ? snapshot.systems.filter((system) => system.code.azureProject === draft && (system.pipelines.azureProject === draft || !system.pipelines.azureProject))
    : [];

  async function save(): Promise<void> {
    setSaving(true);
    try {
      await api.setCardsProject(draft);
      notify(words.saved(draft));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel aria-labelledby={`${id}-title`}>
      <div className="flex flex-col gap-3 px-5 py-5">
        <div>
          <h3 id={`${id}-title`} className="text-lg font-semibold">
            {words.question}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">{words.hint}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 sm:max-w-sm">
            <Field label={words.label} htmlFor={`${id}-select`}>
              <Select id={`${id}-select`} value={draft} onChange={(event) => setDraft(event.target.value)}>
                <option value="">{words.none}</option>
                {options.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button size="sm" variant={draft !== current ? 'primary' : 'secondary'} disabled={draft === current || saving} onClick={() => void save()}>
            {words.save}
          </Button>
        </div>
        {draft !== current && leaving.length > 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            {words.removes(leaving.map((system) => system.name).join(', '))}
          </p>
        ) : current && draft === current ? (
          <p className="text-sm text-muted-foreground">{words.current(current)}</p>
        ) : null}
      </div>
    </Panel>
  );
}

/** Uma das perguntas de "onde ele fica?" de um sistema. */
function Where({
  id,
  question,
  project,
  projects,
  onProject,
  fixed,
  children,
}: {
  id: string;
  question: string;
  project: string;
  projects: string[];
  onProject: (project: string) => void;
  /** O projeto não se escolhe aqui (o que guarda os cards vale para todos): diz onde se muda. */
  fixed?: string;
  children?: ReactNode;
}): ReactNode {
  // Um projeto que não está mais na lista continua aparecendo, para nada mudar sozinho.
  const options = project && !projects.includes(project) ? [project, ...projects] : projects;
  return (
    <div className="grid items-end gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <p className="flex flex-col self-center font-medium">
        {question}
        {fixed ? <span className="text-caption font-normal text-muted-foreground">{fixed}</span> : null}
      </p>
      <Field label={t.connections.project} htmlFor={id}>
        <Select id={id} value={project} onChange={(event) => onProject(event.target.value)}>
          {options.map((name) => (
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
  const { api, fullSnapshot: snapshot, features, notify } = useApp();
  const [draft, setDraft] = useState(repository);
  const dirty = JSON.stringify(withTestCommand(draft, draft.testCommand ?? '')) !== JSON.stringify(repository);

  async function save(): Promise<void> {
    await api.saveRepository(withTestCommand(draft, draft.testCommand ?? ''));
    notify(t.connections.saved(draft.name));
  }

  const input = 'h-9 min-w-28 font-mono text-caption';
  return (
    <TableRow className="align-middle">
      <th scope="row" className="px-5 py-2.5 text-left font-medium">
        <span className="flex flex-col">
          {repository.name}
          {repository.localPath ? (
            <Code className="font-normal whitespace-nowrap text-muted-foreground">{repository.localPath}</Code>
          ) : (
            <span className="text-caption font-normal">
              <NotCloned />
            </span>
          )}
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
      {/* A branch de cada ambiente faz parte do caminho até a produção, que precisa de pipelines. */}
      {(features.pipelines || features.promote ? ENVIRONMENT_ORDER : []).map((environment) => (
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
      <td className="px-2 py-2.5">
        <TextInput
          id={`tests-${repository.id}`}
          aria-label={`${t.connections.testCommand}: ${repository.name}`}
          className={input}
          maxLength={TEST_COMMAND_MAX}
          spellCheck={false}
          placeholder={testCommandOf(snapshot, { testCommand: '' }) ?? t.connections.testCommandAuto}
          value={draft.testCommand ?? ''}
          onChange={(event) => setDraft({ ...draft, testCommand: event.target.value })}
        />
      </td>
      <td className="px-5 py-2.5 text-right">
        <Button size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} onClick={save}>
          {t.common.save}
        </Button>
      </td>
    </TableRow>
  );
}

export function SystemCard({ system }: { system: SystemDef }): ReactNode {
  const { api, fullSnapshot: snapshot, features, notify } = useApp();
  const [draft, setDraft] = useState(system);
  const aiId = useId();
  // A chave da IA fica guardada no instante em que é virada; só o resto espera o "Salvar".
  const dirty = JSON.stringify({ ...draft, aiAllowed: system.aiAllowed }) !== JSON.stringify(system);
  const cardsProject = cardsProjectOf(snapshot);
  // O projeto que só guarda cards fica de fora do código e das pipelines.
  const projects = snapshot.azureProjects;
  const codeProjects = projects.filter((project) => project.name !== cardsProject);
  // Os cards podem estar em qualquer projeto da organização, mesmo num sem time seu nem código.
  const allProjects = projects.map((project) => project.name);
  const withCode = codeProjects.filter((project) => project.repositories.length > 0).map((project) => project.name);
  const withPipelines = codeProjects.filter((project) => project.pipelines.length > 0).map((project) => project.name);
  const boards = projects.find((project) => project.name === draft.cards.azureProject)?.boards ?? [];
  // Sem times conhecidos do projeto, fica o time padrão dele (o Azure diz qual na hora de criar o card).
  const boardOptions = draft.cards.board && !boards.includes(draft.cards.board) ? [draft.cards.board, ...boards] : boards.length > 0 ? boards : [''];
  const repositories = snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id));
  const tableId = `repositories-${system.id}`;
  // Os repositórios que dá para escolher: os do projeto do código, e os que o sistema já usa de outro projeto.
  const choosable = snapshot.repositories
    .filter((repository) => repository.azureProject === draft.code.azureProject || system.repositoryIds.includes(repository.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const used = choosable.filter((repository) => draft.repositoryIds.includes(repository.id)).length;

  async function save(): Promise<void> {
    await api.saveSystem({ ...draft, aiAllowed: system.aiAllowed });
    notify(t.connections.saved(draft.name));
  }

  async function remove(): Promise<void> {
    if (!window.confirm(t.connections.removeSystemConfirm(system.name))) return;
    await api.removeSystem(system.id);
    notify(t.connections.removedSystem(system.name));
  }

  const pipelinesOn = features.pipelines || features.promote;
  const s = t.connections.simple;
  // O Datadog de cada sistema: o filtro do alto separa os serviços por ele (19/12).
  const datadogOn = snapshot.connections.some((connection) => connection.id === 'datadog' && connection.status === 'connected');
  const autoServices = datadogServicesOf({ ...draft, datadogServices: undefined }, snapshot.repositories);
  const [servicesText, setServicesText] = useState((system.datadogServices ?? []).join(', '));
  const where = [
    s.cards(draft.cards.azureProject, draft.cards.board),
    s.code(draft.code.azureProject, choosable.length > 0 ? t.connections.repositoryPicker.inUse(used, choosable.length).toLowerCase() : t.connections.repositoriesChosen(0)),
    ...(pipelinesOn ? [s.pipelines(draft.pipelines.azureProject, t.connections.pipelinesChosen(system.pipelineIds.length))] : []),
    ...(datadogOn ? [t.connections.datadogLine(datadogServicesOf(draft, snapshot.repositories).join(', '))] : []),
  ];

  return (
    <Panel aria-labelledby={`system-${system.id}-title`}>
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h3 id={`system-${system.id}-title`} className="text-lg font-semibold">
          {system.name}
        </h3>
        <div className="flex flex-wrap gap-2">
          {dirty ? (
            <Button size="sm" variant="primary" onClick={save}>
              {t.common.save}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => void remove()}>
            {t.connections.removeSystem}
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-4 px-5 py-5">
        {/* Onde fica cada coisa já vem do "Conectar": aqui só se lê; mudar fica num clique. */}
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          {where.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        {features.ai ? (
          <div className="flex items-start justify-between gap-4 rounded-md bg-muted px-4 py-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span id={aiId} className="font-medium">
                {t.connections.aiAllowed}
              </span>
              <span className="text-sm text-muted-foreground">{t.connections.aiAllowedHint}</span>
            </span>
            <Switch checked={system.aiAllowed} labelledBy={aiId} onChange={(aiAllowed) => void api.saveSystem({ ...system, aiAllowed })} />
          </div>
        ) : null}

        <Disclosure summary={s.change}>
          <div className="flex flex-col gap-5 pt-2">
            <Where
              id={`cards-project-${system.id}`}
              question={t.connections.whereCards}
              project={draft.cards.azureProject}
              projects={allProjects}
              {...(cardsProject && draft.cards.azureProject === cardsProject ? { fixed: t.connections.cardsProject.fixed } : {})}
              onProject={(azureProject) => {
                const first = projects.find((project) => project.name === azureProject)?.boards[0] ?? '';
                setDraft({ ...draft, cards: { azureProject, board: first } });
              }}
            >
              <Field label={cardsProject && draft.cards.azureProject === cardsProject ? t.connections.cardsProject.team : t.connections.board} htmlFor={`cards-board-${system.id}`}>
                <Select
                  id={`cards-board-${system.id}`}
                  value={draft.cards.board}
                  onChange={(event) => setDraft({ ...draft, cards: { ...draft.cards, board: event.target.value } })}
                >
                  {boardOptions.map((board) => (
                    <option key={board} value={board}>
                      {board || t.connections.cardsProject.defaultTeam}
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
            />
            {choosable.length > 0 ? (
              <Disclosure summary={t.connections.repositoryPicker.choose}>
                <RepositoryPicker
                  legend={t.connections.repositoryPicker.choose}
                  options={choosable.map((repository) => ({ value: repository.id, name: repository.name }))}
                  chosen={draft.repositoryIds}
                  onChange={(repositoryIds) => setDraft({ ...draft, repositoryIds })}
                />
              </Disclosure>
            ) : (
              <p className="text-sm text-muted-foreground">{t.connections.repositoryPicker.noneKnown}</p>
            )}

            {pipelinesOn ? (
              <Where
                id={`pipelines-project-${system.id}`}
                question={t.connections.wherePipelines}
                project={draft.pipelines.azureProject}
                projects={withPipelines}
                onProject={(azureProject) => setDraft({ ...draft, pipelines: { azureProject } })}
              />
            ) : null}

            {datadogOn ? (
              <Field label={t.connections.datadogServices} hint={t.connections.datadogServicesHint(autoServices.join(', '))} htmlFor={`datadog-services-${system.id}`}>
                <TextInput
                  id={`datadog-services-${system.id}`}
                  className="font-mono text-caption"
                  spellCheck={false}
                  placeholder={autoServices.join(', ')}
                  value={servicesText}
                  onChange={(event) => {
                    setServicesText(event.target.value);
                    const services = [...new Set(event.target.value.split(',').map((name) => name.trim()).filter(Boolean))];
                    const next = { ...draft };
                    if (services.length > 0) next.datadogServices = services;
                    else delete next.datadogServices;
                    setDraft(next);
                  }}
                />
              </Field>
            ) : null}
          </div>
        </Disclosure>

        {repositories.length > 0 ? (
          <Disclosure summary={s.advanced}>
            <p className="pb-2 text-muted-foreground">{s.advancedHint}</p>
            <div tabIndex={0} role="region" aria-labelledby={tableId} className="relative -mx-5 overflow-x-auto border-t border-border pb-2">
              <Table className={pipelinesOn ? 'min-w-[60rem]' : 'min-w-[42rem]'}>
                <caption id={tableId} className="sr-only">
                  {t.connections.repository}: {system.name}
                </caption>
                <TableHeader>
                  <TableRow className="text-left text-caption text-muted-foreground hover:bg-transparent">
                    <th scope="col" className="px-5 py-2.5 font-medium">
                      {t.connections.repository}
                    </th>
                    <th scope="col" className="px-2 py-2.5 font-medium" title={t.connections.baseBranchHint}>
                      {t.connections.baseBranch}
                    </th>
                    {(pipelinesOn ? ENVIRONMENT_ORDER : []).map((environment) => (
                      <th key={environment} scope="col" className="px-2 py-2.5 font-medium">
                        {t.connections.environmentBranch(t.environment[environment])}
                      </th>
                    ))}
                    <th scope="col" className="px-2 py-2.5 font-medium" title={t.connections.testCommandHint}>
                      {t.connections.testCommand}
                    </th>
                    <td className="px-5 py-2.5" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {repositories.map((repository) => (
                    <RepositoryRow key={repository.id} repository={repository} />
                  ))}
                </TableBody>
              </Table>
            </div>
          </Disclosure>
        ) : null}
      </div>
    </Panel>
  );
}
