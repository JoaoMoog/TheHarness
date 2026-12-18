import type { MascotId, MascotMood } from '../ai/mascots';

/**
 * Os enfeites do Maestro (18/12): um tema só de brincadeira, por cima das
 * cores do app. Nenhum muda onde fica nada, nem o que um botão faz.
 *
 * - Natal: neve caindo por baixo das telas, luzinhas no alto, gorro no logo e
 *   no Maestro, e alguns botões vestidos (o sino, o Anotar, o Aprovar).
 * - Agentes: de vez em quando um mascote atravessa o pé da tela; às vezes dois
 *   se encontram no meio e saem no tapa, numa nuvem de poeira.
 *
 * Sem escolha guardada, o Natal vale de 1º de dezembro a 6 de janeiro (Dia de
 * Reis, quando a árvore sai); no resto do ano, nenhum.
 */

export type FestiveTheme = 'none' | 'natal' | 'agents';

export const FESTIVE_THEMES: readonly FestiveTheme[] = ['none', 'natal', 'agents'];

export function isFestiveTheme(value: unknown): value is FestiveTheme {
  return typeof value === 'string' && (FESTIVE_THEMES as readonly string[]).includes(value);
}

/** Se é época de Natal: de 1º de dezembro a 6 de janeiro, no relógio de quem usa. */
export function isChristmasSeason(now: Date): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 6);
}

/** O enfeite de quem nunca escolheu. */
export function defaultFestive(now: Date): FestiveTheme {
  return isChristmasSeason(now) ? 'natal' : 'none';
}

/** O que está guardado, ou o padrão da data. */
export function resolveFestive(stored: string | null, now: Date): FestiveTheme {
  return isFestiveTheme(stored) ? stored : defaultFestive(now);
}

/**
 * As cenas do tema dos agentes, no pé da tela:
 * - walk: um mascote atravessa, trabalhando;
 * - chase: um corre e o outro vai atrás;
 * - fight: os dois se encontram no meio, somem numa nuvem de poeira com
 *   estrelinhas e "#@!", e cada um volta para o seu lado;
 * - peek: o Maestro aparece no canto, sorri e desce.
 */
export type ParadeKind = 'walk' | 'chase' | 'fight' | 'peek';

export interface ParadeScene {
  kind: ParadeKind;
  /** Quem entra em cena (um na caminhada e no "oi", dois na corrida e na briga). */
  cast: readonly { id: MascotId; mood: MascotMood }[];
  /** Quanto dura, em milissegundos: a cena some sozinha no fim. */
  durationMs: number;
}

/** Os mascotes que podem passar pela tela: todos menos o Maestro, que só dá "oi" no canto. */
export const PARADE_CAST: readonly MascotId[] = [
  'helper',
  'organizer',
  'prevalidator',
  'reproducer',
  'fixer',
  'code-reviewer',
  'tester',
  'cloudformation',
  'analyst',
  'release-reviewer',
  'pipeline-explainer',
  'writer',
];

export const PARADE_DURATION: Record<ParadeKind, number> = { walk: 9000, chase: 8000, fight: 8500, peek: 4200 };

/**
 * A próxima cena, a partir de números de 0 a 1 (Math.random no app; fixos no
 * teste). A briga é a mais comum, porque é a mais engraçada.
 */
export function pickScene(random: () => number): ParadeScene {
  const roll = random();
  const kind: ParadeKind = roll < 0.4 ? 'fight' : roll < 0.65 ? 'walk' : roll < 0.85 ? 'chase' : 'peek';
  const one = PARADE_CAST[Math.floor(random() * PARADE_CAST.length) % PARADE_CAST.length] ?? 'helper';
  const others = PARADE_CAST.filter((id) => id !== one);
  const two = others[Math.floor(random() * others.length) % others.length] ?? 'fixer';
  switch (kind) {
    case 'walk':
      return { kind, cast: [{ id: one, mood: 'working' }], durationMs: PARADE_DURATION.walk };
    case 'chase':
      return { kind, cast: [{ id: one, mood: 'waiting' }, { id: two, mood: 'working' }], durationMs: PARADE_DURATION.chase };
    case 'fight':
      // Chegam bravos (as sobrancelhas do "falhou") e saem cada um para o seu lado.
      return { kind, cast: [{ id: one, mood: 'failed' }, { id: two, mood: 'failed' }], durationMs: PARADE_DURATION.fight };
    case 'peek':
      return { kind, cast: [{ id: 'maestro', mood: 'done' }], durationMs: PARADE_DURATION.peek };
  }
}

/** Quanto esperar até a próxima cena: entre 35 s e 80 s, para não virar barulho. */
export function nextSceneDelay(random: () => number): number {
  return 35_000 + Math.round(random() * 45_000);
}
