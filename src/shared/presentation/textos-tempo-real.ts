/**
 * As palavras do "Tempo real" (16/12): as horas de cada tarefa saem das
 * sessões do VS Code, dos commits, das pipelines e (se ligado) do Teams, e vão
 * para o card só com a aprovação da pessoa.
 */

const hours = (n: number): string => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
const dayMonth = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export const realTimeTexts = {
  title: 'Tempo real',
  today: 'Hoje',
  /** Na tarefa. */
  lead: 'Calculado pelas sessões do VS Code, commits e pipelines, só no seu horário de trabalho. Nada vai ao card sem a sua aprovação.',
  none: 'Nenhum trabalho nesta tarefa hoje, pelas sessões e commits.',
  totalToday: (h: number) => `${hours(h)} hoje`,
  sentAndEstimate: (sent: number, estimate?: number) => (estimate ? `${hours(sent)} lançadas de ${hours(estimate)} estimadas` : `${hours(sent)} lançadas no card`),
  over: 'Já passou da estimativa.',
  source: { session: 'Sessão no VS Code', commit: 'Commits', teams: 'Conversa no Teams' } as Record<'session' | 'commit' | 'teams', string>,
  fixing: 'corrigindo o build',
  pipeline: { ok: 'Pipeline verde', failed: 'Pipeline falhou', running: 'Pipeline rodando' } as Record<'ok' | 'failed' | 'running', string>,
  timeline: (from: string, to: string, h: number) => `Linha do dia de trabalho, das ${from} às ${to}: ${hours(h)} nesta tarefa`,
  block: (from: string, to: string, what: string) => `${from}–${to}: ${what}`,
  /** O lote. */
  batchName: (day: string) => `Horas de ${dayMonth(day)}`,
  lotTitle: (name: string, count: number) => `${name} · ${count === 1 ? '1 pedido' : `${count} pedidos`}`,
  propose: 'Lançar as horas de hoje',
  proposing: 'Montando o lote…',
  proposed: (n: number) => (n === 1 ? '1 pedido em Para aprovar.' : `${n} pedidos em Para aprovar.`),
  nothing: 'Nada novo para lançar hoje: as horas já foram, ou não há trabalho ligado a um card.',
  why: (facts: string) => `Tempo real do dia: ${facts}.`,
  stateWhy: { 'in-progress': 'Você começou a trabalhar nela hoje.', resolved: 'Ela já foi para a homologação.' },
  /** O comentário que vai no card junto com as horas. */
  comment: (day: string, facts: string) => `<p><b>Tempo real de ${dayMonth(day)}</b> <i>(anotado no Maestro)</i></p><p>${facts.replace(/&/g, '&amp;').replace(/</g, '&lt;')}.</p>`,
  /** Na caixa "Para aprovar". */
  request: (card: string, h: number, day: string) => `Lançar ${hours(h)} de ${dayMonth(day)} no ${card}`,
  effect: 'Soma no Completed Work do card, baixa o Remaining Work pela estimativa e comenta o resumo do dia.',
  /** No modal das sessões. */
  summary: (h: number, tasks: number) => `Tempo real de hoje: ${hours(h)} em ${tasks === 1 ? '1 tarefa' : `${tasks} tarefas`}`,
  loose: (h: number) => `${hours(h)} em sessões sem tarefa`,
  /** Ajustes. */
  teamsLabel: 'Contar as conversas do Teams no tempo real',
  teamsHint: 'Cada mensagem na conversa do pedido de uma tarefa conta 15 min nela. Desligado: só sessões, commits e pipelines.',
};
