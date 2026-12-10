import { join } from 'node:path';
import { app } from 'electron';

/**
 * Onde o app guarda as coisas dele neste computador.
 *
 * No Windows, tudo vai para a pasta de dados de aplicativos "Local", não para a
 * roaming: o que fica guardado inclui prints de conversas, e um perfil roaming
 * copiaria esses prints para os servidores da empresa.
 *
 * `HARNESS_DATA_DIR` muda tudo para outro lugar; os testes o usam para nunca
 * tocar nos dados de verdade de uma pessoa.
 */

function base(): string {
  const override = process.env['HARNESS_DATA_DIR'];
  if (override) return override;
  const local = process.env['LOCALAPPDATA'];
  // A pasta continua "Harness" depois dos nomes mharness e Maestro: os dados (e os logins) de quem já usava ficam onde estão.
  return process.platform === 'win32' && local ? join(local, 'Harness') : app.getPath('userData');
}

/** Chame antes de o app ficar pronto: a parte de navegador do app também guarda os arquivos dela aqui. */
export function configureDataLocation(): void {
  if (process.env['HARNESS_DATA_DIR'] || process.platform === 'win32') {
    app.setPath('userData', join(base(), 'perfil'));
  }
}

export const dataDir = (): string => join(base(), 'dados');

/**
 * Onde o motor da IA fica guardado depois de baixado. Não em "dados": ele é um
 * programa, de uns 370 MB, e nada nele é da pessoa.
 */
export const motorDir = (): string => join(base(), 'motor', 'copilot');

/**
 * Onde os arquivos de modelo da IA local ficam guardados, depois de conferidos.
 * Também não em "dados": eles são grandes (até 3,4 GB), nunca são da pessoa, e
 * ficam fora das cópias de segurança.
 */
export const localAiDir = (): string => join(base(), 'ia-local');

/** Uma pasta por captura, guardada para que um problema possa ser investigado depois. */
export const diagnosticsDir = (): string => join(dataDir(), 'diagnostico');
