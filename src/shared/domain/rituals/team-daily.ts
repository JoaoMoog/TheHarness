import type { Snapshot } from '../snapshot';
import { teamPeople } from '../delivery/team';
import { inTeam, personKey } from '../delivery/team-view';
import type { TeamBranch } from '../delivery/team';
import { t } from '../../presentation/textos';

/**
 * O modo daily (0.50.0): a pessoa compartilha a tela na daily e o Maestro
 * passa pessoa por pessoa, com letra grande, o que cada uma fez no último dia
 * de trabalho, o que tem agora e onde está travada, com um cronômetro. Vem do
 * "O time agora" (as branches de cada um no Azure DevOps) e, para a própria
 * pessoa, das tarefas dela. Nada de custos nem de coisa privada: só o que o
 * time já vê no Azure.
 */

/** Quanto cada pessoa fala, em segundos. */
export const DAILY_SECONDS = 120;
/** Quantas linhas de cada coisa cabem na tela. */
const LINES = 3;

export interface DailyPerson {
  key: string;
  name: string;
  mine: boolean;
  /** O que fez no último dia de trabalho. */
  yesterday: string[];
  /** O que tem agora. */
  today: string[];
  /** Onde está travada. */
  stuck: string[];
}

const DAY = 86_400_000;

/** O começo do último dia de trabalho antes de hoje (sexta, numa segunda). */
export function lastWorkdayStart(now: Date): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  do start.setTime(start.getTime() - DAY);
  while (start.getDay() === 0 || start.getDay() === 6);
  return start;
}

const branchLine = (branch: TeamBranch): string => (branch.pullRequest ? `${branch.pullRequest.title}` : branch.lastCommit || branch.branch);

/** As pessoas do time, cada uma com o que fez, o que tem e onde travou; a própria pessoa por último. */
export function teamDaily(snapshot: Pick<Snapshot, 'team' | 'tasks' | 'flowLog'> & { settings?: Pick<Snapshot['settings'], 'teamRoster'> }, now: Date, me: string): DailyPerson[] {
  const d = t.rituals.daily;
  const since = lastWorkdayStart(now).getTime();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  // Quem o líder tirou do time não entra na daily.
  const roster = snapshot.settings?.teamRoster;
  const team = snapshot.team && roster ? { ...snapshot.team, branches: snapshot.team.branches.filter((branch) => branch.mine || inTeam(roster, personKey(branch.author, branch.authorEmail))) } : snapshot.team;
  const people = teamPeople(team).map((person): DailyPerson => {
    const yesterday = person.branches.filter((branch) => {
      const at = Date.parse(branch.lastCommitAt);
      return at >= since && at < today.getTime() + DAY;
    });
    const active = person.branches.filter((branch) => now.getTime() - Date.parse(branch.lastCommitAt) <= 5 * DAY);
    const stuck = person.branches.flatMap((branch) => (branch.pipeline?.status === 'failed' ? [d.pipelineFailed(branch.pipeline.name, branch.branch)] : []));
    return {
      key: person.name.toLowerCase(),
      name: person.name,
      mine: false,
      yesterday: unique(yesterday.map((branch) => `${branch.repository} · ${branch.lastCommit}`)).slice(0, LINES),
      today: unique(active.map((branch) => (branch.pullRequest?.environment ? d.prTo(branchLine(branch), branch.pullRequest.environment) : branchLine(branch)))).slice(0, LINES),
      stuck: unique(stuck).slice(0, LINES),
    };
  });
  return [...people, minePerson(snapshot, now, me, since)];
}

const unique = (lines: readonly string[]): string[] => [...new Set(lines.map((line) => line.trim()).filter(Boolean))];

/** A própria pessoa: o que as tarefas dela dizem. */
function minePerson(snapshot: Pick<Snapshot, 'tasks' | 'flowLog'>, now: Date, me: string, since: number): DailyPerson {
  const d = t.rituals.daily;
  const ref = (task: { cardId?: number; title: string }): string => `${task.cardId === undefined ? '' : `#${task.cardId} `}${task.title}`;
  const movedYesterday = new Set((snapshot.flowLog ?? []).filter((mark) => Date.parse(mark.at) >= since && Date.parse(mark.at) < now.getTime()).map((mark) => mark.taskId));
  const yesterday = snapshot.tasks.filter((task) => movedYesterday.has(task.id) || (task.stage === 'done' && Date.parse(task.lastActivityAt) >= since));
  const today = snapshot.tasks.filter((task) => task.stage === 'doing' || task.stage === 'homologation');
  const stuck = snapshot.tasks.filter((task) => task.stage !== 'done' && task.waitingOn).map((task) => d.waitingOn(ref(task), task.waitingOn!.who));
  return {
    key: 'me',
    name: me || d.me,
    mine: true,
    yesterday: unique(yesterday.map((task) => (task.stage === 'done' ? d.finished(ref(task)) : ref(task)))).slice(0, LINES),
    today: unique(today.map(ref)).slice(0, LINES),
    stuck: unique(stuck).slice(0, LINES),
  };
}

/** O resumo para o grupo do time, depois da daily: quem fez o quê e o que ficou travado. */
export function dailySummaryText(people: readonly DailyPerson[], now: Date): string {
  const d = t.rituals.daily;
  const lines = [d.summaryTitle(now)];
  for (const person of people) {
    if (person.today.length === 0 && person.yesterday.length === 0 && person.stuck.length === 0) continue;
    lines.push('', `${person.name}:`);
    if (person.yesterday.length > 0) lines.push(`- ${d.yesterday}: ${person.yesterday.join('; ')}`);
    if (person.today.length > 0) lines.push(`- ${d.today}: ${person.today.join('; ')}`);
    if (person.stuck.length > 0) lines.push(`- ${d.stuck}: ${person.stuck.join('; ')}`);
  }
  const stuck = people.flatMap((person) => person.stuck.map((line) => `${person.name}: ${line}`));
  if (stuck.length > 0) lines.push('', d.afterDaily, ...stuck.map((line) => `- ${line}`));
  return lines.join('\n');
}
