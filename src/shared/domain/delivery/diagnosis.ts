import type { Release, ReleaseDiagnosis, ReleaseHealth, ReleaseSuspect, SuspectClue } from '../model';
import { firedAfterStart } from './health';

/**
 * O diagnóstico de uma Subida que piorou produção: qual dos commits dela
 * provavelmente causou o problema. É uma conta simples, sem IA e sem rede,
 * com o que a conferida da saúde já viu (os alarmes que dispararam e as linhas
 * de erro dos logs) e com os arquivos que cada commit mexeu:
 *
 * - um arquivo do commit aparece nos erros (um stack trace cita `Juros.cs`): pista forte;
 * - o nome do arquivo, sem a extensão, aparece nos erros: pista boa;
 * - uma palavra do título ou de uma pasta do commit aparece nos erros, ou no nome de um alarme: pista fraca;
 * - o commit mexe em configuração, banco ou dependências, ou é grande: desempata.
 *
 * Quem lê os arquivos dos commits é `application/delivery/health`, pelo git.
 */

/** O que o git diz de um commit que a Subida levou. */
export interface CommitChanges {
  sha: string;
  subject: string;
  files: Array<{ path: string; added: number; removed: number }>;
}

/** Os commits de um repositório, como a Subida levou. Sem `changes`, só os títulos (o git não deixou ler). */
export interface RepositoryChanges {
  repository: string;
  changes: CommitChanges[];
}

/** Quantos suspeitos guardar. */
const KEEP = 5;
/** Quantos arquivos guardar de cada suspeito. */
const FILES_KEPT = 8;
/** A partir de quantas linhas mudadas um commit conta como grande. */
const LARGE_LINES = 300;

/** Nomes que aparecem em todo lugar e não dizem nada. */
const GENERIC = new Set([
  'index', 'main', 'program', 'startup', 'utils', 'util', 'helpers', 'helper', 'common', 'shared', 'types', 'constants',
  'readme', 'package', 'tests', 'test', 'spec', 'service', 'services', 'controller', 'controllers', 'model', 'models',
  'source', 'src', 'lib', 'app', 'apps', 'core', 'error', 'errors', 'exception', 'exceptions', 'warning', 'debug', 'info',
  'prod', 'production', 'producao', 'alarm', 'alarme', 'high', 'alto', 'alta', 'count', 'rate', 'latency', 'latencia',
  'ajuste', 'ajustes', 'corrige', 'correcao', 'merge', 'release', 'commit', 'parte', 'update', 'atualiza', 'adiciona',
  'remove', 'cherry', 'picked', 'from', 'para', 'com', 'sem', 'mais', 'menos', 'quando', 'como', 'null', 'undefined',
  'object', 'string', 'number', 'system', 'function', 'value', 'line', 'linha', 'file', 'arquivo',
]);

/** Arquivos em que uma mudança costuma derrubar produção. */
const SENSITIVE = [
  /(^|\/)(appsettings[^/]*\.json|web\.config|\.env[^/]*|application[^/]*\.(ya?ml|properties)|settings\.py)$/i,
  /(^|\/)(migrations?|db|database|sql)\//i,
  /\.sql$/i,
  /(^|\/)(package\.json|package-lock\.json|[^/]+\.csproj|packages\.config|pom\.xml|build\.gradle|requirements\.txt|go\.mod|Gemfile(\.lock)?)$/i,
  /(^|\/)(Dockerfile|docker-compose[^/]*\.ya?ml|serverless\.ya?ml|template\.ya?ml|[^/]+\.tf)$/i,
];

const normalize = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** As palavras de um texto, sem acento, em minúsculas, com 4 letras ou mais e que dizem algo. */
export function wordsOf(text: string): Set<string> {
  // camelCase e PascalCase viram palavras separadas, e a palavra inteira também conta.
  const spaced = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  const words = new Set<string>();
  for (const raw of [...normalize(spaced).split(/[^a-z0-9]+/), ...normalize(text).split(/[^a-z0-9]+/)]) {
    if (raw.length >= 4 && !GENERIC.has(raw) && !/^\d+$/.test(raw)) words.add(raw);
  }
  return words;
}

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
const stemOf = (name: string): string => name.replace(/\.[^.]+$/, '');

