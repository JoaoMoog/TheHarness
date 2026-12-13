import type { MaestroApi, Snapshot } from '@shared/contracts/api';
import { DATA_METHODS } from '@shared/contracts/desktop';
import type { DataBridge, DataMethod, Pictured } from '@shared/contracts/desktop';

/**
 * O lado das telas na ponte com o app de computador: o mesmo contrato de
 * sempre, respondido pelo motor que fica junto do arquivo de dados.
 *
 * Cada resposta traz o retrato do app como ele estava logo depois da chamada,
 * e o retrato é posto no lugar antes de a resposta ser entregue. Assim, quando
 * uma tela ouve "pronto", o que ela mostra já inclui a mudança.
 */
export async function createDesktopApi(bridge: DataBridge): Promise<MaestroApi> {
  let { snapshot, revision } = await bridge.load();
  const listeners = new Set<() => void>();

  function take(picture: Pictured): void {
    // Os retratos podem chegar fora de ordem (uma resposta e um aviso da mesma mudança); só um mais novo conta.
    if (picture.revision <= revision) return;
    revision = picture.revision;
    snapshot = picture.snapshot;
    for (const listener of listeners) listener();
  }

  bridge.onChanged(take);

  const ask =
    (method: DataMethod) =>
    async (...args: unknown[]): Promise<unknown> => {
      const reply = await bridge.call(method, args);
      take(reply);
      return reply.result;
    };

  const methods = Object.fromEntries(DATA_METHODS.map((method) => [method, ask(method)])) as unknown as Omit<
    MaestroApi,
    'getSnapshot' | 'subscribe'
  >;

  const setSecret = bridge.setSecret;
  const saveDiagnostics = bridge.saveDiagnostics;
  const openBrainFolder = bridge.openBrainFolder;
  const mcpConfig = bridge.mcpConfig;

  return {
    ...methods,
    // Só onde o app consegue guardar segredos: o valor vai, e o retrato que volta só diz que ele está guardado.
    ...(setSecret
      ? {
          async setSecret(name: string, value: string | null): Promise<void> {
            take(await setSecret(name, value));
          },
        }
      : {}),
    ...(saveDiagnostics ? { saveDiagnostics: () => saveDiagnostics() } : {}),
    ...(openBrainFolder ? { openBrainFolder: () => openBrainFolder() } : {}),
    ...(mcpConfig ? { mcpConfig: () => mcpConfig() } : {}),
    getSnapshot: (): Snapshot => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
