import type { Display } from 'electron';
import { cropAroundPoint, cropForElement, markAroundPoint, markForElement } from '@shared/capture/crop';
import type { PixelRect } from '@shared/capture/crop';
import { parseReading } from '@shared/capture/parse';
import type { Reading } from '@shared/capture/protocol';
import type { CaptureTestResult } from '@shared/desktop';
import { writeDiagnostics } from './diagnostics';
import { SETTLE_MS, cancelPick, coverScreens, pickPoint, stopPick } from './overlay';
import type { PickedPoint } from './overlay';
import { createScreenReader } from './reader';
import { captureDisplay } from './screenshot';

/**
 * Pegar algo da tela, do momento em que a pessoa pede até o momento em que o
 * app sabe o que pegou.
 *
 *   a pessoa pede → a tela é coberta → um clique → um print daquele monitor e
 *   uma leitura do que estava sob o mouse, lado a lado → o print é recortado em
 *   volta do que foi lido.
 *
 * O teste de captura leva um clique, e a camada sai antes da leitura. Pegar
 * mensagens leva quantos cliques a pessoa quiser: cada um marca uma mensagem na
 * camada, um clique numa marca a desmarca, e Enter (ou "Pronto", ou o atalho de
 * novo) encerra.
 *
 * O print é o que não pode falhar; o texto é um bônus.
 */
/** O print mostrado à pessoa é pequeno, no máximo desta largura nas unidades das janelas; o inteiro fica no disco. */
const PREVIEW_WIDTH = 720;
/** Enquanto a pessoa mira, o que estiver sob o mouse recebe o pedido de se preparar, neste intervalo. */
const WAKE_EVERY_MS = 350;
/** Quanto tempo uma pergunta sobre o leitor espera ele terminar de iniciar. */
const STATE_WAIT_MS = 1500;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const reader = createScreenReader();
let picking = false;
let warmUp: Promise<unknown> | null = null;

/**
 * Inicia o leitor antes da hora. A primeira partida depois que o computador é
 * ligado pode levar segundos, que é melhor gastar antes da primeira captura.
 */
export function warmUpReader(): void {
  if (reader.installed) warmUp = reader.start();
}

/** Se dá para ler texto aqui: pode não haver leitor, ou ele pode ter falhado ao iniciar. */
export async function readerState(): Promise<'ready' | 'unavailable' | 'blocked'> {
  if (!reader.installed) return 'unavailable';
  if (!warmUp) return 'ready';
  // Ainda iniciando conta como pronto: a própria captura avisa se não for bem assim.
  const hello = await Promise.race([warmUp, delay(STATE_WAIT_MS).then(() => 'starting' as const)]);
  return hello === null ? 'blocked' : 'ready';
}

export function stopReader(): void {
  reader.stop();
}

/** Pedir para pegar com a tela coberta encerra a captura: com o que está marcado, ou com nada. */
export const stopPicking = (): boolean => stopPick();

/** A janela do app sumiu: a camada some também, e nada é guardado. */
export const cancelPicking = (): void => cancelPick();

/** Tudo o que uma captura produziu. */
export interface Picked {
  /** O que foi entendido, no formato que o teste de captura mostra. */
  test: CaptureTestResult;
  /** O print, recortado em volta do que foi pego. `null` quando não deu para tirar o print. */
  png: Buffer | null;
  /** O tamanho do print nas unidades que as janelas usam (numa tela com zoom ele tem mais pixels que isso). */
  size: { width: number; height: number } | null;
  /** A tela em que foi o clique. */
  display: Display;
  /** Verdadeiro quando o que foi pego está no Microsoft Teams. */
  fromTeams: boolean;
  /** O número que o chat dá à mensagem, quando era uma. */
  messageId?: string;
  /** Onde fica a marca na camada, dentro do monitor, nas unidades que as janelas usam. */
  mark: PixelRect;
  /** O leitor só viu a camada do próprio app: não conseguiu olhar através dela. */
  blockedByCover: boolean;
}

