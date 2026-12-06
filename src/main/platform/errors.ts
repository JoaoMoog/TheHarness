import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { UNEXPECTED_ERROR_MARK } from '@shared/contracts/desktop';
import { redact } from '../adapters/secrets';
import { diagnosticsDir } from './paths';

/**
 * Um erro que ninguém pegou não pode parar o app.
 *
 * Se ninguém fizer nada, o sistema responde a um erro assim com uma caixa de
 * texto técnico, e enquanto essa caixa está aberta o app não faz nada: nem
 * atalho, nem janela, nem sair. Aqui, em vez disso, o erro é registrado (no
 * terminal e num arquivo na pasta de diagnóstico), a pessoa fica sabendo em
 * palavras simples, e o app segue em frente.
 *
 * Uma promise que falhou sem ninguém esperando por ela nunca parou o app; só
 * era mencionada no terminal. Ela é registrada no mesmo arquivo, para que possa
 * ser investigada, e a pessoa não é incomodada.
 */

const FILE = 'erros.log';
const FILE_BEFORE = 'erros-anteriores.log';
/** O arquivo recomeça quando chega a este tamanho; o anterior é guardado, uma vez. */
const MAX_BYTES = 256 * 1024;

/** O que foi lançado, como texto: com o stack trace, quando houver, e nunca com um token dentro. */
const describe = (thrown: unknown): string =>
  redact(thrown instanceof Error ? (thrown.stack ?? `${thrown.name}: ${thrown.message}`) : String(thrown));

async function write(entry: string): Promise<void> {
  const dir = diagnosticsDir();
  await mkdir(dir, { recursive: true });
  const file = join(dir, FILE);
  const size = await stat(file).then(
    (found) => found.size,
    () => 0,
  );
  if (size > MAX_BYTES) await rename(file, join(dir, FILE_BEFORE)).catch(() => undefined);
  await appendFile(file, entry, 'utf8');
}

export interface ErrorPolicy {
  /** Conta à pessoa, do jeito do próprio app, que algo deu errado. */
  tell: () => void;
  /** Chamado depois que um erro que teria parado o app é registrado, quando o app não deve seguir (numa autoverificação, por exemplo). */
  giveUp?: () => void;
}

/** Chame uma vez, assim que as pastas forem conhecidas. */
export function keepGoingAfterErrors({ tell, giveUp }: ErrorPolicy): void {
  // Um depois do outro, para que dois erros seguidos não escrevam um por cima do outro.
  let writing: Promise<void> = Promise.resolve();

  const record = (what: string, thrown: unknown, wouldHaveStoppedTheApp: boolean): void => {
    // Nada aqui dentro pode lançar erro: seria um erro sobre um erro, sem fim.
    try {
      const text = describe(thrown);
      console.error(`${UNEXPECTED_ERROR_MARK} (${what})\n${text}`);
      writing = writing.then(() => write(`${new Date().toISOString()} ${what}\n${text}\n\n`)).catch(() => undefined);
      if (!wouldHaveStoppedTheApp) return;
      if (giveUp) void writing.then(giveUp);
      tell();
    } catch {
      // Dito no terminal, se chegou até lá; não há mais nada a fazer sobre isso aqui.
    }
  };

  process.on('uncaughtException', (error) => record('uncaught exception', error, true));
  process.on('unhandledRejection', (reason) => record('unhandled rejection', reason, false));
}
