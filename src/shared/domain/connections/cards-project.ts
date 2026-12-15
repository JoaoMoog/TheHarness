import type { Snapshot } from '../snapshot';
import type { SystemDef } from '../model';

/**
 * O projeto que guarda os cards (Ajustes do Azure): no time, um projeto do
 * Azure DevOps pode existir só para guardar e mexer nos cards de todos os
 * outros. Quando a pessoa diz qual é, os cards de todo sistema moram nele (cada
 * sistema num time/quadro dele), e ele fica de fora de tudo que é de código:
 * repositórios, pipelines, pull requests, saúde, Subidas, divergência.
 */

/** O projeto que guarda os cards, ou nada quando cada projeto guarda os seus. */
export function cardsProjectOf(snapshot: Pick<Snapshot, 'settings'>): string | undefined {
  const name = snapshot.settings.cardsProject?.trim();
  return name ? name : undefined;
}

/** Se o projeto é o que só guarda cards: ele não entra no que é de código. */
export function isCardsOnly(snapshot: Pick<Snapshot, 'settings'>, project: string | undefined): boolean {
  const cards = cardsProjectOf(snapshot);
  return Boolean(cards && project && cards === project);
}

const plain = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * O quadro (time) de um sistema no projeto que guarda os cards: o de mesmo
 * nome; senão um que contenha o nome, ou que o nome contenha; senão o time
 * padrão do projeto (o de mesmo nome do projeto); senão o primeiro.
 */
export function boardFor(systemName: string, project: string, boards: readonly string[]): string {
  const name = plain(systemName);
  const exact = boards.find((board) => plain(board) === name);
  if (exact) return exact;
  const near = boards.find((board) => {
    const each = plain(board);
    return each.length >= 3 && name.length >= 3 && (each.includes(name) || name.includes(each));
  });
  if (near) return near;
  return boards.find((board) => plain(board) === plain(project)) ?? boards[0] ?? '';
}

/**
 * Diz (ou deixa de dizer) qual projeto guarda os cards. Com um projeto: o
 * sistema que era só aquele projeto sai (as tarefas e notas ficam, como em
 * "Remover sistema"), e os cards de todos os outros passam a morar nele, cada
 * um no time de mesmo nome. Sem projeto: cada sistema volta a ler os cards do
 * projeto do próprio código.
 */
export function setCardsProject(snapshot: Snapshot, project: string): Snapshot {
  const name = project.trim();
  const before = cardsProjectOf(snapshot);
  const settings = { ...snapshot.settings };
  if (name) settings.cardsProject = name;
  else delete settings.cardsProject;

  const boardsOf = (projectName: string): string[] => snapshot.azureProjects.find((each) => each.name === projectName)?.boards ?? [];

  if (!name) {
    if (!before) return { ...snapshot, settings };
    // Volta cada sistema que lia do projeto de cards para o projeto do próprio código.
    const systems = snapshot.systems.map((system): SystemDef => {
      if (system.cards.azureProject !== before || !system.code.azureProject) return system;
      const home = system.code.azureProject;
      return { ...system, cards: { azureProject: home, board: boardFor(system.name, home, boardsOf(home)) } };
    });
    return { ...snapshot, settings, systems };
  }

  const boards = boardsOf(name);
  const systems = snapshot.systems
    // O sistema que era o próprio projeto de cards (código e pipelines nele) deixa de existir.
    .filter((system) => !(system.code.azureProject === name && (system.pipelines.azureProject === name || !system.pipelines.azureProject)))
    .map((system): SystemDef => {
      if (system.cards.azureProject === name && system.cards.board) return system;
      return { ...system, cards: { azureProject: name, board: boardFor(system.name, name, boards) } };
    });
  const gone = new Set(snapshot.systems.filter((system) => !systems.some((kept) => kept.id === system.id)).map((system) => system.id));
  return {
    ...snapshot,
    settings,
    systems,
    // As pipelines do sistema que saiu não têm mais de quem ser.
    pipelines: gone.size > 0 ? snapshot.pipelines.filter((pipeline) => !gone.has(pipeline.systemId)) : snapshot.pipelines,
  };
}
