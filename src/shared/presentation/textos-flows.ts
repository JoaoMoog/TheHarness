import type { FlowAgentId, FlowRun, FlowStepStatus, WorkKind } from '../domain/ai/model';
import type { FlowTexts } from '../domain/ai/flows';

/**
 * As palavras dos fluxos de agentes, do jeito de cada agente e da equipe
 * trabalhando ao vivo (`t.flows`). Mesmas regras da casa: frases curtas,
 * botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

const outcome: FlowTexts = {
  read: 'Leu o código e disse onde mexer.',
  notRead: 'Não terminou de ler o código.',
  reproduced: 'O problema acontece no código.',
  notReproduced: 'Não terminou de seguir o cenário.',
  didNotHappen: 'O código já parece fazer o que o pedido quer. Parei antes de corrigir para você olhar.',
  unclear: 'Faltou informação para dizer se o problema acontece. Parei para você olhar.',
  notFixed: 'Não terminou a correção.',
  noChange: 'Não mudou nada: não deu para corrigir com segurança.',
  fixed: (pullRequests) => `Corrigiu e abriu ${plural(pullRequests, 'o pull request', `${pullRequests} pull requests`)} como rascunho.`,
  nothingToReview: 'Não havia correção para revisar.',
  reviewOff: 'A revisão da IA está desligada (REVISAO_IA).',
  notReviewed: 'Não terminou a revisão.',
  approved: 'Revisou e não achou problema.',
  changes: 'A revisão achou o que ajustar. Parei para você olhar.',
  noPlan: 'Não terminou o roteiro de teste.',
  notCloudChecked: 'Não terminou de conferir o CloudFormation.',
  plan: (cases) => `Escreveu o roteiro com ${plural(cases, '1 caso', `${cases} casos`)}.`,
};

export const flowTexts = {
  outcome,

  kind: { bug: 'Bug', feature: 'Feature', other: 'Outro trabalho' } satisfies Record<WorkKind, string>,
  kindLong: {
    bug: 'Para cards de bug: algo que não funciona.',
    feature: 'Para cards de feature: algo novo no sistema.',
    other: 'Para o resto: ajustes, tarefas técnicas, dúvidas.',
  } satisfies Record<WorkKind, string>,

  /** O nome de cada agente dentro de um fluxo de feature, onde o Corretor desenvolve. */
  stepName: (agent: FlowAgentId, kind: WorkKind, names: Record<FlowAgentId, string>): string => (agent === 'fixer' && kind === 'feature' ? 'Desenvolvedor' : names[agent]),
  /** O que cada agente faz num passo do fluxo, em poucas palavras. */
  stepDoes: {
    prevalidator: 'Lê o código e diz onde mexer',
    reproducer: 'Confirma que o problema acontece',
    fixer: 'Muda o código e abre o pull request rascunho',
    'code-reviewer': 'Revisa o pull request',
    cloudformation: 'Confere o CloudFormation e o rascunho da subida na AWS',
    tester: 'Escreve o roteiro de teste',
  } satisfies Record<FlowAgentId, string>,

  status: {
    pending: 'Na fila',
    running: 'Trabalhando',
    waiting: 'Esperando você',
    done: 'Feito',
    skipped: 'Pulado',
    failed: 'Não terminou',
  } satisfies Record<FlowStepStatus, string>,
  runStatus: {
    running: 'Rodando',
    waiting: 'Esperando você',
    done: 'Terminou',
    stopped: 'Parado',
    failed: 'Parou num passo',
  } satisfies Record<FlowRun['status'], string>,
  waitForMeNote: 'Este passo espera o seu "Pode seguir".',
  reused: 'Já estava pronto na tarefa: aproveitei.',
  interrupted: 'O app fechou no meio do fluxo.',
  stoppedByYou: 'Você parou o fluxo.',
  history: {
    started: (name: string) => `Agentes começaram: ${name}.`,
    finished: (name: string) => `${name} terminou.`,
    stopped: (name: string) => `${name} parado.`,
  },

  /* ------------------------------------------------ "Fazer agora" pergunta */
  ask: {
    title: 'Deixar os agentes fazerem?',
    intro: (kind: string) => `Este card parece ser ${kind.toLowerCase()}. Os agentes podem fazer o trabalho em sequência, e você acompanha cada passo.`,
    flowLabel: 'Fluxo',
    run: 'Deixar os agentes fazerem',
    myself: 'Eu mesmo faço',
    dontAsk: 'Não perguntar de novo ao clicar em "Fazer agora"',
    nothingApproves: 'Nenhum agente aprova, junta ou sobe nada: o pull request abre como rascunho e fica com você.',
    edit: 'Editar fluxos',
    started: (name: string) => `${name} começou. Acompanhe na tarefa ou na tela Agentes.`,
    already: 'Os agentes já estão trabalhando nesta tarefa.',
  },

  /* ---------------------------------------------------- o painel na tarefa */
  task: {
    title: 'Fluxo de agentes',
    none: 'Nenhum fluxo rodou nesta tarefa ainda. Um fluxo põe os agentes para trabalhar em sequência, do jeito que o tipo do card pede.',
    run: (name: string) => `Rodar ${name.toLowerCase()}`,
    runAgain: 'Rodar de novo',
    stop: 'Parar fluxo',
    resume: 'Pode seguir',
    retry: 'Tentar de novo',
    step: (index: number, total: number) => `Passo ${index} de ${total}`,
    elapsed: (minutes: number) => (minutes < 1 ? 'agora há pouco' : `há ${minutes} min`),
  },

  /* ------------------------------------------------- a equipe trabalhando */
  live: {
    title: 'Trabalhando agora',
    intro: 'Quem está em qual tarefa, e em que passo. Atualiza sozinho.',
    idle: 'Livre',
    onTask: (card: string) => `Em ${card}`,
    nobody: 'Nenhum agente está trabalhando agora. Clique em "Fazer agora" num card para deixar os agentes fazerem.',
    team: 'A equipe',
    flows: (count: number) => plural(count, '1 fluxo rodando', `${count} fluxos rodando`),
    open: 'Abrir tarefa',
    alone: 'Sem fluxo: pelo botão da tarefa ou sozinho',
  },

  /* ----------------------------------------------------- editar os fluxos */
  editor: {
    title: 'Fluxos de agentes',
    intro: 'Cada tipo de card tem a sua sequência de agentes. Ao clicar em "Fazer agora", o app mostra o fluxo do tipo do card e pergunta se você quer deixar os agentes fazerem.',
    edit: 'Editar',
    save: 'Salvar fluxo',
    cancel: 'Cancelar',
    name: 'Nome do fluxo',
    kind: 'Vale para',
    steps: 'Passos, em ordem',
    add: 'Adicionar passo',
    addAgent: 'Agente do passo novo',
    up: (name: string) => `Subir ${name}`,
    down: (name: string) => `Descer ${name}`,
    remove: (name: string) => `Tirar ${name}`,
    waitForMe: 'Esperar meu ok antes',
    waitShort: 'Espera seu ok',
    restore: 'Voltar aos fluxos de fábrica',
    restored: 'Fluxos de fábrica de volta.',
    saved: 'Fluxo salvo.',
    empty: 'Um fluxo precisa de ao menos um passo.',
    askOnFocus: 'Perguntar ao clicar em "Fazer agora"',
    custom: 'Mudado por você',
  },

  /* ----------------------------------------------------- o jeito do agente */
  guide: {
    edit: (name: string) => `Editar ${name}`,
    editShort: 'Editar',
    title: (name: string) => `O jeito do ${name}`,
    baseTitle: 'Modelo padrão de todos os agentes',
    baseButton: 'Modelo padrão',
    baseIntro: 'Vale para todos os agentes, antes do texto de cada um. Uma regra por linha.',
    agentIntro: 'Uma regra por linha. O modelo padrão vale antes destas regras.',
    does: 'O que ele deve fazer',
    avoid: 'O que ele não deve fazer',
    preview: 'Como vai para a IA',
    fromBase: 'Do modelo padrão',
    save: 'Salvar',
    restore: 'Voltar ao texto de fábrica',
    saved: 'Texto do agente salvo.',
    baseSaved: 'Modelo padrão salvo.',
    custom: 'Texto seu',
    locks: 'As travas do app continuam valendo por cima: só ler quando é para ler, nunca aprovar ou subir nada.',
    rules: (count: number) => plural(count, '1 regra', `${count} regras`),
  },
};
