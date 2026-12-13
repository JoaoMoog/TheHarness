import type { Task } from '../model';
import type { RiskFile, RiskScore, SensitiveKind } from '../delivery/risk';
import { sensitiveKindOf } from '../delivery/risk';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { ROLLBACK_FILE } from './done';
import type { ChangeSize, SplitSuggestion } from './model';

/**
 * O tamanho da mudança (ideia "PR pequeno") e a revisão do tamanho do risco.
 *
 * - Um PR que passa de PR_LIMITE_LINHAS (400 por padrão) ganha um aviso, e a
 *   IA sugere como dividir. Arquivos de lock e gerados não contam: ninguém
 *   revisa um package-lock.
 * - A revisão pede o tanto de gente que o risco pede (REVISAO_PELO_RISCO):
 *   risco baixo e testes verdes, ou só texto e configuração, ficam com a
 *   revisão da IA e um ok rápido; risco alto pede duas pessoas, obrigatórias
 *   no pull request.
 */

export const DEFAULT_PR_LIMIT = 400;
export const DEFAULT_LOW_UNTIL = 30;
export const DEFAULT_HIGH_FROM = 60;
const BIGGEST = 40;

/** Arquivos que não se revisa linha a linha: locks, gerados, minificados, snapshots. */
const NOT_REVIEWED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|packages\.lock\.json|poetry\.lock|gemfile\.lock|go\.sum|composer\.lock|cargo\.lock)$|\.min\.(js|css)$|\.snap$|(^|\/)(dist|build|out|bin|obj|generated|__generated__)\/|\.designer\.cs$|\.g\.cs$/i;

/** Só texto, documentação ou configuração: o que não muda o comportamento do código. */
const TEXT_OR_CONFIG = /\.(md|markdown|txt|rst|adoc|resx|po|pot|csv|png|jpe?g|svg|gif|ico)$|(^|\/)(docs?|i18n|locales?|translations?)\//i;
const CONFIG_FILE = /(^|\/)(appsettings[^/]*\.json|web\.config|app\.config|\.env[^/]*|[^/]*\.(ya?ml|ini|properties|toml|editorconfig))$/i;

export const isReviewed = (path: string): boolean => !NOT_REVIEWED.test(path);

/** O tamanho da mudança a partir do que o Git disse (as mesmas linhas da nota de risco). */
export function changeSize(files: readonly RiskFile[], risk: Pick<RiskScore, 'score'>, at: string): ChangeSize {
  const counted = files.filter((file) => isReviewed(file.path));
  const lines = counted.reduce((sum, file) => sum + file.added + file.removed, 0);
  const sensitive = [...new Set(files.map((file) => sensitiveKindOf(file.path)).filter((kind): kind is SensitiveKind => kind !== null))];
  const onlyTextOrConfig = counted.length > 0 && counted.every((file) => TEXT_OR_CONFIG.test(file.path) || CONFIG_FILE.test(file.path));
  const biggest = [...counted]
    .sort((a, b) => b.added + b.removed - (a.added + a.removed) || a.path.localeCompare(b.path))
    .slice(0, BIGGEST)
    .map((file) => ({ repository: file.repository, path: file.path, lines: file.added + file.removed }));
  return {
    at,
    lines,
    files: counted.length,
    sensitive,
    score: risk.score,
    onlyTextOrConfig,
    ...(files.some((file) => ROLLBACK_FILE.test(file.path)) ? { rollbackFile: true } : {}),
    biggest,
  };
}

export const isBig = (size: Pick<ChangeSize, 'lines'>, limit: number): boolean => size.lines > limit;

/* -------------------------------------------- revisão do tamanho do risco */

/** `light`: a IA e um ok rápido; `normal`: as regras do repositório; `double`: duas pessoas obrigatórias. */
export type ReviewTier = 'light' | 'normal' | 'double';

export type TierReason = 'low-risk' | 'tests-green' | 'text-or-config' | 'high-risk' | 'sensitive' | 'big' | 'medium-risk' | 'tests-not-green';

export interface ReviewRules {
  on: boolean;
  /** Abaixo disto, a nota de risco é baixa. */
  lowUntil: number;
  /** Disto para cima, a nota é alta. */
  highFrom: number;
  /** O tamanho máximo de um PR, em linhas. */
  limit: number;
}

