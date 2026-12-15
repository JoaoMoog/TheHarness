import type { QuestionGroupId } from '../domain/settings/questions';
import type { RoomBlockId, RoomMode } from '../domain/control/layout';

/**
 * As palavras das perguntas dos Ajustes (`t.questions`) e do "Sala do meu
 * jeito" (`t.roomLayout`). Mesmas regras da casa: frases curtas, a pergunta
 * como a pessoa faria, e cada resposta dizendo o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const dollars = (value: number): string => `US$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const questionTexts = {
  title: 'Como o Maestro trabalha para você',
  intro: 'Cada resposta já vem com um bom padrão.',
  group: {
    ai: 'Inteligência artificial',
    quality: 'Qualidade antes da homologação',
    spend: 'Quanto gastar com a IA',
    health: 'Produção depois de uma Subida',
    requests: 'Pedidos e voz',
  } satisfies Record<QuestionGroupId, string>,
  ask: {
    RESUMO_IA: 'A IA resume as novidades e diz por onde começar?',
    BUILD_CORRECAO_IA: 'Quando o build da sua tarefa quebra, a IA corrige?',
    REVISAO_IA: 'A IA revisa o pull request antes de uma subida?',
    IA_ORCAMENTO_MES: 'Quanto a IA pode gastar por mês?',
    COPILOT_LIMITE_DIA: 'Quanto de Copilot o Maestro pode gastar sozinho por dia?',
    COPILOT_LIMITE_CREDITOS: 'Quanto uma pré-validação pode gastar, no máximo?',
    SAUDE_JANELA_MINUTOS: 'Por quanto tempo vigiar produção depois de uma Subida?',
    SAUDE_LIMITE_ERROS: 'Quantos erros nos logs contam como produção com problema?',
    TEAMS_CARD: 'Quando uma mensagem do Teams vira pedido, o card é criado como?',
    POLLY_VOZ: 'Qual voz lê as perguntas do check-in?',
    CRITERIOS_VIRAM_TESTES: 'Os critérios de aceite viram testes antes do código?',
    PRONTO_ANTES_HML: 'A lista de "pronto" segura a subida para homologação?',
    PR_LIMITE_LINHAS: 'A partir de quantas linhas um PR é grande demais?',
    TESTES_DO_QUE_MUDOU: 'Na revisão, os testes do que mudou rodam primeiro?',
    REVISAO_PELO_RISCO: 'A revisão pede mais ou menos gente conforme o risco?',
    REVISAO_RISCO_BAIXO_ATE: 'Até que nota de risco a mudança é de risco baixo?',
    REVISAO_RISCO_ALTO_DESDE: 'A partir de que nota de risco pedir duas pessoas?',
  } as Record<string, string>,
  why: {
    RESUMO_IA: 'Vão para a IA só títulos e textos de cards, nunca código.',
    BUILD_CORRECAO_IA: 'Quando a pipeline quebra por erro no código ou num teste.',
    REVISAO_IA: 'Ela lê o que o pull request muda e comenta no Azure DevOps.',
    IA_ORCAMENTO_MES: 'Em dólares, tudo o que o seu Copilot gasta. Acabou, o Automático pausa; o que você pede com um clique continua. 0 é sem orçamento.',
    COPILOT_LIMITE_DIA: 'Vale só para o que o Automático faz sozinho. O que você pede com um clique não conta.',
    COPILOT_LIMITE_CREDITOS: 'O motor do Copilot não aceita menos de 30 créditos.',
    SAUDE_JANELA_MINUTOS: 'O Maestro olha os alarmes e os logs de produção na AWS. 0 desliga.',
    SAUDE_LIMITE_ERROS: 'Menos que isso é produção pedindo atenção; mais é produção com problema.',
    TEAMS_CARD: 'A IA escolhe o tipo do card (Bug, User Story, Feature...).',
    POLLY_VOZ: 'Quando a AWS está conectada. Sem ela, a voz deste computador lê.',
    CRITERIOS_VIRAM_TESTES: 'Cenários "dado que, quando, então" e testes que ainda falham; quem programa faz até passarem.',
    PRONTO_ANTES_HML: 'A lista de cada tipo de card fica logo abaixo, em "O que é pronto".',
    PR_LIMITE_LINHAS: 'Arquivos de lock e gerados não contam. Acima disso, o Maestro avisa e a IA sugere como dividir.',
    TESTES_DO_QUE_MUDOU: 'Responde em minutos. A suíte inteira roda logo depois, como antes.',
    REVISAO_PELO_RISCO: 'Usa a nota de risco (0 a 100) e o que a mudança mexe: banco e segurança pedem sempre duas pessoas.',
    REVISAO_RISCO_BAIXO_ATE: 'Abaixo disso, com testes verdes, bastam a revisão da IA e um ok rápido.',
    REVISAO_RISCO_ALTO_DESDE: 'Daí para cima, o PR pede duas pessoas obrigatórias.',
  } as Record<string, string>,
  answer: {
    RESUMO_IA: { ligado: 'Sim, resume', desligado: 'Não, mostra a lista na ordem' },
    BUILD_CORRECAO_IA: { propor: 'Pede o meu ok em "Para aprovar" (ou eu clico em "Corrigir com a IA")', fazer: 'Sim, sozinha: corrige e abre o PR sem me perguntar', desligada: 'Não' },
    REVISAO_IA: { bloquear: 'Sim, e segura o PR se achar um problema sério', avisar: 'Sim, mas só comenta', desligada: 'Não revisa' },
    TEAMS_CARD: { propor: 'Fica em "Para aprovar" e eu crio com um clique', fazer: 'O Maestro cria o card no board sozinho' },
    POLLY_VOZ: { Camila: 'Camila', Carolina: 'Carolina (nova)', Vitoria: 'Vitória', Leo: 'Leo (nova)', Thiago: 'Thiago' },
    CRITERIOS_VIRAM_TESTES: { 'ao-comecar': 'Sim, quando a tarefa começa', propor: 'Só quando eu pedir', desligado: 'Não' },
    PRONTO_ANTES_HML: { bloquear: 'Sim: só sobe com a lista completa', avisar: 'Mostra o que falta, mas deixa subir', desligado: 'Não usar a lista' },
    TESTES_DO_QUE_MUDOU: { ligado: 'Sim, e a suíte inteira roda depois', desligado: 'Não, só a suíte inteira' },
    REVISAO_PELO_RISCO: { ligada: 'Sim: pouco risco pede menos, muito risco pede duas pessoas', desligada: 'Não: as regras do repositório decidem' },
  } as Record<string, Record<string, string>>,
  unit: {
    credits: (value: number) => `${plural(value, '1 crédito', `${value} créditos`)} (${dollars(value / 100)})`,
    minutes: (value: number) => (value === 0 ? 'Desligado: não vigia' : value < 60 || value % 60 !== 0 ? plural(value, '1 minuto', `${value} minutos`) : plural(value / 60, '1 hora', `${value / 60} horas`)),
    errors: (value: number) => plural(value, '1 erro', `${value} erros`),
    dollars: (value: number) => (value === 0 ? 'Sem orçamento' : `${dollars(value)} por mês`),
    lines: (value: number) => plural(value, '1 linha', `${value.toLocaleString('pt-BR')} linhas`),
    points: (value: number) => `nota ${value} de 100`,
  },
  unitWord: { credits: 'créditos', minutes: 'minutos', errors: 'erros', dollars: 'dólares (US$)', lines: 'linhas', points: 'pontos' },
  isDefault: 'padrão',
  backToDefault: 'Voltar ao padrão',
  backToDefaultNamed: (question: string) => `Voltar ao padrão: ${question}`,
  saved: 'Resposta salva.',
  /** O "Ouvir" da voz do Polly: 5 segundos com números, data e hora, onde as vozes novas mais se diferenciam. */
  hear: {
    action: 'Ouvir 5 segundos',
    stop: 'Parar',
    sample: 'Bom dia! Hoje, terça, 16 de dezembro, às 14h30, sobe a versão 2.3 de Pagamentos, com 4 cards e 1 script de banco.',
    noAws: 'Conecte a AWS em Conexões para ouvir: sem ela, quem lê é a voz deste computador.',
    failed: 'A AWS não leu agora. Confira a conexão da AWS em Conexões.',
  },
  restored: 'Voltou ao padrão.',
  problem: {
    'not-a-number': (min: number, max: number) => `Escreva um número inteiro de ${min} a ${max}.`,
    'not-an-option': 'Escolha uma das respostas.',
    empty: 'Escreva um número, ou use Voltar ao padrão.',
  },
  advancedTitle: 'Avançado',
  advancedIntro:
    'Mexa aqui só se a TI pedir ou se algo das Conexões não deu certo. O que tem pergunta em Geral muda aqui também.',
};

