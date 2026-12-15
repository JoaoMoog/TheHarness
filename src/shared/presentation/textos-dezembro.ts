import type { SecretKind } from '../domain/review/secret-scan';

/**
 * As palavras das novidades de dezembro (ideias 7 a 12 do levantamento de
 * 15/12/2026): o dossiê no card, segredo no log da pipeline, alertas de
 * segurança, teste de tela que se conserta e os 4 números de entrega.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/* ------------------------------------------------ 8 · segredo no log */

export const logSecretTexts = {
  title: 'Senha ou chave no log da pipeline',
  lead: (kind: string) => `${kind} apareceu no log que o Maestro leu. Quem tem acesso aos logs pode ver esse valor.`,
  where: (step: string, line: number) => `passo “${step}” · linha ${line}`,
  steps: ['Troque a senha ou a chave onde ela foi criada (AWS, Azure, banco…).', 'Marque a variável como secreta na pipeline (o cadeado na biblioteca de variáveis), para o Azure escondê-la no log.'],
  stepsTitle: 'O que fazer',
  open: 'Abrir a pipeline',
  resolved: 'Já resolvi',
  resolvedDone: 'Aviso fechado. Se a chave aparecer de novo, o Maestro avisa.',
  local: 'Procurado neste computador. Nada foi apagado nem mudado no Azure.',
  more: (count: number) => `+ ${count} ${plural(count, 'outro valor', 'outros valores')} no mesmo log`,
  alertTitle: (pipeline: string) => `Senha ou chave no log: ${pipeline}`,
  alertBody: (kind: string, step: string) => `${kind} no passo “${step}”. Troque a chave e marque a variável como secreta.`,
  kind: {
    'aws-key': 'Uma chave de acesso da AWS',
    'aws-secret': 'O segredo de uma chave da AWS',
    'private-key': 'Uma chave privada',
    'connection-string': 'Uma senha de banco (connection string)',
    password: 'Uma senha ou chave',
    'github-token': 'Um token do GitHub',
    'azure-devops-token': 'Um token do Azure DevOps',
    'azure-key': 'Uma chave do Azure Storage ou Service Bus',
    'slack-token': 'Um token do Slack',
    'google-key': 'Uma chave de API do Google',
    'stripe-key': 'Uma chave do Stripe',
    jwt: 'Um token de login (JWT)',
  } satisfies Record<SecretKind, string>,
};

/* ------------------------------------------- 11 · os 4 números de entrega */

