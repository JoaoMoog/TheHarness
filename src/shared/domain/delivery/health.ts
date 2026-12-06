import type { HealthAlarm, HealthLogErrors, HealthVerdict, Release, ReleaseHealth, Variable } from '../model';
import { variableValue } from '../connections/variables';

/**
 * A saúde de produção depois de uma Subida: por uma janela de alguns minutos
 * depois de ela ficar no ar, o app olha os alarmes do CloudWatch e os erros
 * nos logs da AWS, e diz se produção está bem, se pede atenção ou se está
 * ruim. Tudo aqui é regra, sem rede: quem pergunta à AWS é `application/delivery/health`.
 */

export interface HealthConfig {
  /** Por quantos minutos olhar; 0 desliga a conferida. */
  minutes: number;
  /** Os prefixos dos nomes dos alarmes; vazio, todos os alarmes da região. */
  alarmPrefixes: string[];
  /** Os grupos de logs onde procurar erros. */
  logGroups: string[];
  /** O filtro do CloudWatch Logs que diz o que é um erro. */
  errorPattern: string;
  /** Mais erros do que isso, somando os grupos, é produção ruim. */
  errorLimit: number;
}

/** Uma lista separada por vírgula, ponto e vírgula ou linhas. */
const listOf = (value: string | undefined): string[] =>
  [...new Set((value ?? '').split(/[,;\n]/).map((each) => each.trim()).filter(Boolean))];

const numberOf = (value: string | undefined, fallback: number): number => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : fallback;
};

/** O que está em Ajustes › Administração, pronto para usar. */
export function healthConfig(variables: readonly Variable[]): HealthConfig {
  return {
    minutes: Math.min(numberOf(variableValue(variables, 'SAUDE_JANELA_MINUTOS'), 30), 24 * 60),
    alarmPrefixes: listOf(variableValue(variables, 'SAUDE_ALARMES')),
    logGroups: listOf(variableValue(variables, 'SAUDE_LOGS')),
    errorPattern: variableValue(variables, 'SAUDE_FILTRO_ERRO')?.trim() ?? '',
    errorLimit: Math.max(1, numberOf(variableValue(variables, 'SAUDE_LIMITE_ERROS'), 20)),
  };
}

/** Quando a Subida ficou no ar: a última mudança dela, que foi ficar no ar. */
export const liveSince = (release: Release): string => release.updatedAt ?? release.createdAt;

/**
 * Se é hora de começar a olhar a saúde de uma Subida: ela está no ar, ninguém
 * olhou ainda, e ficou no ar dentro da janela (uma Subida antiga, de antes de
 * o app saber conferir, fica como está).
 */
export function shouldStartWatching(release: Release, now: string, minutes: number): boolean {
  if (release.status !== 'live' || release.health || minutes <= 0) return false;
  const since = new Date(liveSince(release)).getTime();
  return Number.isFinite(since) && new Date(now).getTime() - since < minutes * 60_000;
}

/** O começo da conferida: a janela, ainda sem nada visto. */
export function startHealth(release: Release, minutes: number, available: boolean): ReleaseHealth {
  const startedAt = liveSince(release);
  return {
    status: available ? 'watching' : 'unavailable',
    startedAt,
    endsAt: new Date(new Date(startedAt).getTime() + minutes * 60_000).toISOString(),
    minutes,
    checks: 0,
    firing: [],
    firedAfter: [],
    errors: [],
  };
}

const ORDER: Record<HealthVerdict, number> = { ok: 0, attention: 1, bad: 2 };

/** O pior dos dois. */
export const worse = (a: HealthVerdict | undefined, b: HealthVerdict): HealthVerdict => (a && ORDER[a] > ORDER[b] ? a : b);

/** Um alarme que entrou em alarme depois da Subida (ou sem data: na dúvida, conta). */
export const firedAfterStart = (alarm: HealthAlarm, startedAt: string): boolean =>
  !alarm.since || new Date(alarm.since).getTime() >= new Date(startedAt).getTime();

/** Os erros somados de todos os grupos. */
export const totalErrors = (errors: readonly HealthLogErrors[]): number => errors.reduce((sum, each) => sum + each.count, 0);

/**
 * Como produção está:
 * - **ruim**: um alarme disparou depois da Subida, ou os erros nos logs passaram do limite;
 * - **atenção**: um alarme já estava em alarme antes da Subida, ou há alguns erros nos logs;
 * - **bem**: nada disso.
 */
export function judgeHealth(input: { firing: readonly HealthAlarm[]; errors: readonly HealthLogErrors[]; startedAt: string; errorLimit: number }): HealthVerdict {
  if (input.firing.some((alarm) => firedAfterStart(alarm, input.startedAt))) return 'bad';
  const errors = totalErrors(input.errors);
  if (errors > input.errorLimit) return 'bad';
  if (input.firing.length > 0 || errors > 0) return 'attention';
  return 'ok';
}

/** O que a pessoa precisa saber de uma saúde ruim, em poucas palavras: os alarmes e os erros. */
export function healthReasons(
  health: Pick<ReleaseHealth, 'firing' | 'errors' | 'startedAt'>,
  words: { alarm: (name: string) => string; errors: (count: number, group: string, more: boolean) => string },
): string[] {
  const alarms = health.firing.filter((alarm) => firedAfterStart(alarm, health.startedAt)).map((alarm) => words.alarm(alarm.name));
  const errors = health.errors.filter((each) => each.count > 0).map((each) => words.errors(each.count, each.group, Boolean(each.more)));
  return [...alarms, ...errors];
}
