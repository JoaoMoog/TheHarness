import type { RepositoryDef } from '../domain/model';
import { cleanPrompt, fileName, minutesOf, sessionHeadline } from '../domain/vscode/sessions';
import type { BigReason, CodeSessionMode, LinkedCodeSession } from '../domain/vscode/sessions';
import { clock, dayAndTime } from './format/dates';
import { duration } from './format/duration';

/**
 * As palavras das "Sessões do VS Code" (16/12): o Maestro acompanha as
 * sessões do Copilot (chat, modo agente, janela de agentes) e liga cada uma
 * a commit, branch, pedido do Teams e card.
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const MODES: Readonly<Record<CodeSessionMode, string>> = { ask: 'pergunta', edit: 'edição', agent: 'modo agente' };

export const sessionsTexts = {
  title: 'Sessões do VS Code',
  lead: 'O que você fez com o Copilot no VS Code nos últimos 14 dias, ligado a commit, branch, pedido e card. O Maestro só lê: nada muda no VS Code.',
  open: 'Sessões do VS Code',
  openHint: 'As sessões do Copilot (chat e modo agente) ligadas aos seus cards',
  refresh: 'Ler de novo',
  reading: 'Lendo as sessões…',
  off: 'Acompanhar as sessões está desligado em Ajustes › Avançado.',
  turnOn: 'Ligar',
  empty: 'Nenhuma sessão do Copilot nos últimos 14 dias. Quando você usar o chat ou o modo agente no VS Code, elas aparecem aqui.',
  where: (places: ReadonlyArray<{ app: string; found: number }>): string =>
    places.length === 0 ? 'Não achei o VS Code neste computador.' : `Procurei em ${places.map((place) => `${place.app} (${place.found})`).join(', ')}.`,
  readAt: (iso: string, now: Date): string => `Lidas ${dayAndTime(iso, now).toLowerCase()}`,
  filters: { all: 'Todas', big: 'Grandes sem card', linked: 'Com card', loose: 'Sem card' },
  filterLabel: 'Mostrar',
  groups: { today: 'Hoje', yesterday: 'Ontem', week: 'Nesta semana', older: 'Antes' },
  mode: (mode: CodeSessionMode | undefined): string => (mode ? MODES[mode] : 'chat'),
  turns: (n: number): string => plural(n, 'pedido', 'pedidos'),
  span: (session: Pick<LinkedCodeSession, 'startedAt' | 'lastAt'>): string => {
    const minutes = minutesOf(session);
    return minutes < 1 ? clock(new Date(session.startedAt)) : `${clock(new Date(session.startedAt))}–${clock(new Date(session.lastAt))} · ${duration(minutes)}`;
  },
  noRepo: 'Fora dos repositórios do Maestro',
  commits: (n: number): string => plural(n, 'commit', 'commits'),
  files: (n: number): string => plural(n, 'arquivo mexido', 'arquivos mexidos'),
  noCommits: 'Nenhum commit.',
  card: (id: number): string => `#${id}`,
  linkedBy: { manual: 'você ligou', 'card-number': 'citou o número do card', branch: 'pela branch' } as const,
  request: (from: string | undefined, chat: string | undefined, source: string): string =>
    source === 'teams' || source === 'email'
      ? `Pedido ${source === 'email' ? 'por e-mail' : 'no Teams'}${from ? ` de ${from}` : chat ? ` (${chat})` : ''}`
      : `Pedido${from ? ` de ${from}` : ''}`,
  maybeRequest: (from: string | undefined): string => `Parece o pedido${from ? ` de ${from}` : ''}`,
  noCardNoted: 'Sem card, como você disse',
  big: 'Trabalho grande',
  bigWhy: (reason: BigReason): string => {
    switch (reason.kind) {
      case 'turns':
        return plural(reason.count, 'pedido', 'pedidos');
      case 'hours':
        return duration(reason.minutes);
      case 'files':
        return plural(reason.count, 'arquivo', 'arquivos');
      case 'commits':
        return plural(reason.count, 'commit', 'commits');
    }
  },
  bigNoCard: 'Sem card ainda:',
  actions: {
    createCard: 'Criar card',
    createCardHint: 'Abre o rascunho do card com o que você pediu ao Copilot. Só o “Criar” manda para o Azure.',
    link: 'Ligar a uma tarefa',
    linkTo: 'Ligar a',
    linkPick: 'Escolha a tarefa',
    linkSave: 'Ligar',
    cancel: 'Cancelar',
    noCard: 'Não precisa de card',
    noCardHint: 'Some das sugestões. Fica só neste computador.',
    unlink: 'Desfazer',
    comment: 'Registrar no card',
    commentHint: 'Um comentário no card com os pedidos, a branch e os commits. Pede a sua aprovação antes.',
    commentNow: 'Registrar agora',
    commentLater: 'Deixar para aprovar',
    openTask: 'Abrir tarefa',
    details: 'Ver o que foi pedido',
    hideDetails: 'Esconder',
  },
  commentSent: 'Comentário registrado no card.',
  commentWaiting: 'O comentário espera a sua aprovação em “Para aprovar”, no sino.',
  commentFailed: (problem?: string): string => `O Azure não aceitou o comentário${problem ? `: ${problem}` : ''}. Ele ficou em “Para aprovar” para tentar de novo.`,
  linked: 'Sessão ligada à tarefa.',
  noCardSaved: 'Certo: essa sessão não precisa de card.',
  prompts: 'O que você pediu',
  filesTitle: 'Arquivos mexidos',
  commitsTitle: 'Commits',
  privacy: 'Do que você escreveu ao Copilot, o Maestro guarda só o começo dos 3 primeiros pedidos, sem senhas, e só na memória.',
  pager: (from: number, to: number, total: number): string => `${from}–${to} de ${total}`,
  more: 'Ver mais',
  // A faixa em Minhas tarefas.
  notice: (n: number): string => (n === 1 ? '1 sessão grande do VS Code sem card' : `${n} sessões grandes do VS Code sem card`),
  noticeHint: 'Ligue a uma tarefa, crie o card ou diga que não precisa.',
  noticeOpen: 'Ver sessões',
  // Na tarefa.
  taskTitle: 'Sessões do VS Code',
  taskEmpty: 'Nenhuma sessão do Copilot ligada a esta tarefa ainda.',
  taskAll: 'Ver todas as sessões',
  // Ajustes.
  setting: 'Acompanhar as sessões do Copilot no VS Code',
  settingHint: 'Lê o histórico do chat e do modo agente que o VS Code guarda neste computador (e o do Copilot CLI) para ligar cada sessão a commit, branch, pedido e card. Só leitura; nada sai do computador.',
};

/** O comentário que vai para o card (depois do "Aprovar"): o que foi feito na sessão, em texto simples. */
export function sessionComment(session: LinkedCodeSession, repositories: readonly RepositoryDef[]): string {
  const repo = repositories.find((each) => each.id === session.repositoryId);
  const when = new Date(session.startedAt);
  const lines = [
    `Sessão do GitHub Copilot no ${session.app} (${sessionsTexts.mode(session.mode)}): “${session.title}”.`,
    `${when.toLocaleDateString('pt-BR')} ${sessionsTexts.span(session)}, ${sessionsTexts.turns(session.turns)}.`,
  ];
  const where = [repo ? `Repositório ${repo.name}` : '', session.branchSeen ? `branch ${session.branchSeen}` : ''].filter(Boolean).join(', ');
  if (where) lines.push(`${where}.`);
  if (session.prompts.length > 0) lines.push('', 'Pedidos:', ...session.prompts.map((prompt) => `- ${prompt}`));
  if (session.commits.length > 0) lines.push('', 'Commits:', ...session.commits.slice(0, 10).map((commit) => `- ${commit.sha.slice(0, 7)} ${commit.subject}`));
  if (session.files.length > 0) lines.push('', `Arquivos: ${session.files.slice(0, 12).map(fileName).join(', ')}${session.files.length > 12 ? ` e mais ${session.files.length - 12}` : ''}.`);
  lines.push('', 'Registrado pelo Maestro.');
  return lines.join('\n');
}

