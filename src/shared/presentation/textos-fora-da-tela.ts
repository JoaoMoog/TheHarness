import type { TaskbarState } from '../domain/control/taskbar';

/**
 * Os textos do Maestro fora da tela (0.49.0): o ícone na barra de tarefas do
 * Windows e a lupa sobre o texto copiado (Ctrl Alt M).
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

function joinParts(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

/* ------------------------------------------------- barra de tarefas */

const taskbar = {
  /** O que o leitor de tela diz da bolinha. */
  overlay: {
    calm: 'Tudo certo',
    warn: 'Algo espera você',
    bad: 'Algo está mal',
  } satisfies Record<TaskbarState['tone'], string>,
  approve: 'Aprovar',
  approveCount: (count: number) => (count === 0 ? 'Aprovar: nada esperando' : plural(count, 'Aprovar: 1 coisa esperando', `Aprovar: ${count} coisas esperando`)),
  capture: 'Novo pedido ou card',
  focusStart: 'Começar foco',
  focusEnd: 'Terminar foco',
  /** A frase da miniatura: o que está mal, a pipeline rodando e o que espera. */
  summary(state: TaskbarState): string {
    const parts: string[] = [];
    if (state.production > 0) parts.push(plural(state.production, '1 erro em produção', `${state.production} erros em produção`));
    if (state.failed > 0) parts.push(plural(state.failed, '1 pipeline falhou hoje', `${state.failed} pipelines falharam hoje`));
    if (state.progress) parts.push(`${state.progress.name} rodando, ${state.progress.done} de ${state.progress.total} etapas`);
    if (state.waiting > 0) parts.push(plural(state.waiting, '1 coisa esperando você', `${state.waiting} coisas esperando você`));
    if (state.focus) parts.push('modo foco ligado');
    if (parts.length === 0) return 'Maestro · Tudo certo.';
    const text = joinParts(parts);
    return `Maestro · ${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  },
};

/* ------------------------------------------------------------ lupa */

const magnifier = {
  title: 'O que eu sei sobre isso',
  copied: 'Texto copiado',
  copiedHint: 'O que estava na área de transferência. Dá para colar ou escrever outro.',
  empty: 'Copie um texto em qualquer programa (Ctrl C) e aperte Ctrl Alt M de novo. Ou cole aqui.',
  look: 'Procurar',
  found: (count: number) => plural(count, 'Achei 1 coisa', `Achei ${count} coisas`),
  nothing: 'Não achei nada sobre isso no que o Maestro já sabe.',
  nothingHint: 'A conversa pode perguntar ao seu Copilot. Ela só gasta quando você mandar.',
  localOnly: 'Procurei só no que o Maestro já tem: erros, cards, pipelines, Subidas, histórico e Cérebro. Sem gastar Copilot.',
  kind: {
    incident: 'Produção',
    task: 'Card',
    run: 'Pipeline',
    release: 'Subida',
    history: 'Histórico',
    note: 'Cérebro',
  },
  incident: (alarm: string, errors: number, active: boolean, since: string) =>
    `${alarm}: ${errors > 0 ? plural(errors, '1 erro', `${errors} erros`) : 'alarme'} ${active ? `desde ${since}` : `(já voltou ao normal)`}`,
  task: (title: string, stage: string) => `${title} · ${stage}`,
  run: (status: 'running' | 'succeeded' | 'failed', when: string) =>
    status === 'running' ? `rodando agora (desde ${when})` : status === 'failed' ? `a última falhou, ${when}` : `a última passou, ${when}`,
  release: (when: string) => `marcada para ${when}`,
  open: {
    incident: 'Abrir o erro',
    task: 'Abrir o card',
    run: 'Abrir a execução',
    release: 'Abrir a Subida',
    history: 'Abrir',
    note: 'Abrir no Cérebro',
  },
  request: 'Isto parece um pedido.',
  makeRequest: 'Virar pedido',
  chat: 'Continuar na conversa',
  askCopilot: 'Perguntar na conversa',
  chatSubject: 'Texto copiado',
  shortcut: 'Lupa sobre o texto copiado',
  shortcutHint: 'Copie um texto em qualquer programa e aperte este atalho: o Maestro diz o que sabe sobre aquilo.',
  searchAction: 'Lupa: o que o Maestro sabe sobre o texto copiado',
};

export const foraDaTelaTexts = { taskbar, magnifier };
