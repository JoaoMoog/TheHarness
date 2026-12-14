import type { AutoAgentId, AutoMode } from '../domain/ai/autopilot';
import type { CardMessageKind } from '../domain/model';

/**
 * As palavras dos agentes automáticos, num arquivo só delas (`t.autopilot`).
 * Mesmas regras da casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const autopilotTexts = {
  /** A tela Agentes: o que cada agente faz sozinho. */
  panel: {
    title: 'O que os agentes fazem sozinhos',
    intro: 'Cada agente trabalha sem você pedir. "Fazer" faz e conta na tarefa; "Propor" deixa pronto para você confirmar; "Desligado" fica só no botão, como antes. Nada aqui aprova pull request nem sobe para produção.',
    budget: 'Tudo o que eles gastam de IA conta no limite do dia do Automático.',
    mode: { fazer: 'Fazer', propor: 'Propor', desligado: 'Desligado' } satisfies Record<AutoMode, string>,
    modeLabel: (name: string) => `Modo do agente: ${name}`,
    names: {
      bug: 'Agente de bug',
      flaky: 'Pipeline instável',
      prReplies: 'Resposta à revisão',
      cardMessages: 'Recados do card',
      branchSync: 'Branch em dia com a dev',
      testPlan: 'Roteiro em homologação',
      releasePlan: 'Subida sugerida',
      stoppedNote: '"Onde parei" sozinho',
      commitMessage: 'Mensagem de commit',
      driftBack: 'Levar para a dev',
    } satisfies Record<AutoAgentId, string>,
    does: {
      bug: {
        fazer: 'Um card de bug pré-validado é seguido pelo código e, se o problema acontece, a correção vai num pull request rascunho.',
        propor: 'Um card de bug pré-validado é seguido pelo código (só no seu computador). A correção, com o PR rascunho, espera o seu ok em "Para aprovar".',
        desligado: 'Validar e corrigir só pelos botões da tarefa.',
      },
      flaky: {
        fazer: 'Quando a pipeline quebra por instabilidade ou infraestrutura (e não pelo código), ela roda de novo uma vez antes de te chamar.',
        propor: 'Quando a pipeline quebra por instabilidade ou infraestrutura, rodar de novo espera o seu ok em "Para aprovar".',
        desligado: 'A falha só é explicada; rodar de novo é com você.',
      },
      prReplies: {
        fazer: 'Comentários novos dos revisores no seu pull request: a IA ajusta a branch, envia e responde cada conversa.',
        propor: 'A IA prepara os ajustes e as respostas. Você confere e manda com um clique.',
        desligado: 'Os comentários ficam no Azure, para você.',
      },
      cardMessages: {
        fazer: 'Comentários de outras pessoas no card: respostas viram critérios, pedidos viram pendências e perguntas ganham um rascunho de resposta (que só vai com o seu clique).',
        propor: 'A IA lê os comentários e sugere o que fazer com cada um. Você aplica.',
        desligado: 'Os comentários ficam só no Azure.',
      },
      branchSync: {
        fazer: 'A branch da tarefa recebe a dev sozinha quando não há conflito. Com conflito, a IA resolve numa pasta à parte e aplica. Nada é enviado.',
        propor: 'Com conflito, a IA deixa a resolução pronta. Você usa com um clique.',
        desligado: 'Só o aviso e o botão "Atualizar com a dev".',
      },
      testPlan: {
        fazer: 'Chegou em homologação: o especialista em teste escreve o roteiro e anexa ao card.',
        propor: 'Chegou em homologação: o roteiro é escrito. Anexar ao card é com você.',
        desligado: 'O roteiro só pelo botão da tarefa.',
      },
      releasePlan: {
        fazer: '',
        propor: 'Em Subidas, a próxima Subida já vem montada: as tarefas aprovadas e a melhor hora, fora do congelamento. Você confirma.',
        desligado: 'Você monta a Subida do zero.',
      },
      stoppedNote: {
        fazer: 'Quando você troca de tarefa sem dizer onde parou, a IA escreve pelo que a branch mudou. Dá para corrigir.',
        propor: '',
        desligado: '"Onde parei" só quando você escreve.',
      },
      commitMessage: {
        fazer: '"Enviar alterações" grava o que estava sem commit, com a mensagem escrita pela IA, antes de enviar.',
        propor: '',
        desligado: 'O que estiver sem commit fica para trás.',
      },
      driftBack: {
        fazer: 'Um hotfix que está em produção e falta na dev ganha sozinho o pull request de volta.',
        propor: 'O pull request de volta espera o seu ok em "Para aprovar" (ou o botão "Levar para a dev").',
        desligado: '',
      },
    } satisfies Record<AutoAgentId, Record<AutoMode, string>>,
  },

  bug: {
    prReproduced: (explanation: string) => `**O agente de bug confirmou o problema pelo código.** ${explanation}`,
    prFooter: 'Aberto sozinho pelo Maestro (agente de bug), como rascunho. Nada junta sem alguém revisar e aprovar.',
    history: {
      reproduce: 'Card de bug: a IA começou a seguir o cenário sozinha.',
      fix: 'O problema acontece: a IA começou a corrigir sozinha, num pull request rascunho.',
    },
    draft: 'Rascunho',
    auto: 'Começou sozinha: agente de bug',
  },

  flaky: {
    history: (pipeline: string) => `A pipeline ${pipeline} quebrou por instabilidade: rodou de novo sozinha.`,
    retried: 'Rodou de novo sozinha',
    retry: 'Repetição automática',
  },

  testPlan: {
    notWritten: 'O roteiro de teste não ficou pronto. Tente de novo pela tarefa.',
    history: {
      auto: 'Chegou em homologação: o especialista em teste começou o roteiro sozinho.',
      attached: 'O roteiro foi anexado ao card sozinho.',
      sent: 'O roteiro de teste foi enviado ao cliente pelo card. Esperando o resultado.',
    },
  },

  prReplies: {
    title: 'Resposta à revisão',
    reading: 'Lendo os comentários dos revisores…',
    preparing: 'Preparando a branch do pull request…',
    fixing: 'A IA está ajustando o que os revisores pediram…',
    sending: 'Enviando os ajustes e respondendo…',
    ready: (count: number) => plural(count, 'A resposta a 1 comentário está pronta.', `As respostas a ${count} comentários estão prontas.`),
    done: (count: number) => plural(count, 'Respondeu 1 comentário no Azure.', `Respondeu ${count} comentários no Azure.`),
    send: 'Enviar ajustes e respostas',
    sentToast: 'Ajustes enviados e comentários respondidos.',
    changed: 'mudou o código',
    onlyReply: 'só resposta',
    failed: 'A resposta à revisão não terminou.',
    footer: '_(respondido pelo Maestro)_',
    commit: (count: number) => plural(count, 'Ajuste pedido na revisão', `Ajustes pedidos na revisão (${count} comentários)`),
    history: {
      ready: (count: number) => plural(count, 'A IA preparou a resposta a 1 comentário da revisão.', `A IA preparou a resposta a ${count} comentários da revisão.`),
      done: (count: number) => plural(count, 'A IA respondeu 1 comentário da revisão.', `A IA respondeu ${count} comentários da revisão.`),
    },
  },

  cardMessages: {
    title: 'Recados do card',
    kind: { answer: 'Resposta', request: 'Pedido', question: 'Pergunta', info: 'Aviso' } satisfies Record<CardMessageKind, string>,
    apply: 'Aplicar',
    applied: 'Aplicado',
    reply: 'Responder no card',
    replied: 'Respondido',
    dismiss: 'Deixar de lado',
    newCriteria: 'Critérios novos',
    newPending: 'Vira pendência',
    draft: 'Rascunho de resposta',
    by: (who: string) => `de ${who}`,
    count: (count: number) => plural(count, '1 recado novo no card', `${count} recados novos no card`),
    history: {
      applied: (who: string) => `Recado de ${who} no card aplicado à tarefa.`,
      replied: (who: string) => `Resposta a ${who} enviada no card.`,
    },
  },

  branchSync: {
    merged: (base: string) => `A branch recebeu a ${base} sozinha (só neste computador).`,
    resolving: 'A IA está resolvendo o conflito com a dev numa pasta à parte…',
    ready: (count: number) => plural(count, 'A IA resolveu o conflito em 1 arquivo.', `A IA resolveu o conflito em ${count} arquivos.`),
    apply: 'Usar a resolução da IA',
    applied: 'A resolução da IA entrou na branch (só neste computador). Confira e envie.',
    message: (base: string) => `Junta a ${base} na branch da tarefa (conflito resolvido pelo Maestro)`,
    problem: {
      unresolved: (files: readonly string[]) => `A IA não conseguiu resolver tudo: ${files.join(', ')}.`,
      moved: 'A branch mudou depois que a IA resolveu. Vou resolver de novo na próxima conferida.',
      dirty: 'Há arquivos mudados na branch aberta. Grave ou guarde antes de usar a resolução.',
    },
    history: {
      merged: (repository: string, base: string) => `${repository}: a branch recebeu a ${base} sozinha.`,
      resolved: (repository: string) => `${repository}: a IA resolveu o conflito com a dev.`,
      applied: (repository: string) => `${repository}: a resolução da IA entrou na branch.`,
    },
  },

  releasePlan: {
    title: 'Subida sugerida',
    intro: 'Montada pelo app com o que já foi aprovado em homologação, no primeiro horário bom fora do congelamento.',
    when: (time: string) => `Sugestão: ${time}`,
    tasks: (count: number) => plural(count, '1 tarefa pronta', `${count} tarefas prontas`),
    waiting: (count: number) => plural(count, '1 tarefa espera o de acordo', `${count} tarefas esperam o de acordo`),
    use: 'Montar esta Subida',
    none: 'Nenhuma tarefa aprovada em homologação esperando produção.',
    why: {
      morning: 'De manhã, em dia útil: o time está aí se algo der errado.',
      unfrozen: 'Fora das janelas de congelamento.',
    },
  },

  stoppedNote: {
    byAi: 'Escrito pela IA pelo que a branch mudou',
  },

  commitMessage: {
    fallback: (title: string) => `Trabalho em andamento: ${title}`,
  },

  driftBack: {
    history: (sha: string) => `O commit ${sha.slice(0, 8)} falta na dev: o pull request de volta foi aberto sozinho.`,
  },
} as const;
