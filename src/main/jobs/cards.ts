import { net, powerMonitor } from 'electron';
import { data } from '../app/data';
import { paced } from '../platform/pace';

/**
 * Mantém os cards da pessoa em dia: eles são lidos do Azure a cada poucos
 * minutos enquanto o computador está em uso, logo depois que ele acorda ou é
 * desbloqueado, e com menos frequência depois que uma leitura falhou (a
 * conexão mostra o motivo). Só leitura: nada aqui escreve no Azure.
 */

const EVERY_MS = 5 * 60_000;
/** A primeira leitura, um pouco depois que o app abre: a janela vem antes. */
const FIRST_AFTER_MS = 15_000;
/** Depois de falhas, a espera dobra até chegar a isto. */
const AT_MOST_MS = 30 * 60_000;

export function keepCardsFresh(): () => void {
  let timer: NodeJS.Timeout | null = null;
  let failures = 0;
  let asleep = false;

  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void read(), ms);
  };

  async function read(): Promise<void> {
    timer = null;
    // Dormindo ou bloqueado: ninguém está olhando, e a rede pode não estar lá. Ao acordar, lê de novo.
    if (asleep) return;
    if (!net.isOnline()) return schedule(paced(EVERY_MS, 'azure'));
    try {
      await data().refreshCards();
      failures = 0;
    } catch {
      failures += 1;
    }
    schedule(Math.min(paced(EVERY_MS, 'azure') * 2 ** failures, AT_MOST_MS));
  }

  const sleep = (): void => {
    asleep = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wake = (): void => {
    asleep = false;
    schedule(5_000);
  };
  powerMonitor.on('suspend', sleep);
  powerMonitor.on('lock-screen', sleep);
  powerMonitor.on('resume', wake);
  powerMonitor.on('unlock-screen', wake);
  schedule(FIRST_AFTER_MS);

  return () => {
    if (timer) clearTimeout(timer);
    powerMonitor.off('suspend', sleep);
    powerMonitor.off('lock-screen', sleep);
    powerMonitor.off('resume', wake);
    powerMonitor.off('unlock-screen', wake);
  };
}
