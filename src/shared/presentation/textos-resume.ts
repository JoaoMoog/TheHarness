import type { ResumeKind } from '../domain/model';

/**
 * As palavras do trabalho de agente que para quando o app fecha e volta
 * (`t.resume`), e da aba Agentes da tarefa numa lista só (`t.agentList`).
 * Mesmas regras da casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const resumeTexts = {
  /** O nome de cada trabalho, como aparece no Agora e no histórico. */
  kind: {
    flow: 'Fluxo de agentes',
    prevalidation: 'Pré-validação',
    reproduction: 'Validar com IA',
    fix: 'Correção pela IA',
    testPlan: 'Roteiro de teste',
    cloudCheck: 'Conferir CloudFormation',
    dataAnalysis: 'Analisar com o banco',
  } satisfies Record<ResumeKind, string>,
  /** O que o Automático escreve no histórico da tarefa quando retoma sozinho. */
  auto: {
    reproduction: 'O app tinha fechado no meio: o agente de bug retomou a validação.',
    fix: 'O app tinha fechado no meio: o agente de bug retomou a correção.',
    testPlan: 'O app tinha fechado no meio: o roteiro de teste voltou a ser escrito.',
  } satisfies Partial<Record<ResumeKind, string>>,
  /** A linha no Agora. */
  now: {
    kind: 'Trabalho parado',
    title: (count: number) => plural(count, '1 trabalho parou quando o app fechou', `${count} trabalhos pararam quando o app fechou`),
    more: (count: number) => `e mais ${count}`,
    resume: 'Retomar',
    resumeAll: (count: number) => plural(count, 'Retomar', `Retomar os ${count}`),
    leave: 'Deixar assim',
    resumed: (count: number) => plural(count, 'Retomado. O agente voltou a trabalhar.', `${count} trabalhos retomados.`),
    left: 'Ficou assim. O que já tinha sido feito continua na tarefa.',
    failed: 'Não deu para retomar. Abra a tarefa e tente pelo botão do agente.',
  },
  /** Na tarefa, perto do agente que parou. */
  history: (name: string) => `${name}: retomado depois que o app fechou.`,
};

export const agentListTexts = {
  title: 'Agentes da tarefa',
  intro: 'Um agente por linha, na ordem do fluxo. Abra a linha para ver o resultado ou pedir de novo.',
  /** Em que pé está cada agente, numa palavra ou duas. */
  state: {
    idle: 'Não rodou',
    queued: 'Na fila',
    running: 'Trabalhando',
    done: 'Pronto',
    stale: 'Pronto, mas o card mudou',
    failed: 'Não terminou',
    cancelled: 'Parado por você',
    interrupted: 'Parou quando o app fechou',
    blocked: 'Sem acesso ao código',
  },
  spent: (cost: string) => `Gastou ${cost}`,
  run: 'Rodar',
  stop: 'Parar',
  resume: 'Retomar',
  see: 'Ver resultado',
  hide: 'Fechar',
  open: 'Abrir',
  /** Quando a linha sobe para o alto, e por quê. */
  first: {
    cloud: 'Primeiro porque o card fala de AWS',
    data: 'Primeiro porque o card fala de dados',
  },
  flowLabel: 'O fluxo desta tarefa',
  rowLabel: (name: string, state: string) => `${name}: ${state}`,
  trimmed: 'Os números e casos que o banco devolveu não ficam guardados no computador. A conclusão e o SQL ficaram. Para ver os números de novo, analise de novo.',
};
