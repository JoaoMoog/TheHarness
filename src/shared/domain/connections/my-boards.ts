import type { Snapshot } from '../snapshot';
import type { Settings, SystemDef } from '../model';
import { cardsProjectOf } from './cards-project';
import { systemOfCard } from '../tasks/cards';
import { boardSystemOf } from '../tasks/board-cards';

/**
 * O filtro do alto é por sistema (19/12, João: "o filtro lá em cima tem que
 * ser por sistema, não por board"): a pessoa marca um ou mais sistemas e o app
 * inteiro mostra só o que é deles, os cards do board de cada um, os
 * repositórios, as pipelines, as Subidas e os serviços dele no Datadog.
 * A escolha fica em `Settings.mySystems`; a de antes, por board
 * (`Settings.myBoards`), ainda vale enquanto a pessoa não escolhe sistemas.
 *
 * "Meus boards" (18/12): o projeto que guarda os cards tem vários boards (os
 * times do Azure), e cada pessoa trabalha em alguns: uma em três, outra em
 * dois. A escolha fica no cabeçalho, é de quem usa este computador, e separa o
 * app inteiro: tarefas, onde encaixar o card novo, o time, pipelines e Subidas
 * dos sistemas daqueles boards. Sem escolha (ou uma que não serve mais), vale
 * tudo, como antes.
 */

/** Um board: o time de um projeto do Azure. `board` vazio é o time padrão do projeto. */
export interface BoardRef {
  project: string;
  board: string;
}

/** Um board que dá para escolher: os sistemas cujos cards moram nele. */
export interface BoardChoice extends BoardRef {
  key: string;
  systems: SystemDef[];
}

const plain = (value: string): string => value.trim().toLowerCase();

/** A chave de um board: projeto e time, sem diferença de maiúsculas. */
export function boardKey(ref: BoardRef): string {
  return `${plain(ref.project)}\u0001${plain(ref.board)}`;
}

/** Os boards que dá para escolher: um por quadro de cards dos sistemas, na ordem dos sistemas. */
export function boardChoices(snapshot: Pick<Snapshot, 'systems'>): BoardChoice[] {
  const choices: BoardChoice[] = [];
  for (const system of snapshot.systems) {
    const ref = { project: system.cards.azureProject, board: system.cards.board };
    if (!ref.project) continue;
    const key = boardKey(ref);
    const known = choices.find((choice) => choice.key === key);
    if (known) known.systems.push(system);
    else choices.push({ ...ref, key, systems: [system] });
  }
  return choices;
}

/**
 * Os boards do projeto que guarda os cards que nenhum sistema usa: para a
 * pessoa ver que existem e ligar um sistema a eles em Conexões.
 */
export function unlinkedBoards(snapshot: Pick<Snapshot, 'systems' | 'settings' | 'azureProjects'>): string[] {
  const project = cardsProjectOf(snapshot);
  if (!project) return [];
  const used = new Set(boardChoices(snapshot).map((choice) => choice.key));
  const boards = snapshot.azureProjects.find((each) => each.name === project)?.boards ?? [];
  return boards.filter((board) => !used.has(boardKey({ project, board })));
}

/** Os boards escolhidos, ou nada quando a pessoa não escolheu (vale tudo). */
export function myBoardsOf(settings: Pick<Settings, 'myBoards'>): BoardRef[] | undefined {
  const chosen = settings.myBoards?.filter((ref) => ref.project.trim());
  return chosen && chosen.length > 0 ? chosen : undefined;
}

/**
 * Os sistemas dos boards da pessoa, ou `null` quando vale tudo: sem escolha,
 * ou quando nada do que foi escolhido existe mais (outra conexão, outro
 * projeto). Um app vazio por uma escolha velha só ia assustar.
 */
export function mySystemIds(snapshot: Pick<Snapshot, 'systems' | 'settings'>): Set<string> | null {
  const picked = snapshot.settings.mySystems;
  if (picked && picked.length > 0) {
    const ids = snapshot.systems.filter((system) => picked.includes(system.id)).map((system) => system.id);
    if (ids.length === 0 || ids.length === snapshot.systems.length) return null;
    return new Set(ids);
  }
  const chosen = myBoardsOf(snapshot.settings);
  if (!chosen) return null;
  const keys = new Set(chosen.map(boardKey));
  const ids = boardChoices(snapshot)
    .filter((choice) => keys.has(choice.key))
    .flatMap((choice) => choice.systems.map((system) => system.id));
  if (ids.length === 0) return null;
  // Escolher todos é o mesmo que não escolher.
  if (ids.length === snapshot.systems.length) return null;
  return new Set(ids);
}