const oneDecimal = (value: number): string => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** "3,2 dias", "18 h", "47 min": o tempo no tamanho que se lê. */
export function doraDuration(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${oneDecimal(hours)} h`;
  return `${oneDecimal(hours / 24)} dias`;
}

export const doraTexts = {
  title: 'Os 4 números de entrega',
  intro:
    'Os números da pesquisa DORA: quem mede e entrega em pedaços pequenos é quem ganha com a IA. Tudo sai do que o Maestro já guarda, sem IA. Os últimos 30 dias contra os 30 antes.',
  perWeek: 'Subidas por semana',
  lead: 'Do código até produção',
  failure: 'Deram problema',
  restore: 'Voltar ao normal',
  none: '—',
  hint: {
    perWeek: (count: number) => `${count} ${plural(count, 'Subida no ar', 'Subidas no ar')} no período`,
    lead: (tasks: number) => (tasks === 0 ? 'Sem tarefa com o começo registrado' : `Mediana de ${tasks} ${plural(tasks, 'tarefa', 'tarefas')}, do começo do código até a Subida`),
    failure: (troubled: number, total: number) => `${troubled} de ${total} com rollback, erro em produção ou hotfix logo depois`,
    restore: (count: number) => (count === 0 ? 'Nenhum erro em produção resolvido no período' : `Mediana de ${count} ${plural(count, 'erro em produção', 'erros em produção')}`),
  },
  delta: {
    more: (value: string) => `${value} a mais que nos 30 dias antes`,
    less: (value: string) => `${value} a menos que nos 30 dias antes`,
    same: 'Igual aos 30 dias antes',
    points: (value: number) => `${Math.abs(Math.round(value * 100))} pontos ${value > 0 ? 'a mais' : 'a menos'} que nos 30 dias antes`,
  },
  worst: (troubled: number, system: string) => `${troubled} ${plural(troubled, 'Subida deu problema', 'Subidas deram problema')} em ${system}.`,
  allGood: 'Nenhuma Subida deu problema no período.',
  empty: 'Nenhuma Subida ficou no ar nos últimos 60 dias. Os números aparecem depois da primeira Subida feita pelo Maestro.',
  seeShort: 'Ver as Subidas',
  seeReleases: (label: string) => `Ver as Subidas de “${label}”`,
  modalTitle: (label: string) => `Subidas que contam em “${label}”`,
  modalIntro: (from: string, to: string) => `De ${from} a ${to}.`,
  modalEmpty: 'Nenhuma Subida neste período.',
  trouble: { rollback: 'voltou (rollback)', incident: 'erro em produção', hotfix: 'hotfix logo depois' } as const,
  ok: 'no ar, sem problema',
  tasks: (count: number) => `${count} ${plural(count, 'tarefa', 'tarefas')}`,
  hotfixTag: 'hotfix',
};

/* ------------------------------------------------- 7 · dossiê da tarefa */

export const dossierTexts = {
  title: 'Dossiê da tarefa',
  intro: 'A especificação, o pré-mortem, as decisões e os testes numa página só, anexada ao card. Quem homologa ou herda a tarefa entende o porquê de cada escolha.',
  parts: (count: number) => `${count} de 4 partes com conteúdo`,
  attached: (version: number, when: string) => `v${version} anexada ${when}`,
  notAttached: 'Ainda não foi para o card.',
  outdated: 'Mudou desde o último anexo.',
  open: 'Ver e anexar',
  attach: (version: number) => `Anexar ao card (v${version})`,
  attaching: 'Anexando…',
  done: (file: string) => `${file} anexado ao card.`,
  noCard: 'A tarefa ainda não tem card no Azure: o dossiê vai para o card quando ele existir.',
  nothing: 'Ainda não há o que juntar: escreva a especificação, o roteiro de teste ou responda às perguntas da IA.',
  previous: 'As versões anteriores continuam no card.',
  comment: (file: string, version: number) =>
    version === 1 ? `Dossiê da tarefa anexado (${file}): especificação, pré-mortem, decisões e testes.` : `Dossiê da tarefa atualizado (${file}). A versão anterior continua nos anexos.`,
  history: (file: string) => `Dossiê anexado ao card: ${file}.`,
  approval: (version: number) => `Atualizar o dossiê no card (v${version})`,
  approvalEffect: 'Anexa a versão nova do dossiê ao card do Azure e deixa um comentário. A anterior continua lá.',
  approvalAction: 'Anexar',
  modalIntro: 'Confira o que vai para o card. Nada é enviado antes do clique em “Anexar”.',
  words: {
    title: (card: string) => `Dossiê · ${card}`,
    generated: (when: string, version: number) => `Versão ${version}, gerada pelo Maestro em ${when}`,
    spec: 'Especificação',
    specApproved: 'aprovada',
    specReady: 'rascunho, ainda não aprovada',
    changes: 'O que muda',
    keeps: 'O que não muda',
    done: 'Pronto quando',
    steps: 'O plano',
    premortem: (release: string) => `Pré-mortem da Subida ${release}`,
    likelihood: { high: 'chance alta', medium: 'chance média', low: 'chance baixa' },
    how: 'Como perceber',
    plan: 'O que fazer',
    decisions: 'Decisões',
    decisionFrom: { answer: 'resposta a uma pergunta da IA', correction: 'correção da pessoa', edit: 'ajuste da pessoa', taught: 'ensinado ao Maestro', spec: 'pedido na especificação' },
    tests: 'Testes',
    acceptance: 'Critérios de aceite',
    cases: 'Roteiro de teste',
    expected: 'Esperado',
    result: { waiting: 'Homologação em andamento', approved: 'Homologação aprovada', rejected: 'Homologação reprovada' },
    counts: (passed: number, failed: number) => `${passed} ${plural(passed, 'caso passou', 'casos passaram')}, ${failed} ${plural(failed, 'falhou', 'falharam')}`,
    by: (who: string) => `por ${who}`,
    empty: 'Nada registrado ainda.',
    footer: 'Gerado pelo Maestro neste computador. Cada atualização vira um anexo novo; as versões anteriores ficam no card.',
  },
};

/* ------------------------------------------ 9 · alertas de segurança */

export const securityTexts = {
  title: 'Alertas de segurança do Azure',
  intro: 'O que a segurança avançada do Azure achou nos arquivos que esta tarefa mexe e nas bibliotecas do repositório. Só leitura.',
  check: 'Conferir alertas',
  checking: 'Conferindo…',
  checkedAt: (when: string) => `Conferido ${when}`,
  never: 'Ainda não conferido nesta tarefa.',
  none: 'Nenhum alerta aberto nos arquivos desta tarefa nem nas bibliotecas.',
  off: (repos: string) => `Sem segurança avançada ligada em ${repos} (ou sem permissão de ver os alertas).`,
  allOff: 'A segurança avançada do Azure não está ligada nos repositórios desta tarefa. Quando a empresa ligar, os alertas aparecem aqui.',
  others: (count: number) => `+ ${count} ${plural(count, 'alerta', 'alertas')} em outros arquivos, no Azure.`,
  type: { code: 'código', dependency: 'biblioteca', secret: 'segredo' } as const,
  severity: { critical: 'crítica', high: 'alta', medium: 'média', low: 'baixa' } as const,
  devOnly: 'só desenvolvimento',
  at: (file: string, line?: number) => (line === undefined ? file : `${file}, linha ${line}`),
  ask: 'Pedir correção',
  asked: 'Correção pedida: aprove em “Para aprovar”.',
  started: 'O agente está corrigindo este alerta.',
  cancel: 'Desistir',
  open: 'Abrir no Azure',
  why:
    'A correção é feita pelo agente deste computador, com o seu Copilot, e abre um PR para você revisar. O Copilot Autofix do Azure fica de fora: ele roda numa pipeline da Microsoft e cobra créditos à parte na assinatura do Azure.',
  noFix: 'Para pedir correção, a IA precisa poder ler o código deste sistema e o repositório precisa estar neste computador.',
  approval: (title: string) => `Corrigir alerta de segurança: ${title}`,
  approvalEffect: 'O agente corrige neste computador, pelo seu Copilot, e abre um PR para revisão. Nada junta sozinho.',
  prIntro: (title: string, severity: string) => `Correção do alerta de segurança do Azure: ${title} (gravidade ${severity}).`,
  history: { asked: (title: string) => `Correção pedida para o alerta de segurança: ${title}.`, started: (title: string) => `O agente começou a corrigir o alerta: ${title}.` },
  problem: (detail: string) => `Não deu para ler os alertas: ${detail}`,
};

/* --------------------------------------- 10 · teste de tela que se conserta */

export const screenTestTexts = {
  detected: (file: string) => `Quebrou um teste de tela: ${file}`,
  heal: 'Consertar o teste de tela',
  healHint: 'O agente lê o teste e a tela, muda só o teste e roda ele aqui até passar. Se a tela quebrou de verdade, ele não mexe e avisa que é bug.',
  healNamed: (title: string) => `Consertar o teste de tela da tarefa ${title}`,
  approval: (file: string) => `Consertar teste de tela: ${file}`,
  approvalEffect: 'O agente conserta o teste neste computador, pelo seu Copilot, roda só esse teste e, se passar, abre um PR para revisão.',
  problem: {
    'screen-broken': 'O agente acha que a tela quebrou de verdade, não o teste: nada foi mudado. Vale abrir um bug com o que ele explicou abaixo.',
    'screen-not-passing': 'O agente mudou o teste, mas ele ainda não passa neste computador: nada foi enviado. Veja abaixo o que ele explicou.',
  },
  prIntro: (file: string) => `**Conserto do teste de tela ${file}.** Rodou e passou no computador de quem aprovou.`,
  history: (file: string) => `O agente começou a consertar o teste de tela ${file}.`,
};
