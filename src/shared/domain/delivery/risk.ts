import type { EnvironmentId, ReleaseFreeze } from '../model';
import { freezeReason } from './freeze';
import type { FreezeReason } from './freeze';
import { isoToZoned } from './release';

/**
 * A previsão de risco de uma subida: uma nota de 0 a 100, antes de promover,
 * feita só do que o Git diz e da hora. Nada vai para a IA nem para a rede além
 * do Git. A nota soma quatro partes, cada uma com o seu teto:
 *
 * - **Tamanho** (até 35): quantas linhas e quantos arquivos mudam.
 * - **Arquivos sensíveis** (até 30): banco, infraestrutura, configuração,
 *   segurança e dinheiro, dependências.
 * - **Histórico de bugs** (até 20): correções de bug que já mexeram naqueles
 *   arquivos nos últimos meses.
 * - **Horário** (até 15): dia congelado, fim de semana, sexta à tarde, fora do
 *   expediente. Só conta para homologação e produção.
 */

/** O que muda num arquivo, como o `git diff --numstat` conta. Binário: sem linhas. */
export interface RiskFile {
  repository: string;
  path: string;
  added: number;
  removed: number;
}

/** O que o Git diz de uma subida: o que muda e quantas correções de bug já passaram por esses arquivos. */
export interface RiskFacts {
  files: RiskFile[];
  /** Por arquivo ("repositório:caminho"), quantos commits de correção de bug mexeram nele na janela. */
  bugFixes: Record<string, number>;
  /** Quantos dias para trás o histórico foi lido. */
  historyDays: number;
  /** Os repositórios que não deu para medir (sem clone neste computador, sem a branch, sem Git). */
  unmeasured: string[];
}

export type SensitiveKind = 'database' | 'infra' | 'config' | 'security' | 'dependencies';

export type RiskFactor =
  | { kind: 'size'; points: number; lines: number; files: number }
  | { kind: 'sensitive'; points: number; sensitive: SensitiveKind; paths: string[] }
  | { kind: 'history'; points: number; fixes: number; hot: Array<{ path: string; fixes: number }> }
  | { kind: 'timing'; points: number; timing: 'frozen' | 'weekend' | 'friday-afternoon' | 'night'; freeze?: FreezeReason };

export type RiskLevel = 'low' | 'medium' | 'high';

export interface RiskScore {
  /** De 0 a 100. */
  score: number;
  level: RiskLevel;
  /** O que somou pontos, do que mais pesou para o que menos pesou. */
  factors: RiskFactor[];
}

export const RISK_CAPS = { size: 35, sensitive: 30, history: 20, timing: 15 } as const;
/** A partir de quanto a nota é média, e alta. */
export const RISK_MEDIUM = 30;
export const RISK_HIGH = 60;
/** Quantos dias de histórico o Git lê para achar as correções de bug. */
export const RISK_HISTORY_DAYS = 180;

/**
 * Um commit de correção de bug, pela mensagem: "fix", "bug", "hotfix",
 * "corrige", "conserta", "revert". É uma aproximação, e é o que todo time
 * escreve.
 */
export const BUG_FIX_MESSAGE = /(^|[^a-z])(fix(es|ed)?|bug(fix)?|hotfix|corrig\w*|corre[cç][aã]o|conserta\w*|revert\w*)([^a-z]|$)/i;

export function isBugFix(subject: string): boolean {
  return BUG_FIX_MESSAGE.test(subject);
}

