/**
 * As palavras da estimativa pelo histórico (`t.estimate`). Mesmas regras da
 * casa: frases curtas, números do jeito brasileiro.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const decimal = (value: number): string => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** "1 a 2 dias", "cerca de 3 horas". */
function span(unit: 'hours' | 'days', low: number, high: number): string {
  const word = (value: number): string => (unit === 'hours' ? plural(value, 'hora', 'horas') : value <= 1 ? 'dia' : 'dias');
  if (low === high) return `cerca de ${decimal(low)} ${word(low)}`;
  return `${decimal(low)} a ${decimal(high)} ${word(high)}`;
}

export const estimateTexts = {
  title: 'Estimativa pelo histórico',
  line: (unit: 'hours' | 'days', low: number, high: number) => `Parecidas levaram ${span(unit, low, high)}`,
  short: (unit: 'hours' | 'days', low: number, high: number) => span(unit, low, high),
  none: 'Nada parecido no seu histórico ainda.',
  noneHint: (compared: number) =>
    compared === 0
      ? 'O Maestro compara com os cards que você fechou no Azure e as tarefas que terminou aqui. Ainda não há nenhum.'
      : `Comparado com ${plural(compared, '1 tarefa terminada', `${compared} tarefas terminadas`)}: nenhuma com título parecido.`,
  running: 'Comparando com as tarefas que você já fez…',
  how: {
    history: (compared: number) => `Pelas palavras do título, o tipo do card e o sistema, entre ${plural(compared, '1 tarefa terminada', `${compared} tarefas terminadas`)}.`,
    ai: (compared: number) => `A IA escolheu as de fato parecidas entre ${plural(compared, '1 tarefa terminada', `${compared} tarefas terminadas`)}.`,
  },
  similarTitle: 'As parecidas',
  took: (hours: number) => (hours <= 8 ? `${decimal(Math.round(hours))} ${plural(Math.round(hours), 'hora', 'horas')}` : `${decimal(Math.round((hours / 8) * 2) / 2)} dias`),
  basis: {
    'completed-work': 'horas lançadas no card',
    calendar: 'dias úteis entre começar e fechar',
  },
  again: 'Estimar de novo',
  withAi: 'Pedir à IA',
  withAiHint: 'A IA lê as candidatas e escolhe as de fato parecidas. O tempo continua sendo o que elas levaram.',
  problem: (said: string) => `A IA não respondeu (${said}). Ficou a estimativa pelo histórico.`,
  card: (id: number) => `Card ${id}`,
  here: 'Feita no Maestro',
  disclaimer: 'Uma referência, não um prazo: cada tarefa tem os seus imprevistos.',
};
