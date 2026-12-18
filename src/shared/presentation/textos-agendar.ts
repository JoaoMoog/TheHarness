import type { NotReady, ScheduleTarget, SlotState } from '../domain/delivery/schedule-slots';

/**
 * As palavras de Agendar subidas (`t.agendar`, 0.103.0): um lugar próprio no
 * menu para marcar subidas. Três passos curtos (para onde, o quê, quando) e
 * cada horário diz se dá.
 */
export const agendarTexts = {
  title: 'Agendar subidas',
  intro: 'Escolha para onde, o que sobe e um horário. Cada horário mostra se dá para subir.',
  steps: { target: 'Para onde', what: 'O que sobe', when: 'Quando' },
  targets: { hml: 'Homologação', prod: 'Produção' } satisfies Record<ScheduleTarget, string>,
  targetHint: {
    hml: 'Uma tarefa por vez. Depois de marcar, ela entra sozinha na hora, com as conferências de sempre.',
    prod: 'As tarefas com de acordo viram uma Subida, com passo a passo e o pacote do banco.',
  } satisfies Record<ScheduleTarget, string>,
  none: {
    hml: 'Nenhuma tarefa esperando para entrar em homologação.',
    prod: 'Nenhuma tarefa em homologação esperando produção.',
  } satisfies Record<ScheduleTarget, string>,
  notReady: {
    'no-branch': 'sem branch',
    'not-in-homologation': 'ainda não está em homologação',
    'needs-consent': 'falta o de acordo',
    'in-release': 'já está numa Subida',
    'already-scheduled': 'já marcada',
    'on-the-way': 'já está subindo',
  } satisfies Record<NotReady, string>,
  consent: 'Registrar de acordo',
  /** No "Agendar Subida" de produção: o caminho para marcar homologação. */
  hmlHint: 'É para homologação?',
  hmlLink: 'Agendar para homologação',
  at: (when: string) => `· ${when}`,
  more: (count: number) => `Mostrar mais ${count}`,
  less: 'Mostrar menos',
  legend: {
    free: 'Dá para subir',
    warn: 'Dá, com atenção',
    busy: 'Ocupado',
    closed: 'Fechado',
  } satisfies Record<SlotState, string>,
  pickTask: 'Escolha o que sobe para ver o horário de cada uma.',
  slotLabel: (day: string, time: string, state: string) => `${day} ${time}: ${state}`,
  other: 'Outro horário',
  verdict: {
    free: (when: string) => `${when}: dá para subir.`,
    warn: (when: string) => `${when}: dá, mas veja antes.`,
    busy: (when: string) => `${when}: já tem alguém.`,
    closed: (when: string) => `${when}: não dá.`,
  } satisfies Record<SlotState, (when: string) => string>,
  reasons: {
    past: 'Esse horário já passou.',
    freeze: (rule: string) => `Produção fechada: ${rule}.`,
    notice: (by: string, reason: string, until: string) => `${by} está homologando até ${until}: ${reason}`,
    near: (title: string, when: string) => `Já tem subida marcada às ${when}: ${title}`,
    testing: (title: string, owner: string | undefined, files: readonly string[]) => `${owner ? `${owner} está testando` : 'Em teste agora'}: ${title}, com os mesmos arquivos (${files.join(', ')})`,
  },
  suggest: (when: string) => `Primeiro horário livre: ${when}`,
  schedule: 'Agendar',
  scheduleCount: (count: number) => (count === 1 ? 'Agendar 1 tarefa' : `Agendar ${count} tarefas`),
  needChoice: 'Escolha o que sobe e um horário.',
  upcoming: 'Já marcado',
  upcomingNone: 'Nada marcado nos próximos dias.',
  upcomingRelease: (count: number) => (count === 1 ? 'Subida · 1 tarefa' : `Subida · ${count} tarefas`),
  open: 'Abrir',
};