/** Os arquivos sensíveis, por tipo, e quanto cada tipo pesa quando aparece. */
const SENSITIVE: ReadonlyArray<{ kind: SensitiveKind; points: number; pattern: RegExp }> = [
  { kind: 'database', points: 15, pattern: /(^|\/)(migrations?|migrat\w*|db|database|sql|schema)(\/|$)|\.sql$|(^|\/)[^/]*migration[^/]*$/i },
  {
    kind: 'infra',
    points: 12,
    pattern: /(^|\/)(azure-pipelines[^/]*\.ya?ml|dockerfile[^/]*|docker-compose[^/]*\.ya?ml|serverless\.ya?ml|template\.ya?ml|buildspec\.ya?ml)$|\.tf$|\.bicep$|(^|\/)(\.azure-?pipelines|pipelines|infra|terraform|cloudformation|cdk|k8s|kubernetes|helm|deploy)(\/|$)/i,
  },
  { kind: 'config', points: 10, pattern: /(^|\/)(appsettings[^/]*\.json|web\.config|app\.config|\.env[^/]*|settings\.py|application[^/]*\.(ya?ml|properties))$|(^|\/)config(\/|$)/i },
  {
    kind: 'security',
    points: 10,
    pattern: /(auth|login|token|senha|password|permiss|crypt|secret|seguran|security|pagamento|payment|cobran|billing|boleto|juros|pix|fatura|invoice)/i,
  },
  {
    kind: 'dependencies',
    points: 8,
    pattern: /(^|\/)(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|[^/]+\.csproj|packages\.lock\.json|directory\.packages\.props|requirements[^/]*\.txt|poetry\.lock|pyproject\.toml|pom\.xml|build\.gradle(\.kts)?|go\.(mod|sum)|gemfile(\.lock)?)$/i,
  },
];

/** Os testes não são sensíveis, mesmo quando o nome fala de juros ou de login. */
const TEST_PATH = /(^|\/)(tests?|__tests__|specs?)(\/|$)|[._-](test|spec)s?\.[a-z]+$|Tests?\.(cs|java|kt|py|ts|js)$/i;

export function sensitiveKindOf(path: string): SensitiveKind | null {
  if (TEST_PATH.test(path)) return null;
  return SENSITIVE.find((rule) => rule.pattern.test(path))?.kind ?? null;
}

export const fileKey = (repository: string, path: string): string => `${repository}:${path}`;

/** Quantas linhas e arquivos viram quantos pontos: pequeno não pesa, e cresce devagar (de 16 linhas a ~1.000). */
function sizePoints(lines: number, files: number): number {
  const byLines = Math.max(0, (Math.log2(lines + 1) - 4) * 5);
  const byFiles = files > 30 ? 5 : files > 10 ? 3 : 0;
  return Math.min(RISK_CAPS.size, Math.round(byLines + byFiles));
}

/**
 * O horário da subida no dia de Brasília: dia congelado (só produção), fim de
 * semana, sexta à tarde (das 14h em diante) ou fora do expediente (antes das
 * 8h ou das 19h em diante).
 */
function timingFactor(at: Date | string, environment: EnvironmentId, freeze: ReleaseFreeze | undefined): RiskFactor | null {
  if (environment === 'dev') return null;
  const scale = environment === 'prod' ? 1 : 0.5;
  const points = (full: number) => Math.round(full * scale);
  const frozen = environment === 'prod' ? freezeReason(at, freeze) : null;
  if (frozen) return { kind: 'timing', points: points(RISK_CAPS.timing), timing: 'frozen', freeze: frozen };
  const zoned = isoToZoned(typeof at === 'string' ? new Date(at) : at);
  const [year, month, day] = zoned.slice(0, 10).split('-').map(Number) as [number, number, number];
  const hour = Number(zoned.slice(11, 13));
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  if (weekday === 0 || weekday === 6) return { kind: 'timing', points: points(12), timing: 'weekend' };
  if (weekday === 5 && hour >= 14) return { kind: 'timing', points: points(12), timing: 'friday-afternoon' };
  if (hour < 8 || hour >= 19) return { kind: 'timing', points: points(8), timing: 'night' };
  return null;
}

function levelOf(score: number): RiskLevel {
  return score >= RISK_HIGH ? 'high' : score >= RISK_MEDIUM ? 'medium' : 'low';
}

