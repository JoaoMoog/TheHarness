import type { AloneKind } from '../domain/control/consent';
import type { PrEnvStop } from '../domain/delivery/pr-environments';

/**
 * As palavras de "Para aprovar" no sino (`t.consent`): o que o Maestro faria
 * sozinho e agora espera o ok, o que cada aprovação vai fazer lá fora, e a
 * lista de "Deixar rodar sozinho". Frases curtas; o botão diz o que acontece.
 */

const plural = (count: number, one: string, many: string): string => `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`;

export const consentTexts = {
  tab: 'Para aprovar',
  tabCount: (count: number) => plural(count, 'coisa para aprovar', 'coisas para aprovar'),
  intro: 'Nada sai do Maestro sem o seu ok: PR, card, comentário, post no Teams, pipeline. Veja o que cada um vai fazer e aprove ou recuse.',
  empty: 'Nada esperando aprovação. Quando o Maestro quiser fazer algo lá fora, aparece aqui primeiro.',
  selectAll: 'Selecionar todos desta página',
  selectOne: (title: string) => `Selecionar: ${title}`,
  selected: (count: number) => plural(count, 'selecionado', 'selecionados'),
  approveSelected: (count: number) => `Aprovar ${count}`,
  rejectSelected: (count: number) => `Recusar ${count}`,
  approve: 'Aprovar',
  reject: 'Recusar',
  open: 'Abrir',
  whatHappens: 'O que vai acontecer',
  approvedMany: (count: number) => plural(count, 'aprovado.', 'aprovados.'),
  rejectedMany: (count: number) => plural(count, 'recusado. Não volta, a não ser que mude.', 'recusados. Não voltam, a não ser que mudem.'),
  someFailed: (count: number) => plural(count, 'não deu certo agora. Ele continua na lista.', 'não deram certo agora. Eles continuam na lista.'),

  /** O título e o que cada proposta nova vai fazer. */
  item: {
    bugFix: 'Corrigir o bug reproduzido',
    buildFix: (pipeline: string) => `Corrigir o build quebrado (${pipeline})`,
    flaky: (pipeline: string) => `Rodar de novo a pipeline ${pipeline}`,
    branchResolution: (repository: string) => `Juntar a dev na branch (${repository})`,
    driftBack: (repository: string) => `Levar um hotfix de volta para a dev (${repository})`,
    hotfixBack: (name: string) => `Levar o hotfix ${name} de volta para a dev`,
    homologPost: (chat: string) => `Postar no grupo ${chat}`,
    cardSync: 'Atualizar o card no Azure',
    prEnvOff: (name: string) => `Desligar o ambiente de teste ${name}`,
    incident: (alarm: string) => `Criar o card de bug do alarme ${alarm}`,
  },
  effect: {
    fix: 'Só abre o PR para você conferir. Nada é aprovado nem juntado.',
    prReplies: 'Escreve as respostas nos comentários do PR, no Azure.',
    cardReply: 'Escreve a resposta como comentário no card, no Azure.',
    cardApply: 'Vira critério de aceite ou pendência da tarefa (o card no Azure recebe o critério).',
    testPlan: 'Anexa o roteiro (Excel) ao card no Azure, com um comentário.',
    request: 'Cria a tarefa aqui no Maestro. Nada vai para o Azure ainda.',
    teamsCard: 'Cria o card no board do Azure, com o tipo escolhido.',
    bugFix: 'A IA corrige numa branch nova, envia ao Azure e abre um PR rascunho para a dev.',
    buildFix: 'A IA corrige numa branch nova, envia ao Azure e abre o PR para a branch da tarefa.',
    flaky: 'Roda a mesma pipeline de novo no Azure, com as mesmas etapas.',
    branchResolution: (base: string) => `Junta na sua branch o commit em que a IA resolveu o conflito com ${base}. Só no seu computador.`,
    driftBack: (subject: string) => `Abre um PR no Azure levando "${subject}" para a dev.`,
    hotfixBack: 'Abre um PR por repositório no Azure, da branch do hotfix para a dev.',
    homologPost: 'Posta a funcionalidade no grupo do Teams, com o roteiro e quem pediu.',
    cardMove: (from: string | undefined, to: string | undefined) => (to ? `Muda o card${from ? ` de "${from}"` : ''} para "${to}".` : 'Muda o card para "em andamento".'),
    cardNotes: (count: number) => `Escreve ${plural(count, 'nota de onde parei', 'notas de onde parei')} como comentário no card.`,
    cardHomolog: (count: number) => `Escreve no card ${plural(count, 'retorno', 'retornos')} do grupo de homologação.`,
    prEnvOff: (reason: string) => `Roda a pipeline que desliga o ambiente. Motivo: ${reason}.`,
    incident: 'Cria a tarefa e o card de bug no Azure, com os erros dos logs.',
    wikiSuggest: 'A IA escreve a proposta da página aqui no Maestro. Nada vai para a wiki ainda.',
    wikiReady: 'Abre a proposta para você conferir. A wiki só muda quando você salvar lá.',
    tell: 'Abre a mensagem pronta para você copiar e mandar. O Maestro não envia nada.',
    releasePlan: 'Abre o agendamento com a hora, as tarefas e o passo a passo já preenchidos, para você conferir.',
    runbookStep: 'Abre o passo a passo da Subida. Quando você marcar feito, o Maestro segue para o próximo passo.',
  },
  offReason: {
    manual: 'pedido seu',
    idle: 'ninguém usando',
    max: 'passou do tempo máximo',
    closed: 'o PR fechou',
    'end-of-day': 'fim do dia',
    cap: 'chegou no teto do mês',
  } as Record<PrEnvStop, string>,

  /** "Deixar rodar sozinho": a lista de liberações, todas desligadas de fábrica. */
  alone: {
    title: 'Deixar rodar sozinho',
    summary: (count: number) => (count === 0 ? 'Nada roda sozinho: tudo pede o seu ok.' : plural(count, 'tipo roda sozinho.', 'tipos rodam sozinhos.')),
    intro: 'Ligue só o que você confia que pode acontecer sem você olhar. Tudo vem desligado.',
    saved: (on: boolean) => (on ? 'Liberado para rodar sozinho.' : 'Volta a pedir o seu ok.'),
    kinds: {
      teamsCard: 'Criar o card no board quando um pedido chega pelo Teams',
      cards: 'Mudar a coluna do card e escrever as notas do dia',
      bug: 'Corrigir um bug reproduzido e abrir PR rascunho',
      cardMessages: 'Aplicar os recados do card',
      branchSync: 'Juntar a dev na branch da tarefa',
      prReplies: 'Responder os comentários do PR',
      buildFix: 'Corrigir build quebrado e abrir PR',
      flaky: 'Rodar de novo uma pipeline instável',
      testPlan: 'Anexar o roteiro de teste ao card',
      homologPost: 'Postar no grupo de homologação do Teams',
      prEnvOff: 'Desligar o ambiente de teste do PR',
      hotfixBack: 'Levar o hotfix de volta para a dev (PR)',
      driftBack: 'Levar commit de produção de volta para a dev (PR)',
      incidentCard: 'Criar card de bug quando um alarme de produção dispara',
    } satisfies Record<AloneKind, string>,
  },
};
