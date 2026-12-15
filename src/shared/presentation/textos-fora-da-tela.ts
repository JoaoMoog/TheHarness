import type { MorningBrief } from '../domain/control/morning';
import type { TaskbarState } from '../domain/control/taskbar';

/**
 * Os textos do Maestro fora da tela (0.49.0): o ícone na barra de tarefas do
 * Windows, a lupa sobre o texto copiado (Ctrl Alt M) e o bom dia falado.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

function joinParts(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

const hourOf = (iso: string): string => {
  const date = new Date(iso);
  const hours = date.getHours();
  const minutes = date.getMinutes();
  return minutes === 0 ? `${hours}h` : `${hours}h${String(minutes).padStart(2, '0')}`;
};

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

/* --------------------------------------------------------- bom dia */

const greeting = { morning: 'Bom dia', afternoon: 'Boa tarde', evening: 'Boa noite' } as const;

/** O texto falado, frase por frase, montado por regra. */
function morningScript(brief: MorningBrief): string[] {
  const lines: string[] = [];
  lines.push(`${greeting[brief.period]}${brief.name ? `, ${brief.name}` : ''}.`);

  const changed: string[] = [];
  const c = brief.changed;
  if (c.cards > 0) changed.push(plural(c.cards, 'chegou 1 card novo', `chegaram ${c.cards} cards novos`));
  if (c.changedCards > 0) changed.push(plural(c.changedCards, '1 card mudou no Azure', `${c.changedCards} cards mudaram no Azure`));
  if (c.live > 0) changed.push(plural(c.live, '1 Subida foi para produção', `${c.live} Subidas foram para produção`));
  if (c.failedReleases > 0) changed.push(plural(c.failedReleases, '1 subida deu problema', `${c.failedReleases} subidas deram problema`));
  if (c.builds > 0) changed.push(plural(c.builds, '1 build quebrou', `${c.builds} builds quebraram`));
  if (c.fixes > 0) changed.push(plural(c.fixes, 'um agente deixou 1 correção pronta', `os agentes deixaram ${c.fixes} correções prontas`));
  lines.push(changed.length > 0 ? `Desde a sua última visita, ${joinParts(changed)}.` : 'Desde a sua última visita, nada de novo chegou.');

  const bad: string[] = [];
  if (brief.production > 0) bad.push(plural(brief.production, 'tem 1 erro ativo em produção', `tem ${brief.production} erros ativos em produção`));
  if (brief.failed > 0) bad.push(plural(brief.failed, '1 pipeline falhou hoje', `${brief.failed} pipelines falharam hoje`));
  lines.push(bad.length > 0 ? `Atenção: ${joinParts(bad)}.` : 'Produção está tranquila, sem erros ativos.');

  if (brief.release) {
    const r = brief.release;
    const more = r.more > 0 ? ` Depois dela, ${plural(r.more, 'tem mais 1 marcada', `tem mais ${r.more} marcadas`)}.` : '';
    lines.push(`Hoje às ${hourOf(r.at)} sobe a Subida ${r.name}, com ${plural(r.tasks, '1 card', `${r.tasks} cards`)}.${more}`);
  }

  const wait: string[] = [];
  const w = brief.waiting;
  if (w.reviews > 0) wait.push(plural(w.reviews, '1 PR para revisar', `${w.reviews} PRs para revisar`));
  if (w.approvals > 0) wait.push(plural(w.approvals, '1 coisa para você aprovar', `${w.approvals} coisas para você aprovar`));
  if (w.other > 0) wait.push(plural(w.other, '1 outro aviso', `${w.other} outros avisos`));
  lines.push(wait.length > 0 ? `Esperando por você: ${joinParts(wait)}.` : 'Nada está esperando por você agora.');

  if (brief.meeting) lines.push(`Sua próxima reunião é às ${hourOf(brief.meeting.at)}: ${brief.meeting.subject}.`);
  if (brief.task) lines.push(`Você estava em: ${brief.task.title}.`);
  lines.push('Bom trabalho!');
  return lines;
}

const morning = {
  title: (period: MorningBrief['period'], name?: string) => `${greeting[period]}${name ? `, ${name}` : ''}`,
  offer: 'Um minuto com o resumo do dia, para ouvir enquanto pega o café.',
  script: morningScript,
  listen: 'Ouvir',
  pause: 'Pausar',
  resume: 'Continuar',
  again: 'Ouvir de novo',
  stop: 'Parar',
  skip: 'Pular hoje',
  close: 'Fechar',
  loading: 'Preparando a voz…',
  failed: 'Não consegui falar agora. O texto está aqui para ler.',
  inMeeting: 'Você está numa reunião: a voz espera. O texto está aqui para ler.',
  pollyVoice: 'Voz do Amazon Polly',
  localVoice: 'Voz deste computador (conecte a AWS para a voz do Polly)',
  progress: (at: string, total: string) => `${at} de ${total}`,
  progressLabel: 'Quanto já foi falado',
  setting: 'Bom dia falado',
  settingHint: 'Na primeira vez que você abre o Maestro no dia, ele oferece um minuto de áudio com o resumo do dia (voz do Amazon Polly).',
  searchAction: 'Ouvir o resumo do dia',
};

export const foraDaTelaTexts = { taskbar, magnifier, morning };
