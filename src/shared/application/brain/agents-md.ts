import type { AgentsMdProposal, MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { AGENTS_MD_PATH, agentsMdBranch, agentsMdByRules, agentsMdFacts, cleanAgentsMd } from '../../domain/brain/agents-md';
import { monthAllowance } from '../../domain/costs/budget';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { variableValue } from '../../domain/connections/variables';
import { basicModel } from '../../domain/tasks/teams';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { isRecord, jsonIn } from '../../domain/checkin/answers';
import type { Services } from '../ports';
import { aiOf } from '../ai/ai';

/**
 * AGENTS.md escrito pelo Cérebro (ideia 6 de dezembro). "Escrever AGENTS.md"
 * monta o texto (o Copilot, com as notas do Cérebro e o que o Maestro sabe do
 * repositório; sem IA, as regras) e a pessoa confere e edita num modal.
 * "Mandar para aprovar" guarda um pedido em "Para aprovar"; só o "Aprovar" de
 * lá abre o PR, numa branch própria, sem mexer no clone da pessoa.
 */

export interface AgentsMdHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type AgentsMdActions = Pick<MaestroApi, 'proposeAgentsMd' | 'sendAgentsMd'> & { publishAgentsMd(repositoryId: string, text: string): Promise<void> };

const AI_TIMEOUT_MS = 90_000;

export function agentsMdActions(host: AgentsMdHost): AgentsMdActions {
  const { read, write, services } = host;

  function repositoryOf(snapshot: Snapshot, repositoryId: string) {
    const repository = snapshot.repositories.find((each) => each.id === repositoryId);
    if (!repository) throw new Error(t.dezembro.agentsMd.noRepos);
    const system = snapshot.systems.find((each) => each.repositoryIds.includes(repository.id));
    return { repository, system };
  }

  return {
    async proposeAgentsMd(repositoryId): Promise<AgentsMdProposal> {
      const snapshot = read();
      const { repository, system } = repositoryOf(snapshot, repositoryId);
      const current = repository.localPath ? await services.repos?.readFile?.({ path: repository.localPath, file: AGENTS_MD_PATH }).catch(() => null) : null;
      const facts = agentsMdFacts(snapshot, repository, snapshot.brain, system, current);
      const base = { repositoryId, repository: repository.name, exists: Boolean(current), target: repository.baseBranch };
      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      const now = new Date(host.context().now);
      if (ai?.service.assist && !monthAllowance(snapshot, now)?.over && (!system || system.aiAllowed)) {
        try {
          const answer = await ai.service.assist({ kind: 'agents-md', facts, model: basicModel(snapshot) }, AbortSignal.timeout(AI_TIMEOUT_MS));
          if (answer.credits > 0) {
            const latest = read();
            write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'brain', answer.credits, host.context().now));
          }
          const parsed = typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer;
          const text = cleanAgentsMd(isRecord(parsed) ? parsed['text'] : undefined);
          if (text) return { ...base, text, by: 'ai' };
        } catch {
          // As regras escrevem.
        }
      }
      return { ...base, text: agentsMdByRules(facts), by: 'rules' };
    },

    async sendAgentsMd(repositoryId, text) {
      const snapshot = read();
      const { repository } = repositoryOf(snapshot, repositoryId);
      const clean = cleanAgentsMd(text);
      if (!clean) throw new Error(t.dezembro.agentsMd.empty);
      // Um pedido do mesmo repositório que ainda espera é trocado pelo novo: nunca dois PRs do mesmo arquivo.
      const others = (snapshot.chatRequests ?? []).filter((each) => !(each.kind === 'agents-md' && each.repositoryId === repositoryId && each.status === 'waiting'));
      const request: ChatRequest = { kind: 'agents-md', repositoryId, repository: repository.name, text: clean, id: globalThis.crypto.randomUUID(), at: host.context().now, asked: t.dezembro.agentsMd.open, status: 'waiting', origin: 'brain' };
      write({ ...snapshot, chatRequests: keptChatRequests([request, ...others]) });
    },

    async publishAgentsMd(repositoryId, text) {
      const snapshot = read();
      const { repository } = repositoryOf(snapshot, repositoryId);
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      const commitFile = services.repos?.commitFile?.bind(services.repos);
      const createPullRequest = services.azure?.createPullRequest?.bind(services.azure);
      if (!repository.localPath || !commitFile || !createPullRequest || !org) throw new Error(t.dezembro.agentsMd.noRepos);
      const branch = agentsMdBranch();
      await commitFile({ path: repository.localPath, base: repository.baseBranch, branch, file: { path: AGENTS_MD_PATH, content: text }, message: t.dezembro.agentsMd.prTitle });
      await createPullRequest(org, repository.azureProject, repository.name, { source: branch, target: repository.baseBranch, title: t.dezembro.agentsMd.prTitle, description: t.dezembro.agentsMd.prBody, draft: true });
    },
  };
}
