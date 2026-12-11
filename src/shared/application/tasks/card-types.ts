import type { Snapshot } from '../../contracts/api';
import { cardProjects } from '../../domain/tasks/cards';
import type { CardTypeInfo } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import type { Services } from '../ports';

/**
 * Os tipos de card que o processo de cada projeto tem, lidos do Azure DevOps
 * (Bug, User Story, Feature, Epic, Initiative, um "Quick Win" da própria
 * empresa...): a IA escolhe entre eles, nunca um tipo inventado. Sem o Azure,
 * ou quando ele não responde, a lista vem vazia e o card sai com o tipo padrão
 * do time.
 */

/** Os tipos de um projeto; vazio quando não deu para perguntar. */
export async function cardTypesIn(snapshot: Snapshot, services: Services, project: string): Promise<CardTypeInfo[]> {
  const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
  if (!org || !project || !services.azure?.cardTypes || !snapshot.features.cards) return [];
  return services.azure.cardTypes(org, project).catch(() => []);
}

/** Os nomes dos tipos de todos os projetos dos sistemas da pessoa, sem repetir, na ordem do Azure. */
export async function cardTypeNames(snapshot: Snapshot, services: Services): Promise<string[]> {
  const lists = await Promise.all(cardProjects(snapshot).map((project) => cardTypesIn(snapshot, services, project)));
  return [...new Set(lists.flat().map((type) => type.name))];
}
