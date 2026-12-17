import type { Task } from '../domain/model';
import type { CloseFacts, CloseStep, StateCue, TrailGap, TrailStepId, TrailStepState } from '../domain/tasks/trail';

/**
 * As palavras do "Caminho do card" (17/12): o card ligado a cada etapa, do
 * card criado à produção, inclusive ao que a pessoa faz fora do Maestro. Na
 * tela, poucas palavras: o ícone diz a etapa, a cor diz o estado.
 */

const hours = (n: number): string => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
const when = (iso: string): string => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "3 d" ou "5 h": quanto tempo, curto. */
export function span(totalHours: number): string {
  if (totalHours < 24) return `${totalHours} h`;
  const days = Math.round(totalHours / 24);
  return `${days} ${days === 1 ? 'dia' : 'dias'}`;
}

export const trailTexts = {
  title: 'Caminho do card',
  open: 'Caminho do card',
  openHint: 'Do card criado até produção: o que já está ligado e o que falta',
  step: {
    card: 'Card',
    code: 'Código',
    pr: 'PR',
    pipeline: 'Pipeline',
    homolog: 'Homologação',
    release: 'Subida',
    prod: 'Produção',
    hours: 'Horas',
    closed: 'Fechado',
  } as Record<TrailStepId, string>,
  state: {
    done: 'feito',
    now: 'acontecendo',
    problem: 'com problema',
    todo: 'ainda não',
    gap: 'falta ligar',
  } as Record<TrailStepState, string>,
  stepLabel: (step: string, state: string) => `${step}: ${state}`,
  gap: {
    'no-card': 'Sem card no Azure',
    'no-branch': 'Nenhuma branch ligada',
    'run-owner': 'Pipeline sem card',
    'no-hours': 'Horas ainda não lançadas',
    'not-checked': 'Produção não conferida',
    'not-closed': 'Card ainda aberto',
  } as Record<TrailGap, string>,
  fix: {
    'no-card': 'Criar card',
    'no-branch': 'Ligar uma branch',
    'run-owner': 'Ligar pipeline',
    'no-hours': 'Ver as horas',
    'not-checked': 'Ver a Subida',
    'not-closed': 'Fechar o card',
  } as Record<TrailGap, string>,
  counts: {
    branches: (n: number) => plural(n, 'branch', 'branches'),
    sessions: (n: number) => plural(n, 'sessão', 'sessões'),
    prs: (n: number) => plural(n, 'PR', 'PRs'),
    merged: (n: number) => (n === 1 ? '1 branch juntada' : `${n} branches juntadas`),
    runs: (n: number) => plural(n, 'execução', 'execuções'),
    failed: (n: number) => plural(n, 'falhou', 'falharam'),
    hours: (n: number) => hours(n),
    estimate: (n: number) => `de ${hours(n)}`,
    incidents: (n: number) => plural(n, 'erro novo', 'erros novos'),
  },
  nothing: 'Nada ainda.',
  lead: (h: number) => `${span(h)} de ponta a ponta`,
  leadHint: 'Do primeiro registro do card até produção (ou até agora)',
  gaps: (n: number) => (n === 1 ? '1 coisa para ligar' : `${n} coisas para ligar`),
  allLinked: 'Tudo ligado',
  inAzure: (n: number) => (n === 0 ? 'Nada ligado no Azure ainda' : `${n} ${n === 1 ? 'ligação' : 'ligações'} no card do Azure`),
  linkedBy: { maestro: 'pelo Maestro', person: 'por você', branch: 'pela branch', card: 'pelo número do card' } as Record<'maestro' | 'person' | 'branch' | 'card', string>,
  /** Ações do modal. */
  showInAzure: 'Mostrar no Azure',
  showInAzureHint: 'Liga a branch, os commits, as pipelines e os PRs no próprio card do Azure (parte Desenvolvimento), com a sua aprovação',
  linksAsked: (n: number) => `Ligar ${plural(n, 'item', 'itens')} no card (branch, commits, pipelines, PRs)`,
  linksQueued: (n: number) => (n === 0 ? 'Tudo já está ligado no card.' : `${plural(n, 'ligação', 'ligações')} em Para aprovar.`),
  linksWaiting: 'Já está em Para aprovar.',
  linksUnavailable: 'O Maestro não consegue ligar no card do Azure agora.',
  close: 'Fechar o card',
  copyRef: (card: number) => `Copiar #${card}`,
  copyRefHint: 'Cole no começo da mensagem do commit: o Azure liga o commit ao card',
  copied: 'Copiado.',
  commitsWithoutCard: (n: number) => `${plural(n, 'commit', 'commits')} sem #card`,
  commitsWithoutCardHint: 'Esses commits não aparecem no card do Azure. Comece a mensagem com o número do card.',
  /** Elos soltos. */
  loose: {
    title: 'Isso é de qual card?',
    notice: (n: number) => (n === 1 ? '1 trabalho sem card' : `${n} trabalhos sem card`),
    noticeHint: 'Branch, PR ou pipeline seus, feitos fora do Maestro',
    open: 'Ligar',
    empty: 'Tudo o que você fez está ligado a um card.',
    link: 'Ligar a…',
    linkLabel: (branch: string) => `Ligar ${branch} a um card`,
    choose: 'Escolha o card',
    create: 'Criar card',
    notWork: 'Não é trabalho',
    undone: 'Desfeito.',
    linked: (card: string) => `Ligado a ${card}.`,
    ignored: 'Fora da lista.',
    runs: (n: number) => plural(n, 'execução', 'execuções'),
    failed: 'última falhou',
    pr: (id: number) => `PR #${id}`,
    facts: (repository: string, branch: string) => [`Repositório: ${repository}`, `Branch: ${branch}`],
    summary: (branch: string, pr?: string) => (pr ? `Trabalho na branch ${branch}, com o PR "${pr}".` : `Trabalho na branch ${branch}.`),
  },
  /** Pipelines. */
  run: {
    card: 'Card',
    noCard: 'Sem card',
    whose: 'De qual card?',
    whoseLabel: (pipeline: string) => `De qual card é esta execução de ${pipeline}?`,
    suggested: 'sugerido pela branch',
    forCard: (card: string) => `Para o ${card}`,
  },
  /** O estado do card que o caminho sugere. */
  stateWhy: {
    started: 'Já tem branch, commit ou pipeline: o card começou.',
    review: 'O PR está aberto: o card está em revisão.',
    homolog: 'O código chegou em homologação.',
    back: 'A homologação reprovou: o card volta para em andamento.',
  } as Record<StateCue, string>,
  statesBatch: 'Estado dos cards',
  /** Produção. */
  prodWatching: (until: string) => `Conferindo produção até ${when(until)}`,
  prodClean: (from: string, release: string) => `Em produção desde ${when(from)} (Subida ${release}), sem erro novo nas primeiras 24 horas.`,
  prodCleanAsked: (release: string) => `Produção conferida: Subida ${release} sem erro novo`,
  prodBatch: (release: string) => `Produção conferida · ${release}`,
  prodErrors: (n: number) => plural(n, 'erro novo depois da Subida', 'erros novos depois da Subida'),
  prodCleanShort: 'Sem erro novo em 24 h',
  /** Pacote H/N e chamado do SRE. */
  ref: {
    label: { db: 'Número do pacote', manual: 'Número do chamado' },
    placeholder: '#1234 ou o link',
    save: 'Guardar',
    remove: 'Tirar',
    saved: (n: number) => (n === 0 ? 'Guardado.' : `Guardado. ${plural(n, 'comentário', 'comentários')} em Para aprovar.`),
    closed: 'pronto',
  },
  refWhat: { db: 'Pacote de banco', manual: 'Chamado' },
  refComment: (what: string, step: string, ref: string) => `${what} para "${step}": ${ref}`,
  refAsked: (what: string, ref: string) => `${what} ${ref} anotado no card`,
  refBatch: (release: string) => `Passo a passo · ${release}`,
  /** Fechar o card. */
  closeDialog: {
    title: (card: number) => `Fechar o #${card}`,
    lead: 'Escolha o que vai. Tudo espera a sua aprovação em Para aprovar.',
    steps: {
      summary: 'Resumo final no card',
      done: 'Concluir o card',
      links: 'Mostrar no Azure',
      tell: 'Avisar quem pediu',
    } as Record<CloseStep, string>,
    hints: {
      summary: 'Pedido, o que foi feito, horas e tempo de ponta a ponta',
      done: 'Muda o card para concluído',
      links: 'Branch, commits, pipelines e PRs no card',
      tell: 'Mensagem no Teams para quem pediu',
    } as Record<CloseStep, string>,
    already: 'já feito',
    noRequester: 'ninguém anotado',
    send: 'Mandar para aprovar',
    sent: (n: number) => `${plural(n, 'pedido', 'pedidos')} em Para aprovar.`,
    noChat: (who: string) => `Sem conversa com ${who} no Teams: avise por lá.`,
    nothing: 'Nada para mandar.',
  },
  closeBatch: (card: number) => `Fechar #${card}`,
  closeAsked: (card: number) => `Fechar o card #${card}`,
  closeSummary: (task: Pick<Task, 'title' | 'summary'>, facts: CloseFacts): string =>
    [
      `Resumo final: ${task.title}`,
      task.summary ? `O que foi pedido: ${task.summary}` : '',
      [
        facts.hours > 0 ? `Horas lançadas: ${hours(facts.hours)}${facts.estimate ? ` de ${hours(facts.estimate)} estimadas` : ''}` : '',
        facts.leadHours !== undefined ? `Tempo de ponta a ponta: ${span(facts.leadHours)}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      [facts.prs > 0 ? plural(facts.prs, 'PR', 'PRs') : '', facts.runs > 0 ? plural(facts.runs, 'execução de pipeline', 'execuções de pipeline') : '', facts.sessions > 0 ? plural(facts.sessions, 'sessão no VS Code', 'sessões no VS Code') : '']
        .filter(Boolean)
        .join(' · '),
      facts.liveAt ? `Em produção desde ${when(facts.liveAt)}${facts.release ? ` (Subida ${facts.release})` : ''}.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  /** Para aprovar. */
  request: (card: string, n: number) => `Ligar ${plural(n, 'item', 'itens')} no ${card}`,
  effect: 'Liga no card do Azure (parte Desenvolvimento)',
  /** Commits do agente. */
  agentsMdRule: '- Toda mensagem de commit começa com o número do card: `#1234 o que mudou`. Assim o Azure liga o commit ao card.',
};
