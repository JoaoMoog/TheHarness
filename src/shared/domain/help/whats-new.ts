/**
 * "Novidades desta versão": depois de uma atualização, uma janela curta mostra
 * o que mudou e onde clicar para ver. As notas são as do próprio app
 * (`presentation/novidades.ts`), uma por versão. Aqui ficam as regras: comparar
 * versões e escolher quais notas a pessoa ainda não viu.
 */

/** Compara "0.19.0" com "0.18.1", número por número. Negativo: `a` é mais velha. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string): number[] => version.split(/[.+-]/).slice(0, 3).map((each) => Number.parseInt(each, 10) || 0);
  const [left, right] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface VersionNews<T = unknown> {
  version: string;
  items: readonly T[];
}

/**
 * As notas que a pessoa ainda não viu, da mais nova para a mais velha: as das
 * versões depois da última vista, até a que está rodando. Quem nunca viu
 * nenhuma (acabou de atualizar de uma versão sem novidades, ou de instalar) vê
 * só as da versão atual, para não receber o histórico inteiro de uma vez.
 */
export function unseenNews<T>(all: readonly VersionNews<T>[], current: string, lastSeen: string | null): VersionNews<T>[] {
  return all
    .filter((each) => compareVersions(each.version, current) <= 0)
    .filter((each) => (lastSeen === null ? compareVersions(each.version, current) === 0 : compareVersions(each.version, lastSeen) > 0))
    .filter((each) => each.items.length > 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** Se a janela de novidades abre sozinha agora. Nunca para robôs (os testes de tela). */
export function shouldShowNews(input: { unseen: number; automated: boolean }): boolean {
  return !input.automated && input.unseen > 0;
}

/**
 * "O que mudou desde que você abriu": quem pulou versões recebe um resumo só,
 * não uma pilha de notas versão por versão. As notas de todas as versões não
 * vistas viram uma lista, da mais nova para a mais velha, sem repetir o mesmo
 * título (vale a nota mais nova).
 */
export interface CatchUp<T> {
  /** As versões juntadas, da mais nova para a mais velha. */
  versions: string[];
  items: T[];
}

export function catchUp<T>(unseen: readonly VersionNews<T>[], titleOf: (item: T) => string): CatchUp<T> {
  const ordered = [...unseen].sort((a, b) => compareVersions(b.version, a.version));
  const seen = new Set<string>();
  const items: T[] = [];
  for (const version of ordered) {
    for (const item of version.items) {
      const title = titleOf(item).trim().toLowerCase();
      if (seen.has(title)) continue;
      seen.add(title);
      items.push(item);
    }
  }
  return { versions: ordered.filter((each) => each.items.length > 0).map((each) => each.version), items };
}

export interface NewsGroup<T, K> {
  key: K;
  items: T[];
}

/** Separa as notas pelo lugar do app onde ficam, na ordem dos lugares. Lugar sem nota não aparece. */
export function groupNews<T, K>(items: readonly T[], keyOf: (item: T) => K, order: readonly K[]): NewsGroup<T, K>[] {
  return order
    .map((key) => ({ key, items: items.filter((item) => keyOf(item) === key) }))
    .filter((group) => group.items.length > 0);
}

/** Quantos lugares o passeio das novidades visita, no máximo: é para ser curto. */
export const NEWS_WALK_MAX = 6;

export interface NewsWalkStop<T> {
  /** O endereço do lugar (o mesmo lugar não é visitado duas vezes). */
  key: string;
  items: T[];
}

/**
 * O passeio curto pelos lugares novos: um ponto por lugar onde há novidade,
 * na ordem em que as notas aparecem, até NEWS_WALK_MAX. A nota sem lugar
 * (ou de um lugar que a pessoa desligou) fica fora.
 */
export function newsWalk<T>(items: readonly T[], placeOf: (item: T) => string | null): NewsWalkStop<T>[] {
  const stops: NewsWalkStop<T>[] = [];
  for (const item of items) {
    const key = placeOf(item);
    if (key === null) continue;
    const stop = stops.find((each) => each.key === key);
    if (stop) stop.items.push(item);
    else if (stops.length < NEWS_WALK_MAX) stops.push({ key, items: [item] });
  }
  return stops;
}