/** O que a saúde viu, num texto só: os alarmes que dispararam depois da Subida e as linhas de erro. */
export function evidenceOf(health: Pick<ReleaseHealth, 'firing' | 'firedAfter' | 'errors' | 'startedAt'>): { text: string; alarms: string[] } {
  const firing = health.firing.filter((alarm) => firedAfterStart(alarm, health.startedAt));
  const alarms = [...new Set([...firing.map((alarm) => alarm.name), ...health.firedAfter])];
  const text = [...firing.map((alarm) => alarm.reason ?? ''), ...health.errors.flatMap((each) => each.samples)].join('\n');
  return { text, alarms };
}

/** A tarefa que levou um commit: pelo título, já que o cherry-pick muda o sha. */
function taskOf(release: Release, repository: string, commit: { sha: string; subject: string }): string | undefined {
  const branch = release.branches.find((each) => each.repository === repository);
  return branch?.picked.find((entry) => entry.commits.some((each) => each.sha === commit.sha || each.subject === commit.subject))?.taskId;
}

/** Os commits que a Subida levou, pelo que ela mesma guardou (sem os arquivos): quando o git não deixa ler. */
export function changesFromRelease(release: Release): RepositoryChanges[] {
  return release.branches.map((branch) => ({
    repository: branch.repository,
    changes: branch.picked.flatMap((entry) => entry.commits.map((commit) => ({ sha: commit.sha, subject: commit.subject, files: [] }))),
  }));
}

function scoreCommit(commit: CommitChanges, evidence: string, evidenceWords: Set<string>, alarms: string[]): { score: number; clues: SuspectClue[] } {
  const clues: SuspectClue[] = [];
  let score = 0;
  const lowered = normalize(evidence);

  // Arquivos citados nos erros: o nome inteiro vale mais que o nome sem extensão.
  let fileHits = 0;
  for (const file of commit.files) {
    if (fileHits >= 3) break;
    const name = baseName(file.path);
    const stem = stemOf(name);
    if (name.length >= 5 && lowered.includes(normalize(name))) {
      score += 5;
      fileHits += 1;
      clues.push({ kind: 'file-in-errors', file: file.path });
    } else if (stem.length >= 4 && !GENERIC.has(normalize(stem)) && evidenceWords.has(normalize(stem))) {
      score += 3;
      fileHits += 1;
      clues.push({ kind: 'file-in-errors', file: file.path });
    }
  }

  // Palavras do título e das pastas do commit que aparecem nos erros.
  const own = new Set([...wordsOf(commit.subject), ...commit.files.flatMap((file) => [...wordsOf(file.path.split(/[\\/]/).slice(0, -1).join(' '))])]);
  const named = new Set(clues.flatMap((clue) => (clue.kind === 'file-in-errors' ? [...wordsOf(stemOf(baseName(clue.file)))] : [])));
  let wordHits = 0;
  for (const word of own) {
    if (wordHits >= 3) break;
    if (named.has(word) || !evidenceWords.has(word)) continue;
    score += 1;
    wordHits += 1;
    clues.push({ kind: 'word-in-errors', word });
  }

  // Um alarme com nome de alguma coisa que o commit mexeu.
  for (const alarm of alarms) {
    const hit = [...wordsOf(alarm)].find((word) => own.has(word) || commit.files.some((file) => wordsOf(stemOf(baseName(file.path))).has(word)));
    if (hit) {
      score += 2;
      clues.push({ kind: 'alarm', alarm, word: hit });
    }
  }

  // A mesma palavra no alarme e nos erros: a pista do alarme diz mais, e a outra sai da frase (a nota fica).
  const alarmWords = new Set(clues.flatMap((clue) => (clue.kind === 'alarm' ? [clue.word] : [])));
  const kept = clues.filter((clue) => clue.kind !== 'word-in-errors' || !alarmWords.has(clue.word));
  clues.length = 0;
  clues.push(...kept);

  const sensitive = commit.files.find((file) => SENSITIVE.some((pattern) => pattern.test(file.path.replace(/\\/g, '/'))));
  if (sensitive) {
    score += 1;
    clues.push({ kind: 'sensitive', file: sensitive.path });
  }
  const lines = commit.files.reduce((sum, file) => sum + file.added + file.removed, 0);
  if (lines >= LARGE_LINES) {
    score += 1;
    clues.push({ kind: 'large', lines });
  }
  return { score, clues };
}

