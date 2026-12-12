import type { ProofState } from '../../domain/proof/model';

/**
 * "Pôr à prova" do exemplo: algumas funções já rodaram (uma falhou da última
 * vez), o ensaio do Teams segurou um post (a chave começa desligada, para o exemplo funcionar como sempre). A conferência começa
 * vazia: o botão roda contra os serviços de mentira.
 */
export function sampleProof(now: Date): ProofState {
  const ago = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();
  return {
    use: {
      'azure-read-cards': { firstOkAt: ago(60 * 24 * 6), lastOkAt: ago(4) },
      'azure-change-card': { firstOkAt: ago(60 * 24 * 5), lastOkAt: ago(60 * 3) },
      'azure-read-pipelines': { firstOkAt: ago(60 * 24 * 6), lastOkAt: ago(6) },
      'azure-pr': { firstOkAt: ago(60 * 24 * 2), lastOkAt: ago(60 * 26) },
      'teams-read': { firstOkAt: ago(60 * 24 * 4), lastOkAt: ago(2) },
      'teams-post': { lastRehearsedAt: ago(35) },
      'aws-alarms': { firstOkAt: ago(60 * 24), lastOkAt: ago(9) },
      'aws-cost': { lastFailAt: ago(60 * 5), lastProblem: 'AccessDeniedException: User is not authorized to perform: ce:GetCostAndUsage' },
      'datadog-monitors': { firstOkAt: ago(60 * 20), lastOkAt: ago(3) },
      copilot: { firstOkAt: ago(60 * 24 * 6), lastOkAt: ago(12) },
    },
    rehearsed: [
      {
        id: 'ens-exemplo-1',
        at: ago(35),
        times: 1,
        target: 'teams',
        feature: 'teams-post',
        title: 'postar no grupo Homologação Portal',
        details: ['Texto: #4812 Desconto no pedido pronto para homologação · Ambiente: homologação · Roteiro com 6 casos (planilha anexa) · Responda aprovado, ou 👍, quando terminar.', 'Arquivo: roteiro-4812.xlsx'],
      },
    ],
  };
}
