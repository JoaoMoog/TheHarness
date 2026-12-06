import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { variableValue } from '../connections/variables';

/**
 * Quando o build de desenvolvimento fica verde, o que fazer com homologação:
 * propor (o app avisa em "Precisa de você" e a pessoa sobe com um clique),
 * fazer (o app abre o pull request para homologação sozinho) ou nada.
 * Variável HML_AUTOMATICO; propor é o padrão.
 */
export type AutoPromoteMode = 'propor' | 'fazer' | 'desligado';

export function autoPromoteModeOf(snapshot: Pick<Snapshot, 'variables'>): AutoPromoteMode {
  const value = variableValue(snapshot.variables, 'HML_AUTOMATICO')?.trim().toLowerCase();
  return value === 'fazer' || value === 'desligado' ? value : 'propor';
}

/** No ar em dev e ainda sem subir para homologação: pronta para a próxima subida. */
export function readyForHomologation(task: Pick<Task, 'stage' | 'promotions'>): boolean {
  return task.stage !== 'done' && task.promotions.dev.status === 'live' && task.promotions.hml.status === 'not-started';
}
