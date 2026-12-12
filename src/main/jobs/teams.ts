import { net, powerMonitor } from 'electron';
import { data } from '../app/data';
import { paced } from '../platform/pace';

/**
 * As mensagens do Teams, depois que ele é conectado: lidas a cada minuto e
 * logo depois que o computador acorda. O Graph só avisaria por um endereço
 * público na internet, que um app de computador não tem; uma pergunta por
 * minuto é o que dá "chegou, apareceu" sem isso. Só leitura.
 */

const isTest = process.env['HARNESS_TEST'] === '1';
const EVERY_MS = (isTest && Number(process.env['HARNESS_TEAMS_READ_MS'])) || 60_000;
/** A primeira leitura, um pouco depois que o app abre: a janela vem antes. */
const FIRST_AFTER_MS = isTest ? 500 : 15_000;

export function keepTeamsFresh(): () => void {
  let timer: NodeJS.Timeout | null = null;
  let asleep = false;

  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void read(), ms);
  };

  async function read(): Promise<void> {
    timer = null;
    if (asleep) return;
    // Sem rede, ou o Teams não está conectado: nada é lido, e a próxima olhada é a de sempre.
    if (net.isOnline()) await data().refreshTeams().catch(() => undefined);
    schedule(paced(EVERY_MS, 'microsoft365'));
  }

  const sleep = (): void => {
    asleep = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wake = (): void => {
    asleep = false;
    schedule(3_000);
  };

  powerMonitor.on('suspend', sleep);
  powerMonitor.on('resume', wake);
  powerMonitor.on('unlock-screen', wake);
  schedule(FIRST_AFTER_MS);

  return () => {
    if (timer) clearTimeout(timer);
    powerMonitor.off('suspend', sleep);
    powerMonitor.off('resume', wake);
    powerMonitor.off('unlock-screen', wake);
  };
}
