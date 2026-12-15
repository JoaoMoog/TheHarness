import type { Task } from '../model';
import { isBugFix } from './risk';

/**
 * Arquivos quentes e quem conhece (ideia 6, 15/12): o Git de cada repositório
 * diz, nos últimos 60 dias, quantas vezes cada arquivo mudou, quantas dessas
 * foram correção de bug e quem fez. Os que mais mudam e mais quebram são os
 * "quentes"; quem mais mexeu neles é quem conhece. Tudo é conta neste
 * computador, sem IA e sem custo.
 */

/** Quantos dias de histórico entram na conta. */
export const HEAT_DAYS = 60;
/** Quantos arquivos ficam guardados por repositório: os mais quentes. */
export const HEAT_KEEP = 60;
/** Quantas pessoas por arquivo. */
export const HEAT_PEOPLE = 4;
/** A partir de quantas correções de bug na janela um arquivo é "quente" para o aviso da tarefa. */
export const HOT_FIXES = 2;
/** Depois de quanto tempo a leitura é refeita. */
export const HEAT_STALE_HOURS = 12;

export interface FilePerson {
  name: string;
  /** Quantos commits da pessoa mexeram no arquivo na janela. */
  commits: number;
}

export interface FileHeat {
  path: string;
  /** Quantos commits mexeram no arquivo na janela. */
  changes: number;
  /** Quantos deles eram correção de bug. */
  fixes: number;
  /** Quem mexeu, de quem mais mexeu para quem menos. */
  people: FilePerson[];
  lastAt?: string;
}

export interface RepoHeat {
  repositoryId: string;
  repository: string;
  readAt: string;
  days: number;
  /** De onde o histórico foi lido (a branch de produção, ou a base). */
  branch: string;
  files: FileHeat[];
  problem?: string;
}

/** A nota do arquivo: correção de bug pesa três vezes uma mudança comum. */
export const heatScore = (file: Pick<FileHeat, 'changes' | 'fixes'>): number => file.changes + file.fixes * 2;

/**
 * Lê a saída de `git log --no-merges --format=%x1e%an%x1f%aI%x1f%s --name-only`:
 * um registro por commit (quem, quando, o assunto) seguido dos arquivos.
 */
export function parseHeatLog(text: string): FileHeat[] {
  const byPath = new Map<string, { changes: number; fixes: number; people: Map<string, number>; lastAt?: string }>();
  for (const record of text.split('\u001e')) {
    const lines = record.split(/\r?\n/);
    const head = lines.shift();
    if (!head) continue;
    const [author = '', at = '', subject = ''] = head.split('\u001f');
    const fix = isBugFix(subject);
    for (const raw of lines) {
      const path = raw.trim();
      if (!path) continue;
      const entry = byPath.get(path) ?? { changes: 0, fixes: 0, people: new Map<string, number>() };
      entry.changes += 1;
      if (fix) entry.fixes += 1;
      const name = author.trim() || '?';
      entry.people.set(name, (entry.people.get(name) ?? 0) + 1);
      if (at && (!entry.lastAt || at > entry.lastAt)) entry.lastAt = at;
      byPath.set(path, entry);
    }
  }
  return [...byPath.entries()].map(([path, entry]) => ({
    path,
    changes: entry.changes,
    fixes: entry.fixes,
    people: [...entry.people.entries()].map(([name, commits]) => ({ name, commits })).sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name, 'pt-BR')).slice(0, HEAT_PEOPLE),
    ...(entry.lastAt ? { lastAt: entry.lastAt } : {}),
  }));
}

/** Os mais quentes primeiro, só os que mudaram mais de uma vez (ou tiveram correção), até o limite. */
export function hottest(files: readonly FileHeat[], keep = HEAT_KEEP): FileHeat[] {
  return files
    .filter((file) => file.changes > 1 || file.fixes > 0)
    .sort((a, b) => heatScore(b) - heatScore(a) || b.fixes - a.fixes || a.path.localeCompare(b.path))
    .slice(0, keep);
}

/** A parte de cada pessoa no arquivo, em porcentagem inteira. */
export function shares(file: Pick<FileHeat, 'changes' | 'people'>): Array<{ name: string; share: number }> {
  return file.people.map((person) => ({ name: person.name, share: file.changes > 0 ? Math.round((person.commits / file.changes) * 100) : 0 }));
}

/** O quanto um arquivo está quente, de 0 a 1, em relação ao mais quente do repositório: para a cor do mapa. */
export function heatLevel(file: FileHeat, files: readonly FileHeat[]): number {
  const top = Math.max(1, ...files.map(heatScore));
  return Math.min(1, heatScore(file) / top);
}

/** A leitura precisa ser refeita: nunca lida, velha ou com problema. */
export function heatStale(heat: RepoHeat | undefined, now: string): boolean {
  if (!heat) return true;
  return Date.parse(now) - Date.parse(heat.readAt) > HEAT_STALE_HOURS * 3_600_000;
}