export interface ReviewPlan {
  tier: ReviewTier;
  reasons: TierReason[];
  /** Quantas pessoas o pull request pede como obrigatórias. */
  requiredPeople: number;
}

/** Banco e segurança/dinheiro pedem sempre duas pessoas, qualquer que seja a nota. */
const DOUBLE_KINDS: readonly SensitiveKind[] = ['database', 'security'];

/** Quanta revisão a mudança pede, pelas regras da pessoa. */
export function reviewPlan(size: ChangeSize, task: Pick<Task, 'review'>, rules: ReviewRules): ReviewPlan {
  if (!rules.on) return { tier: 'normal', reasons: [], requiredPeople: 0 };
  const tests = task.review.tests ?? [];
  // Um repositório que não diz como se testa (`no-command`) não conta como verde: ninguém sabe se ele passa.
  const green = tests.some((each) => each.status === 'passed') && !tests.some((each) => each.status === 'failed' || each.reason === 'no-command');
  const touchy = size.sensitive.filter((kind) => DOUBLE_KINDS.includes(kind));
  if (size.score >= rules.highFrom || touchy.length > 0) {
    const reasons: TierReason[] = [];
    if (size.score >= rules.highFrom) reasons.push('high-risk');
    if (touchy.length > 0) reasons.push('sensitive');
    if (isBig(size, rules.limit)) reasons.push('big');
    return { tier: 'double', reasons, requiredPeople: 2 };
  }
  if (size.onlyTextOrConfig && !isBig(size, rules.limit)) return { tier: 'light', reasons: ['text-or-config'], requiredPeople: 0 };
  if (size.score < rules.lowUntil && green && !isBig(size, rules.limit)) return { tier: 'light', reasons: ['low-risk', 'tests-green'], requiredPeople: 0 };
  const reasons: TierReason[] = [];
  if (size.score >= rules.lowUntil) reasons.push('medium-risk');
  if (!green) reasons.push('tests-not-green');
  if (isBig(size, rules.limit)) reasons.push('big');
  return { tier: 'normal', reasons, requiredPeople: 0 };
}

/* ------------------------------------------------ como dividir um PR grande */

const MAX_PARTS = 6;

/**
 * Sem a IA, uma sugestão pelas pastas: cada pasta de cima vira uma parte, as
 * maiores primeiro, e o que sobra junta numa última.
 */
export function splitByFolder(size: ChangeSize, files: readonly RiskFile[], at: string, names: { part: (folder: string) => string; rest: string; why: (lines: number) => string }): SplitSuggestion {
  const groups = new Map<string, { files: string[]; lines: number }>();
  for (const file of files.filter((each) => isReviewed(each.path))) {
    const parts = file.path.split('/');
    const folder = parts.length > 2 ? `${parts[0]}/${parts[1]}` : (parts[0] ?? file.path);
    const key = `${file.repository}:${folder}`;
    const group = groups.get(key) ?? { files: [], lines: 0 };
    group.files.push(file.path);
    group.lines += file.added + file.removed;
    groups.set(key, group);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].lines - a[1].lines);
  const head = ordered.slice(0, MAX_PARTS - 1);
  const tail = ordered.slice(MAX_PARTS - 1);
  const parts = head.map(([key, group]) => ({ title: names.part(key.slice(key.indexOf(':') + 1)), files: group.files, why: names.why(group.lines) }));
  if (tail.length > 0) {
    const lines = tail.reduce((sum, [, group]) => sum + group.lines, 0);
    parts.push({ title: names.rest, files: tail.flatMap(([, group]) => group.files), why: names.why(lines) });
  }
  void size;
  return { at, by: 'rules', parts };
}

/** Lê a sugestão da IA: cada parte com título, arquivos e o porquê. */
export function readSplitAnswer(raw: unknown): SplitSuggestion['parts'] | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer) || !Array.isArray(answer['parts'])) return null;
  const parts = answer['parts']
    .flatMap((part) => {
      if (!isRecord(part)) return [];
      const title = cleanText(part['title'], 140, { oneLine: true });
      const why = cleanText(part['why'], 300, { oneLine: true });
      const files = (Array.isArray(part['files']) ? part['files'] : []).filter((file): file is string => typeof file === 'string' && file.length < 300).slice(0, 60);
      return title ? [{ title, files, why }] : [];
    })
    .slice(0, MAX_PARTS);
  return parts.length >= 2 ? parts : null;
}
