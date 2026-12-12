import type { AgentJobKind } from '../domain/ai/parallel';

/**
 * As palavras do grupo "em paralelo" (`t.parallel`): vários agentes ao mesmo
 * tempo, ambiente de teste por PR, fatiar o card grande, o plano da semana e
 * o primeiro dia de quem chega. Mesmas regras da casa: frases curtas, botões
 * dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const parallelTexts = {
  /* -------------------------------------------- vários agentes ao mesmo tempo */
  queue: {
    title: 'Agentes ao mesmo tempo',
    intro: 'Os trabalhos longos dos agentes (bug, revisão, conflito, roteiro) andam juntos até o limite. Cada um trabalha na sua cópia do repositório, e nunca dois na mesma tarefa. O que passa do limite espera na fila.',
    limitLabel: 'Quantos ao mesmo tempo',
    limitHint: 'Mais agentes juntos gastam os créditos do dia mais rápido e pesam mais no computador. 3 é um bom começo.',
    slots: (used: number, limit: number) => `${used} de ${limit} ${plural(limit, 'vaga', 'vagas')} em uso`,
    waitingCount: (count: number) => plural(count, '1 na fila', `${count} na fila`),
    running: 'Trabalhando',
    waiting: 'Esperando vaga',
    free: 'Vaga livre',
    empty: 'Nenhum agente automático trabalhando agora. Eles entram sozinhos quando aparece um bug pré-validado, um comentário de revisão, um conflito com a dev ou uma tarefa em homologação.',
    since: (ago: string) => `desde ${ago}`,
    waitingSince: (ago: string) => `esperando ${ago}`,
    kind: {
      review: 'Resposta à revisão',
      branch: 'Conflito com a dev',
      bug: 'Agente de bug',
      testPlan: 'Roteiro de teste',
    } satisfies Record<AgentJobKind, string>,
    options: (count: number) => plural(count, '1 agente', `${count} agentes`),
    saved: (count: number) => `Agora até ${plural(count, '1 agente trabalha', `${count} agentes trabalham`)} ao mesmo tempo.`,
  },
};
