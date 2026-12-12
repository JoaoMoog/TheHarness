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