/** Se o board está entre os escolhidos (sem escolha, todos estão). */
export function isMyBoard(snapshot: Pick<Snapshot, 'systems' | 'settings'>, ref: BoardRef): boolean {
  const mine = mySystemIds(snapshot);
  if (!mine) return true;
  const key = boardKey(ref);
  return boardChoices(snapshot).some((choice) => choice.key === key && choice.systems.some((system) => mine.has(system.id)));
}

/**
 * Liga ou desliga um board na escolha. Desligar o último não deixa o app
 * vazio: volta a valer tudo. Ligar todos também.
 */
export function toggleBoard(snapshot: Pick<Snapshot, 'systems' | 'settings'>, ref: BoardRef, on: boolean): BoardRef[] | undefined {
  const all = boardChoices(snapshot);
  const current = mySystemIds(snapshot) ? (myBoardsOf(snapshot.settings) ?? []) : all.map(({ project, board }) => ({ project, board }));
  const key = boardKey(ref);
  const rest = current.filter((each) => boardKey(each) !== key && all.some((choice) => choice.key === boardKey(each)));
  const next = on ? [...rest, { project: ref.project, board: ref.board }] : rest;
  if (next.length === 0 || next.length >= all.length) return undefined;
  // Na ordem dos sistemas, para a lista guardada não depender da ordem dos cliques.
  return all.filter((choice) => next.some((each) => boardKey(each) === choice.key)).map(({ project, board }) => ({ project, board }));
}

/**
 * Liga ou desliga um sistema no filtro do alto. Desligar o último, ou ligar
 * todos, volta a valer tudo (`undefined`).
 */
export function toggleSystem(snapshot: Pick<Snapshot, 'systems' | 'settings'>, systemId: string, on: boolean): string[] | undefined {
  const mine = mySystemIds(snapshot);
  const current = snapshot.systems.filter((system) => (mine ? mine.has(system.id) : true)).map((system) => system.id);
  const next = new Set(current.filter((id) => id !== systemId));
  if (on) next.add(systemId);
  const ordered = snapshot.systems.filter((system) => next.has(system.id)).map((system) => system.id);
  return ordered.length === 0 || ordered.length >= snapshot.systems.length ? undefined : ordered;
}

const slug = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Os serviços do Datadog de um sistema: os que a pessoa disse em Conexões,
 * senão os de nome igual a um repositório dele (portal-api) ou ao próprio sistema.
 */
export function datadogServicesOf(system: Pick<SystemDef, 'name' | 'repositoryIds' | 'datadogServices'>, repositories: Pick<Snapshot, 'repositories'>['repositories']): string[] {
  if (system.datadogServices && system.datadogServices.length > 0) return system.datadogServices;
  const names = repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name);
  return [...new Set([...names, system.name].map(slug).filter(Boolean))];
}

/** O sistema de um serviço do Datadog, quando dá para saber. */
export function systemOfService(snapshot: Pick<Snapshot, 'systems' | 'repositories'>, service: string): SystemDef | undefined {
  const name = slug(service);
  return snapshot.systems.find((system) => datadogServicesOf(system, snapshot.repositories).map(slug).includes(name));
}

/**
 * O app visto pelos boards da pessoa: some o que é dos sistemas dos outros
 * boards (tarefas, pedidos, pipelines, repositórios, Subidas, revisões, o
 * time). O que não é de sistema nenhum fica. A tarefa atual nunca some.
 */
