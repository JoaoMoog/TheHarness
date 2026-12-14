import type { Snapshot } from '../../contracts/api';
import { variableValue } from '../../domain/connections/variables';
import type { Services } from '../ports';

/**
 * As branches de cada repositório, para a pessoa escolher na hora de onde a
 * tarefa parte ou para onde a Subida vai. As de ambiente que o app já
 * conhece vêm primeiro; as do Azure, quando ele responde, vêm depois. Sem o
 * Azure, ficam só as conhecidas.
 */
export async function repositoryBranches(snapshot: Snapshot, services: Services, repositoryIds: readonly string[]): Promise<Record<string, string[]>> {
  const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
  const out: Record<string, string[]> = {};
  await Promise.all(
    repositoryIds.map(async (id) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === id);
      if (!repository) return;
      const known = [repository.environmentBranches.prod, repository.baseBranch, repository.environmentBranches.hml, repository.environmentBranches.dev];
      const found = org && services.azure?.branches ? await services.azure.branches(org, repository.azureProject, repository.name).catch(() => []) : [];
      out[id] = [...new Set([...known, ...[...found].sort((a, b) => a.localeCompare(b, 'pt-BR'))].filter(Boolean))];
    }),
  );
  return out;
}