/**
 * Faz uma captura. `null` quando a pessoa desistiu, ou quando já há uma em andamento.
 * `keepPrintForDiagnosis` também deixa o print na pasta de diagnóstico, o que um teste
 * de captura quer e uma captura de verdade não (o print dela fica guardado em outro
 * lugar, e vai embora junto com o pedido).
 */
export async function pickOnce({ keepPrintForDiagnosis }: { keepPrintForDiagnosis: boolean }): Promise<Picked | null> {
  if (picking) return null;
  picking = true;
  try {
    const picked = await whileAiming(() => pickPoint());
    if (!picked) return null;
    // A camada saiu; ela ganha um instante para sair de fato da tela antes do print.
    await delay(SETTLE_MS);
    return await readAt(picked, keepPrintForDiagnosis);
  } finally {
    picking = false;
  }
}

/**
 * Enquanto a pessoa mira, o que estiver sob o mouse deixa o seu conteúdo
 * pronto para ser lido. O leitor olha através das janelas do próprio app: a
 * camada dele está por cima.
 */
async function whileAiming<T>(aim: () => Promise<T>): Promise<T> {
  const own = [process.pid];
  void reader.wake(own);
  const waking = setInterval(() => void reader.wake(own), WAKE_EVERY_MS);
  try {
    return await aim();
  } finally {
    clearInterval(waking);
  }
}

/**
 * Se o leitor enxerga através da camada enquanto ela deixa os cliques passarem.
 * No começo, supõe-se que sim; na primeira vez que não enxergar, a camada sai
 * da tela em cada leitura dali em diante.
 */
let readsThroughCover = true;

/**
 * Deixa a pessoa marcar as mensagens de um pedido, um clique para cada, e lê
 * cada uma assim que é marcada. `null` quando nada foi marcado, ou a pessoa
 * desistiu.
 */
export async function pickMessages(): Promise<Picked[] | null> {
  if (picking) return null;
  picking = true;
  try {
    return await whileAiming(
      () =>
        new Promise<Picked[] | null>((resolve) => {
          const kept: Picked[] = [];
          let reading: { displayId: number; mark: PixelRect } | null = null;
          let queue: Promise<void> = Promise.resolve();
          let over = false;

          const draw = (): void =>
            cover.setMarks([
              ...kept.map((picked, index) => ({ id: `m${index}`, ...picked.mark, displayId: picked.display.id, reading: false })),
              ...(reading ? [{ id: 'reading', ...reading.mark, displayId: reading.displayId, reading: true }] : []),
            ]);
          const finish = (result: Picked[] | null): void => {
            if (over) return;
            over = true;
            cover.close();
            resolve(result);
          };
          // Uma leitura ainda em andamento é esperada: a mensagem sendo lida conta.
          const finishWhenRead = (): void => void queue.then(() => finish(kept.length > 0 ? [...kept] : null));

          const read = async (point: PickedPoint): Promise<Picked> => {
            if (readsThroughCover) {
              const through = await cover.seeThrough(() => readAt(point, false));
              if (!through.blockedByCover) return through;
              readsThroughCover = false;
              console.log('pick: the reader cannot see through the cover; it steps aside for each read from now on');
            }
            return cover.hideFor(() => readAt(point, false));
          };

          const cover = coverScreens(true, {
            click: (point) => {
              queue = queue.then(async () => {
                if (over) return;
                // Um clique numa marca desmarca aquela mensagem.
                const hit = kept.findIndex((picked) => picked.display.id === point.display.id && inside(picked.mark, point.inDisplay));
                if (hit >= 0) {
                  kept.splice(hit, 1);
                  draw();
                  return;
                }
                reading = { displayId: point.display.id, mark: { x: point.inDisplay.x - 12, y: point.inDisplay.y - 12, width: 24, height: 24 } };
                draw();
                const picked = await read(point).catch((error: unknown) => {
                  console.error('pick: reading failed', error);
                  return null;
                });
                reading = null;
                if (over) return;
                // A mesma mensagem pega de novo também é desmarcada.
                const again = picked?.messageId === undefined ? -1 : kept.findIndex((other) => other.messageId === picked.messageId);
                if (again >= 0) kept.splice(again, 1);
                else if (picked && (picked.png || picked.test.text)) kept.push(picked);
                draw();
              });
            },
            done: finishWhenRead,
            stop: finishWhenRead,
            idle: finishWhenRead,
            cancel: () => finish(null),
          });
        }),
    );
  } finally {
    picking = false;
  }
}