export function scopeToMyBoards<S extends Snapshot>(snapshot: S): S {
  const mine = mySystemIds(snapshot);
  if (!mine) return snapshot;
  const systems = snapshot.systems.filter((system) => mine.has(system.id));
  const keep = (systemId: string | undefined): boolean => !systemId || mine.has(systemId);
  const focusId = snapshot.focus?.taskId;
  const tasks = snapshot.tasks.filter((task) => task.id === focusId || keep(task.systemId));
  const taskIds = new Set(tasks.map((task) => task.id));

  // Um repositório só some quando é só dos outros boards.
  const ours = new Set(systems.flatMap((system) => system.repositoryIds));
  const theirs = new Set(snapshot.systems.filter((system) => !mine.has(system.id)).flatMap((system) => system.repositoryIds).filter((id) => !ours.has(id)));
  const repositories = snapshot.repositories.filter((repository) => !theirs.has(repository.id));
  const hiddenRepo = (id: string | undefined, name?: string, project?: string): boolean =>
    Boolean(
      (id && theirs.has(id)) ||
        (name && snapshot.repositories.some((repository) => theirs.has(repository.id) && repository.name === name && (!project || repository.azureProject === project))),
    );

  const pipelines = snapshot.pipelines.filter((pipeline) => keep(pipeline.systemId));
  const theirPipelines = new Set(snapshot.pipelines.filter((pipeline) => !keep(pipeline.systemId)).map((pipeline) => pipeline.id));
  const runs = snapshot.runs.filter((run) => !theirPipelines.has(run.pipelineId));

  // Uma Subida é dos boards da pessoa quando leva alguma tarefa deles (ou nenhuma tarefa).
  const releases = snapshot.releases.filter((release) => release.taskIds.length === 0 || release.taskIds.some((id) => taskIds.has(id)));

  const team = snapshot.team
    ? {
        ...snapshot.team,
        branches: snapshot.team.branches.filter((branch) => !hiddenRepo(branch.repositoryId, branch.repository, branch.project)),
        ...(snapshot.team.cards
          ? {
              cards: snapshot.team.cards.filter((card) => {
                const system = systemOfCard(snapshot.systems, { project: card.project, area: card.area ?? '' });
                return !system || mine.has(system.id) || (card.area === undefined && systems.some((each) => each.cards.azureProject === card.project));
              }),
            }
          : {}),
      }
    : snapshot.team;

  return {
    ...snapshot,
    systems,
    tasks,
    inbox: snapshot.inbox.filter((item) => keep(item.systemId)),
    // O Cérebro: as notas dos sistemas dos outros boards saem junto com eles.
    brain: snapshot.brain.filter((note) => keep(note.systemId)),
    pending: snapshot.pending.filter((item) => taskIds.has(item.taskId) || !snapshot.tasks.some((task) => task.id === item.taskId)),
    repositories,
    pipelines,
    runs,
    releases,
    ...(snapshot.reviewRequests ? { reviewRequests: snapshot.reviewRequests.filter((review) => !hiddenRepo(review.repositoryId, review.repository, review.project)) } : {}),
    ...(snapshot.pipelineRuns ? { pipelineRuns: { ...snapshot.pipelineRuns, runs: snapshot.pipelineRuns.runs.filter((run) => !theirPipelines.has(run.pipelineId)) } } : {}),
    ...(team ? { team } : {}),
    // O Datadog: some o serviço que é de um sistema de fora; o que não é de ninguém fica.
    ...(snapshot.datadog
      ? {
          datadog: {
            ...snapshot.datadog,
            services: snapshot.datadog.services.filter((service) => {
              const owner = systemOfService(snapshot, service.name);
              return !owner || mine.has(owner.id);
            }),
          },
        }
      : {}),
    ...(snapshot.incidents ? { incidents: snapshot.incidents.filter((incident) => keep(incident.systemId)) } : {}),
    // As Iniciativas e os Épicos: os dos projetos de cards dos boards da pessoa, menos os que a área diz serem de outro board.
    ...(snapshot.boardCards
      ? {
          boardCards: {
            ...snapshot.boardCards,
            cards: snapshot.boardCards.cards.filter((card) => {
              if (!systems.some((system) => system.cards.azureProject === card.project)) return false;
              const owner = boardSystemOf(snapshot.systems, card);
              return !owner || mine.has(owner.id);
            }),
          },
        }
      : {}),
  };
}

/** Quantas tarefas abertas a pessoa tem em cada board (para a escolha mostrar onde está o trabalho). */
export function openTasksByBoard(snapshot: Pick<Snapshot, 'systems' | 'tasks'>): Map<string, number> {
  const counts = new Map<string, number>();
  const keyOf = new Map(boardChoices(snapshot).flatMap((choice) => choice.systems.map((system) => [system.id, choice.key] as const)));
  for (const task of snapshot.tasks) {
    if (task.stage === 'done' || !task.systemId) continue;
    const key = keyOf.get(task.systemId);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Quantas tarefas abertas a pessoa tem em cada sistema (o filtro do alto mostra onde está o trabalho). */
export function openTasksBySystem(snapshot: Pick<Snapshot, 'tasks'>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of snapshot.tasks) {
    if (task.stage === 'done' || !task.systemId) continue;
    counts.set(task.systemId, (counts.get(task.systemId) ?? 0) + 1);
  }
  return counts;
}
