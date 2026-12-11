import type { RepositoryDef, SystemDef, Task } from '../model';
import { isoToZoned, zonedToIso } from './release';

/**
 * Os avisos de homologação: alguém do time marca que, de tal hora até tal
 * hora, ninguém sobe nada para homologação (o cliente está testando lá). O
 * aviso mora no Azure DevOps, num card do projeto com a etiqueta
 * `NOTICE_TAG`: todo mundo do time vê no quadro, use o app ou não, e cada
 * Maestro conectado ao projeto lê os cards e trava a subida para homologação
 * na janela. Fechar o card no Azure encerra o aviso.
 *
 * A janela fica escrita na descrição do card, numa linha que gente lê e o app
 * entende ("Janela: 2026-12-12 14:00 → 2026-12-13 18:00 (horário de
 * Brasília)"): mudar a linha no Azure muda o aviso.
 */

/** A etiqueta dos cards de aviso no Azure DevOps. */
export const NOTICE_TAG = 'Maestro: aviso de homologação';
/** Os tipos de card preferidos para o aviso, na ordem: o primeiro que o processo do projeto tiver. */
export const NOTICE_CARD_TYPES = ['Issue', 'Impediment', 'Task', 'Tarefa', 'Problema'];
/** Quantos dias antes do começo um aviso já aparece como "vem aí". */
export const NOTICE_SOON_DAYS = 3;

export interface HomologNotice {
  /** O número do card no Azure, como texto. */
  id: string;
  cardId: number;
  project: string;
  /** ISO. */
  start: string;
  /** ISO. */
  end: string;
  /** Por que: "Homologação da sprint 42 com o cliente". */
  reason: string;
  /** Quem marcou. */
  by: string;
  createdAt: string;
  url: string;
  /** O card foi fechado no Azure: o aviso acabou antes da hora. */
  ended?: boolean;
  /** O tipo do card (para fechar: os estados dependem dele). */
  type?: string;
}

export type NoticeState = 'upcoming' | 'active' | 'past';

export function noticeState(notice: Pick<HomologNotice, 'start' | 'end' | 'ended'>, at: Date | string): NoticeState {
  const time = new Date(at).getTime();
  if (notice.ended || time >= new Date(notice.end).getTime()) return 'past';
  return time >= new Date(notice.start).getTime() ? 'active' : 'upcoming';
}

/** Os projetos do Azure de uma tarefa: o dos cards do sistema e o de cada repositório dela. */
export function projectsOfTask(snapshot: { systems: readonly SystemDef[]; repositories: readonly RepositoryDef[] }, task: Pick<Task, 'systemId' | 'repositories'>): string[] {
  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
  const fromRepositories = task.repositories.flatMap((entry) => snapshot.repositories.find((repository) => repository.id === entry.repositoryId)?.azureProject ?? []);
  return [...new Set([...(system ? [system.cards.azureProject, system.code.azureProject] : []), ...fromRepositories].filter(Boolean))];
}

/** Os projetos onde um aviso pode ser marcado: o dos cards de cada sistema, com os nomes dos sistemas. */
export function noticeProjects(systems: readonly SystemDef[]): Array<{ project: string; systems: string[] }> {
  const found = new Map<string, string[]>();
  for (const system of systems) {
    const project = system.cards.azureProject;
    if (!project) continue;
    found.set(project, [...(found.get(project) ?? []), system.name]);
  }
  return [...found.entries()].map(([project, names]) => ({ project, systems: names }));
}

/** O aviso que trava uma subida para homologação destes projetos num instante, se houver. */
export function blockingNotice(notices: readonly HomologNotice[] | undefined, projects: readonly string[], at: Date | string): HomologNotice | undefined {
  return (notices ?? [])
    .filter((notice) => projects.includes(notice.project) && noticeState(notice, at) === 'active')
    .sort((a, b) => b.end.localeCompare(a.end))[0];
}

/** O aviso que trava a subida de uma tarefa para homologação num instante. */
export function noticeForTask(
  snapshot: { systems: readonly SystemDef[]; repositories: readonly RepositoryDef[]; homologNotices?: readonly HomologNotice[] },
  task: Pick<Task, 'systemId' | 'repositories'>,
  at: Date | string,
): HomologNotice | undefined {
  return blockingNotice(snapshot.homologNotices, projectsOfTask(snapshot, task), at);
}

/** Os avisos que importam agora: os que estão valendo e os que começam nos próximos dias, do mais próximo para o mais longe. */
export function currentNotices(notices: readonly HomologNotice[] | undefined, now: Date, projects?: readonly string[]): HomologNotice[] {
  const soon = now.getTime() + NOTICE_SOON_DAYS * 86_400_000;
  return (notices ?? [])
    .filter((notice) => (!projects || projects.includes(notice.project)) && noticeState(notice, now) !== 'past' && new Date(notice.start).getTime() <= soon)
    .sort((a, b) => a.start.localeCompare(b.start));
}

/* -------------------------------------------- o card no Azure DevOps */

/** "2026-12-12 14:00", no relógio de Brasília. */
const zoned = (iso: string): string => isoToZoned(iso).replace('T', ' ');

const WINDOW_LINE = /Janela:\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})\s*(?:→|->|até)\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/i;
const REASON_LINE = /Motivo:\s*([^\n]+)/i;

const escapeHtml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "12/12 14:00": o dia e a hora em Brasília, para o título. */
function short(iso: string): string {
  const local = isoToZoned(iso);
  return `${local.slice(8, 10)}/${local.slice(5, 7)} ${local.slice(11, 16)}`;
}

/** O título do card do aviso. */
export function noticeTitle(input: { start: string; end: string }): string {
  return `Homologação: não subir nada de ${short(input.start)} até ${short(input.end)}`;
}

/** A descrição do card do aviso: o que fazer, o motivo e a linha da janela que o app lê. */
export function noticeDescription(input: { start: string; end: string; reason: string; by: string }): string {
  return [
    `<div><b>Ninguém sobe nada para homologação nesta janela.</b></div>`,
    `<div>Motivo: ${escapeHtml(input.reason.trim() || 'homologação em andamento')}</div>`,
    `<div>Janela: ${zoned(input.start)} → ${zoned(input.end)} (horário de Brasília)</div>`,
    `<div>Marcado por ${escapeHtml(input.by)} pelo Maestro. Quem usa o Maestro é avisado antes de subir; feche este card para encerrar o aviso antes da hora.</div>`,
  ].join('');
}

const plain = (html: string): string =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

/** A janela e o motivo, lidos da descrição do card; `null` quando a linha da janela não está lá (ou não faz sentido). */
export function readNoticeText(description: string): { start: string; end: string; reason: string } | null {
  const text = plain(description);
  const window = WINDOW_LINE.exec(text);
  if (!window) return null;
  const start = zonedToIso(`${window[1]}T${window[2]}`);
  const end = zonedToIso(`${window[3]}T${window[4]}`);
  if (!start || !end || end <= start) return null;
  return { start, end, reason: REASON_LINE.exec(text)?.[1]?.trim() ?? '' };
}

/** O tipo de card do aviso: o primeiro preferido que o projeto tem, senão o primeiro que ele deixa criar. */
export function noticeCardType(available: readonly string[]): string | null {
  for (const wanted of NOTICE_CARD_TYPES) {
    const found = available.find((name) => name.toLowerCase() === wanted.toLowerCase());
    if (found) return found;
  }
  return available[0] ?? null;
}