/**
 * Os commits da Subida, do mais para o menos suspeito, com as pistas de cada
 * um. Empate fica com o commit que mudou mais linhas e, depois, com o mais
 * novo (o último a entrar).
 */
export function diagnose(input: {
  release: Release;
  health: Pick<ReleaseHealth, 'firing' | 'firedAfter' | 'errors' | 'startedAt'>;
  repositories: readonly RepositoryChanges[];
  at: string;
  problem?: string;
}): ReleaseDiagnosis {
  const { text, alarms } = evidenceOf(input.health);
  const evidenceWords = wordsOf(text);
  const all = input.repositories.flatMap((repo) => repo.changes.map((commit, order) => ({ repository: repo.repository, commit, order })));
  const ranked = all
    .map(({ repository, commit, order }) => {
      const { score, clues } = scoreCommit(commit, text, evidenceWords, alarms);
      const taskId = taskOf(input.release, repository, commit);
      const lines = commit.files.reduce((sum, file) => sum + file.added + file.removed, 0);
      const suspect: ReleaseSuspect = {
        repository,
        sha: commit.sha,
        subject: commit.subject,
        ...(taskId ? { taskId } : {}),
        score,
        clues,
        files: commit.files.slice(0, FILES_KEPT).map((file) => file.path),
      };
      return { suspect, lines, order };
    })
    .sort((a, b) => b.suspect.score - a.suspect.score || b.lines - a.lines || b.order - a.order)
    .map((each) => each.suspect);

  if (ranked.length === 1) ranked[0] = { ...ranked[0]!, clues: [{ kind: 'only' }, ...ranked[0]!.clues] };
  const [first, second] = ranked;
  const strong = first?.clues.some((clue) => clue.kind === 'file-in-errors') ?? false;
  const confidence: ReleaseDiagnosis['confidence'] =
    ranked.length === 1 || (strong && first!.score >= 5 && (!second || second.score < first!.score))
      ? 'high'
      : first && first.score >= 2 && (!second || second.score < first.score)
        ? 'medium'
        : 'low';
  return {
    at: input.at,
    confidence,
    suspects: ranked.slice(0, KEEP),
    ...(input.problem ? { problem: input.problem } : {}),
  };
}

/** O suspeito principal, quando o diagnóstico aponta para alguém (com confiança baixa, ninguém). */
export function mainSuspect(diagnosis: ReleaseDiagnosis | undefined): ReleaseSuspect | undefined {
  return diagnosis && diagnosis.confidence !== 'low' ? diagnosis.suspects[0] : undefined;
}

/**
 * Lê a saída de `git log --numstat --format=%x1e%H%x1f%s`: os commits, do mais
 * antigo para o mais novo, com as linhas mudadas por arquivo. Um arquivo
 * binário conta 0 linhas; um renomeado fica com o nome novo.
 */
export function parseNumstatLog(output: string): CommitChanges[] {
  const commits: CommitChanges[] = [];
  for (const record of output.split('\x1e')) {
    const [head, ...lines] = record.split(/\r?\n/);
    if (!head?.includes('\x1f')) continue;
    const [sha, subject = ''] = head.split('\x1f');
    if (!sha?.trim()) continue;
    const files: CommitChanges['files'] = [];
    for (const line of lines) {
      const match = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
      if (!match) continue;
      const path = match[3]!
        .replace(/\{[^{}]* => ([^{}]*)\}/g, '$1')
        .replace(/^.* => /, '')
        .replace(/\/\//g, '/');
      files.push({ path, added: match[1] === '-' ? 0 : Number(match[1]), removed: match[2] === '-' ? 0 : Number(match[2]) });
    }
    commits.push({ sha: sha.trim(), subject: subject.trim(), files });
  }
  return commits.reverse();
}