/** Um arquivo que a tarefa toca, como "repositório:caminho" (ou só o caminho, quando não se sabe o repositório). */
export interface TaskFile {
  repository?: string;
  path: string;
}

/** Os arquivos que a tarefa vai tocar ou tocou: a especificação, a pré-validação, a validação e a correção. */
export function taskFiles(task: Pick<Task, 'spec' | 'prevalidation' | 'reproduction' | 'fix'>): TaskFile[] {
  const split = (file: string): TaskFile => (file.includes(':') && !/^[a-z]:[\\/]/i.test(file) ? { repository: file.slice(0, file.indexOf(':')), path: file.slice(file.indexOf(':') + 1) } : { path: file });
  const found: TaskFile[] = [
    ...(task.spec?.files ?? []).map(split),
    ...(task.prevalidation?.findings ?? []).flatMap((finding) => (finding.path ? [{ ...(finding.repository ? { repository: finding.repository } : {}), path: finding.path }] : [])),
    ...(task.reproduction?.where ?? []).flatMap((point) => (point.path ? [{ ...(point.repository ? { repository: point.repository } : {}), path: point.path }] : [])),
    ...(task.fix?.branches ?? []).flatMap((branch) => branch.changedFiles.map((path) => ({ repository: branch.repository, path }))),
  ];
  const seen = new Set<string>();
  return found
    .map((file) => ({ ...file, path: file.path.replace(/\\/g, '/').replace(/^\.?\//, '') }))
    .filter((file) => {
      const key = `${file.repository ?? ''}:${file.path.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

const matches = (heat: string, wanted: string): boolean => {
  const a = heat.toLowerCase();
  const b = wanted.toLowerCase();
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
};

/** Um arquivo quente que a tarefa toca, com quem conhece. */
export interface HotTouch {
  repository: string;
  file: FileHeat;
}

/** Os arquivos quentes que a tarefa toca: os com correções de bug na janela, do mais quente ao menos. */
export function hotTouches(task: Pick<Task, 'spec' | 'prevalidation' | 'reproduction' | 'fix'>, heat: readonly RepoHeat[]): HotTouch[] {
  const wanted = taskFiles(task);
  const found: HotTouch[] = [];
  for (const repo of heat) {
    for (const file of repo.files) {
      if (file.fixes < HOT_FIXES) continue;
      if (wanted.some((each) => (!each.repository || each.repository === repo.repository) && matches(file.path, each.path))) found.push({ repository: repo.repository, file });
    }
  }
  return found.sort((a, b) => heatScore(b.file) - heatScore(a.file)).slice(0, 5);
}

/** O nome de quem está conectado aparece no Git: a pessoa não precisa ser apontada como quem conhece ela mesma. */
export function othersWhoKnow(file: FileHeat, me: string | undefined): Array<{ name: string; share: number }> {
  const mine = me?.trim().toLowerCase();
  return shares(file).filter((person) => !mine || (person.name.toLowerCase() !== mine && !mine.startsWith(person.name.toLowerCase())));
}

/** As leituras guardadas, conferidas: o que não tem a forma certa fica de fora. */
export function readHotspots(value: unknown): RepoHeat[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): RepoHeat[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const raw = entry as Record<string, unknown>;
    if (typeof raw['repositoryId'] !== 'string' || typeof raw['readAt'] !== 'string' || !Array.isArray(raw['files'])) return [];
    const files = (raw['files'] as unknown[]).flatMap((file): FileHeat[] => {
      if (typeof file !== 'object' || file === null) return [];
      const f = file as Record<string, unknown>;
      if (typeof f['path'] !== 'string') return [];
      const people = Array.isArray(f['people'])
        ? (f['people'] as unknown[]).flatMap((person) => (typeof person === 'object' && person !== null && typeof (person as Record<string, unknown>)['name'] === 'string' ? [{ name: String((person as Record<string, unknown>)['name']), commits: Number((person as Record<string, unknown>)['commits']) || 0 }] : []))
        : [];
      return [{ path: f['path'], changes: Number(f['changes']) || 0, fixes: Number(f['fixes']) || 0, people: people.slice(0, HEAT_PEOPLE), ...(typeof f['lastAt'] === 'string' ? { lastAt: f['lastAt'] } : {}) }];
    });
    return [
      {
        repositoryId: raw['repositoryId'],
        repository: typeof raw['repository'] === 'string' ? raw['repository'] : raw['repositoryId'],
        readAt: raw['readAt'],
        days: Number(raw['days']) || HEAT_DAYS,
        branch: typeof raw['branch'] === 'string' ? raw['branch'] : '',
        files: files.slice(0, HEAT_KEEP),
        ...(typeof raw['problem'] === 'string' ? { problem: raw['problem'] } : {}),
      },
    ];
  });
}