/** Um arquivo de teste: pela pasta ou pelo nome (Tests, .test., .spec., _test). */
const TEST_FILE = /(^|[\\/])(tests?|__tests__|specs?)[\\/]|[._-](test|tests|spec)\.[a-z0-9]+$|Tests?\.cs$/i;

/** Um texto de sessão sem o que atrapalha num card: barras, caminhos, pontos soltos e espaços. */
export function tidySessionText(text: string): string {
  return text
    .replace(/[`*>]+/g, ' ')
    .replace(/(^|\n)\s*#+\s*/g, '$1')
    .replace(/(?:^|\s)(?:[\w.-]+[\\/])+([\w.-]+)/g, ' $1')
    .replace(/\s*[\\/|]+\s*/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/([.,;:!?]){2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?-]+|[\s,;:-]+$/g, '')
    .trim();
}

/**
 * O material do card de uma sessão: o título e o que foi pedido, limpos, e
 * os fatos (onde, quando, commits, arquivos) para a IA escrever o card
 * completo no padrão do board. Sem a IA, o card vai com este texto.
 */
export function sessionCard(session: LinkedCodeSession): { title: string; summary: string; acceptance: string[]; facts: string[] } {
  const asked = session.prompts.map(tidySessionText).filter(Boolean);
  const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);
  const title = tidySessionText(cleanPrompt(session.title)).replace(/[.!?:]+$/, '') || tidySessionText(sessionHeadline(session)).replace(/[.!?:]+$/, '') || asked[0]?.slice(0, 80) || 'Trabalho no VS Code';
  const summary = asked.length > 0 ? asked.map((text) => sentence(text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1))).join('\n') : sentence(title);
  const facts = [
    `Onde: ${session.app}${session.repositoryName ? `, repositório ${session.repositoryName}` : ''}${session.branchSeen ? `, branch ${session.branchSeen}` : ''}`,
    `Quando: de ${session.startedAt.slice(0, 16).replace('T', ' ')} a ${session.lastAt.slice(0, 16).replace('T', ' ')} (${duration(minutesOf(session))}), ${plural(session.turns, 'pedido', 'pedidos')} ao Copilot`,
    ...session.commits.slice(0, 10).map((commit) => `Commit ${commit.sha.slice(0, 7)} em ${commit.at.slice(0, 10)}: ${tidySessionText(commit.subject)}`),
    `Commits feitos durante a sessão: ${session.commits.length}`,
    ...(session.files.length > 0 ? [`Arquivos mexidos (${session.files.length}): ${[...new Set(session.files.map(fileName))].slice(0, 12).join(', ')}`] : []),
    `Testes mexidos: ${session.files.some((file) => TEST_FILE.test(file)) || session.commits.some((commit) => /\btest|\bteste|\bspec\b/i.test(commit.subject)) ? 'sim' : 'não'}`,
    ...(session.request ? [`Pedido de ${session.request.from ?? 'alguém'}${session.request.chat ? ` (${session.request.chat})` : ''}`] : []),
    ...(session.maybeRequest ? [`Pedido parecido de ${session.maybeRequest.from ?? 'alguém'}: ${tidySessionText(session.maybeRequest.text).slice(0, 200)}`] : []),
  ];
  return { title: title.slice(0, 120), summary, acceptance: [], facts };
}