export const roomLayoutTexts = {
  open: 'Personalizar',
  title: 'Sala do meu jeito',
  intro: 'Escolha o que aparece na Sala e em que ordem. Fica guardado neste computador.',
  mode: 'Jeito da Sala',
  modes: {
    simple: 'Simples',
    complete: 'Completa',
    custom: 'Do meu jeito',
  } satisfies Record<RoomMode, string>,
  modeHint: {
    simple: 'Só suas tarefas, os pedidos e as próximas Subidas.',
    complete: 'Tudo o que a Sala sabe mostrar.',
    custom: 'Os blocos que você escolheu, na ordem que você deixou.',
  } satisfies Record<RoomMode, string>,
  column: { top: 'No topo', side: 'Na coluna da esquerda', main: 'Na área principal' },
  block: {
    stats: 'Os números de agora',
    needsMe: 'Agora · a coisa mais importante e as próximas',
    tasks: 'Minhas tarefas e pedidos',
    team: 'O time agora',
    checkin: 'Check-in com o Maestro',
    myDay: 'Meu dia',
    incidents: 'Erros em produção',
    services: 'Serviços no Datadog',
    awsCost: 'Custo da AWS',
    timeline: 'Linha do tempo das Subidas',
    feed: 'Fluxo ao vivo',
    health: 'Saúde por repositório',
    forecasts: 'Projetos',
  } satisfies Record<RoomBlockId, string>,
  show: (name: string) => `Mostrar: ${name}`,
  up: (name: string) => `Subir: ${name}`,
  down: (name: string) => `Descer: ${name}`,
  reset: 'Voltar ao padrão',
  done: 'Pronto',
  hiddenCount: (count: number) => plural(count, '1 bloco escondido', `${count} blocos escondidos`),
  showAll: 'Mostrar tudo',
};