const inside = (rect: PixelRect, point: { x: number; y: number }): boolean =>
  point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

/** Lê o que está sob um clique e tira o print em volta. */
async function readAt(picked: PickedPoint, keepPrintForDiagnosis: boolean): Promise<Picked> {
  const started = Date.now();
  const [screenshot, reading] = await Promise.all([
    captureDisplay(picked.display),
    reader.installed
      ? reader.read([process.pid])
      : Promise.resolve<Reading>({ ok: false, error: 'unavailable', detail: 'no reader on this computer' }),
  ]);
  // Um leitor que falhou agora é tentado de novo do zero na próxima vez que alguém perguntar por ele.
  if (!reading.ok && reading.error === 'unavailable' && reader.installed) warmUp = reader.start();

  const message = reading.ok ? parseReading(reading) : { text: '', how: 'nothing' as const };
  const bitmap = screenshot?.getSize();
  const cut =
    bitmap &&
    ((reading.ok && message.rect && reading.monitor ? cropForElement(message.rect, reading.monitor, bitmap) : null) ??
      cropAroundPoint(picked.inDisplay, picked.display.bounds, bitmap));
  const cropped = screenshot && cut ? screenshot.crop(cut) : null;

  const now = new Date();
  const ms = Date.now() - started;
  const png = cropped?.toPNG() ?? null;
  const folder = await writeDiagnostics({
    now,
    png: keepPrintForDiagnosis ? png : null,
    reading,
    facts: {
      ms,
      understoodAs: message.how,
      readerProblem: reader.problem || undefined,
      display: { bounds: picked.display.bounds, scaleFactor: picked.display.scaleFactor },
      click: picked.inDisplay,
      screenshot: bitmap ?? null,
      cut: cut ?? null,
    },
  });

  // O print é feito dos próprios pixels da tela; numa tela com zoom há mais pixels que as
  // unidades em que uma janela é medida, e ele aparece no tamanho real.
  const zoom = picked.display.scaleFactor || 1;
  const widest = Math.round(PREVIEW_WIDTH * zoom);
  const preview = cropped && cropped.getSize().width > widest ? cropped.resize({ width: widest, quality: 'best' }) : cropped;
  const shown = preview?.getSize();
  const whole = cropped?.getSize();
  const from = reading.ok ? reading.window : null;
  return {
    test: {
      at: now.toISOString(),
      how: message.how,
      text: message.text,
      from: message.from,
      image:
        preview && shown
          ? { src: preview.toDataURL(), width: Math.round(shown.width / zoom), height: Math.round(shown.height / zoom) }
          : undefined,
      window: from ? { title: from.title, process: from.process } : undefined,
      reader: reading.ok ? 'ok' : reading.error === 'unavailable' ? 'unavailable' : reading.error === 'timeout' ? 'timeout' : 'failed',
      ms,
      folder,
    },
    png,
    size: whole ? { width: Math.round(whole.width / zoom), height: Math.round(whole.height / zoom) } : null,
    display: picked.display,
    fromTeams: from ? /teams/i.test(`${from.process} ${from.cls}`) : false,
    messageId: message.messageId,
    mark:
      (reading.ok && message.rect && reading.monitor ? markForElement(message.rect, reading.monitor, picked.display.bounds) : null) ??
      markAroundPoint(picked.inDisplay, picked.display.bounds) ?? { x: picked.inDisplay.x - 12, y: picked.inDisplay.y - 12, width: 24, height: 24 },
    blockedByCover: !reading.ok && reading.error === 'own-window',
  };
}