/** A nota de uma subida para `environment`, se ela acontecer em `at`. */
export function scoreRisk(facts: RiskFacts, input: { at: Date | string; environment: EnvironmentId; freeze?: ReleaseFreeze }): RiskScore {
  const factors: RiskFactor[] = [];

  const lines = facts.files.reduce((sum, file) => sum + file.added + file.removed, 0);
  const size = sizePoints(lines, facts.files.length);
  if (size > 0) factors.push({ kind: 'size', points: size, lines, files: facts.files.length });

  // Cada tipo de arquivo sensível pesa uma vez, por mais arquivos dele que mudem.
  const byKind = new Map<SensitiveKind, string[]>();
  for (const file of facts.files) {
    const kind = sensitiveKindOf(file.path);
    if (kind) byKind.set(kind, [...(byKind.get(kind) ?? []), file.path]);
  }
  let sensitiveLeft: number = RISK_CAPS.sensitive;
  for (const rule of SENSITIVE) {
    const paths = byKind.get(rule.kind);
    if (!paths || sensitiveLeft <= 0) continue;
    const points = Math.min(rule.points, sensitiveLeft);
    sensitiveLeft -= points;
    factors.push({ kind: 'sensitive', points, sensitive: rule.kind, paths });
  }

  const hot = facts.files
    .map((file) => ({ path: file.path, fixes: facts.bugFixes[fileKey(file.repository, file.path)] ?? 0 }))
    .filter((file) => file.fixes > 0)
    .sort((a, b) => b.fixes - a.fixes || a.path.localeCompare(b.path));
  const fixes = hot.reduce((sum, file) => sum + file.fixes, 0);
  if (fixes > 0) factors.push({ kind: 'history', points: Math.min(RISK_CAPS.history, fixes * 4), fixes, hot });

  const timing = timingFactor(input.at, input.environment, input.freeze);
  if (timing && timing.points > 0) factors.push(timing);

  factors.sort((a, b) => b.points - a.points);
  const score = Math.min(100, factors.reduce((sum, factor) => sum + factor.points, 0));
  return { score, level: levelOf(score), factors };
}

/** Junta o que o Git disse de cada repositório numa coisa só. */
export function mergeRiskFacts(parts: readonly RiskFacts[]): RiskFacts {
  const seen = new Set<string>();
  const files: RiskFile[] = [];
  for (const file of parts.flatMap((part) => part.files)) {
    const key = fileKey(file.repository, file.path);
    if (seen.has(key)) continue;
    seen.add(key);
    files.push(file);
  }
  return {
    files,
    bugFixes: Object.assign({}, ...parts.map((part) => part.bugFixes)) as Record<string, number>,
    historyDays: Math.max(RISK_HISTORY_DAYS, ...parts.map((part) => part.historyDays)),
    unmeasured: [...new Set(parts.flatMap((part) => part.unmeasured))],
  };
}

/** Lê o `git diff --numstat`: "adicionadas<tab>removidas<tab>caminho"; binário vem com "-". */
export function parseNumstat(repository: string, text: string): RiskFile[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const match = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(line.trim());
    if (!match) return [];
    return [{ repository, path: match[3]!, added: match[1] === '-' ? 0 : Number(match[1]), removed: match[2] === '-' ? 0 : Number(match[2]) }];
  });
}

/**
 * Lê um `git log --format=%x1e%s --name-only`: cada commit começa com o
 * separador e a mensagem; as linhas seguintes são os arquivos. Conta, por
 * arquivo, os commits de correção de bug.
 */
export function countBugFixes(repository: string, text: string, only?: ReadonlySet<string>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const chunk of text.split('\x1e').slice(1)) {
    const [subject = '', ...paths] = chunk.split(/\r?\n/).map((line) => line.trim());
    if (!isBugFix(subject)) continue;
    for (const path of new Set(paths.filter(Boolean))) {
      if (only && !only.has(path)) continue;
      const key = fileKey(repository, path);
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}
