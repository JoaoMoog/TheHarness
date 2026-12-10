import type { MaestroApi, Snapshot } from '../../contracts/api';
import { RISK_HISTORY_DAYS, mergeRiskFacts } from '../../domain/delivery/risk';
import type { RiskFacts } from '../../domain/delivery/risk';
import type { Services } from '../ports';

/**
 * A previsão de risco de uma subida: o Git de cada repositório das tarefas diz
 * o que muda e por onde os bugs já passaram. A nota é feita na tela, com
 * `scoreRisk`, porque depende da hora escolhida.
 */

export interface RiskHost {
  read(): Snapshot;
  services: Services;
}

export type RiskActions = Pick<MaestroApi, 'assessRisk'>;

export function riskActions(host: RiskHost): RiskActions {
  return {
    async assessRisk({ taskIds, environment }) {
      const snapshot = host.read();
      const measure = host.services.repos?.riskFacts?.bind(host.services.repos);
      const parts: RiskFacts[] = [];
      for (const task of snapshot.tasks.filter((candidate) => taskIds.includes(candidate.id))) {
        for (const entry of task.repositories) {
          const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
          if (!repository) continue;
          const target = repository.environmentBranches[environment];
          const empty: RiskFacts = { files: [], bugFixes: {}, historyDays: RISK_HISTORY_DAYS, unmeasured: [repository.name] };
          if (!measure || !repository.localPath || !entry.branch || !target) {
            parts.push(empty);
            continue;
          }
          try {
            const found = await measure({ path: repository.localPath, repository: repository.name, source: entry.branch, target, historyDays: RISK_HISTORY_DAYS });
            parts.push({ ...found, historyDays: RISK_HISTORY_DAYS, unmeasured: [] });
          } catch {
            // Sem rede, sem a branch ou sem Git: a nota sai sem este repositório, e a tela diz isso.
            parts.push(empty);
          }
        }
      }
      return mergeRiskFacts(parts);
    },
  };
}
