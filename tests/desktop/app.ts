import { mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { UNEXPECTED_ERROR_MARK } from '../../src/shared/desktop';
import type { PersistedState } from '../../src/shared/engine/persisted';

export interface Launched {
  app: ElectronApplication;
  /** A janela principal do app. */
  window: Page;
  /** Onde esta execução guarda os dados: uma pasta nova, nunca a de uma pessoa. */
  dataDir: string;
  /** Tudo o que o app escreveu no terminal até agora. */
  said: () => string;
  /** O que a Content-Security-Policy de uma página recusou até agora, em qualquer janela do app, com o endereço dela. */
  refused: () => string[];
}

/**
 * Como uma janela diz que a Content-Security-Policy da página recusou algo:
 * o "… violates the following Content Security Policy directive …" do Chromium
 * e o aviso do próprio Electron sobre uma política que deixaria texto rodar como código.
 */
const REFUSED_BY_THE_POLICY = /Content[ -]Security[ -]Policy/i;

/**
 * Abre o app de computador já gerado. `reader` escolhe como o leitor de tela de
 * mentira se comporta (veja tests/fixtures/fake-reader.mjs); `null` roda sem
 * leitor nenhum, como num computador onde ele falta; `'real'` deixa o app achar
 * o leitor gerado para o Windows, como faz um app instalado.
 */
export async function launchApp(
  reader: string | null = 'ok',
  options: { dataDir?: string; env?: Record<string, string> } = {},
): Promise<Launched> {
  // Uma pasta nova a cada vez, a não ser que o teste seja sobre o que fica de uma abertura para a outra.
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'harness-test-')));
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    HARNESS_TEST: '1',
    HARNESS_DATA_DIR: dataDir,
    FAKE_READER_MONITOR: '1280x800',
    ...options.env,
  };
  delete env['HARNESS_READER'];
  if (reader === null) {
    // Uma lista vazia: nenhum leitor, mesmo onde um já foi gerado.
    env['HARNESS_READER'] = '[]';
  } else if (reader !== 'real') {
    env['HARNESS_READER'] = JSON.stringify([process.execPath, 'tests/fixtures/fake-reader.mjs']);
    env['FAKE_READER'] = reader;
  }

  const app = await electron.launch({
    args: [
      '.',
      // O sandbox do próprio Chromium não abre como root nem na maioria das máquinas de CI.
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      // Uma janela que o Windows acha que está coberta para de ser desenhada, e aí nada nela pode ser
      // clicado nem visto mudando: nas máquinas do GitHub isso acontece ao acaso. O Playwright desliga
      // isso nos navegadores que ele abre; no app, quem desliga é o teste.
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
    ],
    env,
  });
  // O que o app escreve no terminal fica guardado: é ali que aparece um erro que ninguém esperava.
  const written: string[] = [];
  const keep = (chunk: Buffer): void => void written.push(chunk.toString('utf8'));
  app.process().stdout?.on('data', keep);
  app.process().stderr?.on('data', keep);
  // Um app que termina sozinho no meio de um teste diz como terminou.
  app.process().once('exit', (code, signal) => void written.push(`\n[the app ended: code ${code}, signal ${signal}]\n`));

  // Toda janela é vigiada para ver o que a política da página recusa: a principal, a camada e o aviso do
  // canto. O Chromium diz no console o que barrou: um arquivo, um estilo, uma conexão, um worker. O código
  // que ele não quis criar a partir de texto (eval) ele só conta às próprias ferramentas;
  // tests/desktop/csp.spec.ts confere esse. A janela principal pode ter carregado antes de a vigia começar;
  // um teste sobre a primeira carga a abre de novo.
  const refused: string[] = [];
  const watched = new WeakSet<Page>();
  const watch = (page: Page): void => {
    if (watched.has(page)) return;
    watched.add(page);
    page.on('console', (message) => {
      if (REFUSED_BY_THE_POLICY.test(message.text())) refused.push(`${page.url()}\n${message.text()}`);
    });
  };
  app.on('window', watch);
  for (const page of app.windows()) watch(page);

  const window = await app.firstWindow();
  watch(window);
  await window.waitForSelector('h1');
  return { app, window, dataDir, said: () => written.join(''), refused: () => [...refused] };
}

/** Quanto tempo o app tem para sair quando pedem, antes de ser parado. */
const LEAVE_MS = 10_000;

/**
 * Fecha o app no fim de um teste e reprova o teste quando o app fez algo que
 * nenhum teste deveria deixar passar: não quis sair quando pediram, escreveu um
 * erro que ninguém esperava (`unexpectedErrors: 'part of the test'` é para os
 * testes que causam um de propósito) ou a Content-Security-Policy de uma página
 * recusou algo (`refusedByThePolicy: 'part of the test'` é para o teste que
 * pede o que a política proíbe).
 */
export async function closeApp(
  launched: Launched | null,
  {
    unexpectedErrors = 'fail',
    refusedByThePolicy = 'fail',
  }: { unexpectedErrors?: 'fail' | 'part of the test'; refusedByThePolicy?: 'fail' | 'part of the test' } = {},
): Promise<void> {
  if (!launched) return;
  // Um teste que falhou fica mais fácil de entender com o que a janela mostrava quando ele falhou.
  const info = test.info();
  const failed = info.status !== info.expectedStatus;
  const shown = failed ? await launched.window.evaluate(() => `${location.hash}\n${document.body.innerText.slice(0, 1500)}`).catch(() => '') : '';
  let timer: NodeJS.Timeout | undefined;
  const left = await Promise.race([
    launched.app.close().then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), LEAVE_MS);
    }),
  ]);
  clearTimeout(timer);
  if (!left) launched.app.process().kill('SIGKILL');

  const said = launched.said();
  const tail = said.slice(-4000);
  // Um teste que falhou por outro motivo fica mais fácil de entender com o que o app disse.
  if (failed && tail.trim()) console.log(`what the app wrote on its terminal:\n${tail}`);
  if (shown.trim()) console.log(`what the window showed:\n${shown}`);
  if (!left) throw new Error(`the app did not leave within ${LEAVE_MS} ms of being asked to, and was stopped\n${tail}`);
  if (unexpectedErrors === 'fail' && said.includes(UNEXPECTED_ERROR_MARK)) {
    throw new Error(`the app wrote down an error nobody expected\n${said.slice(said.indexOf(UNEXPECTED_ERROR_MARK)).slice(0, 4000)}`);
  }
  const refused = launched.refused();
  if (refusedByThePolicy === 'fail' && refused.length > 0) {
    throw new Error(`a page's Content-Security-Policy refused something\n${refused.join('\n\n').slice(0, 4000)}`);
  }
}

/** Por quanto tempo se tenta ler de novo o arquivo de dados. Menos que a espera de um poll, para o teste dizer o que deu errado. */
const KEPT_PATIENCE_MS = 3000;

/**
 * O que o app guardou no arquivo de dados. O app responde primeiro e grava um
 * instante depois, e cada gravação põe um arquivo mais novo no lugar do antigo:
 * uma leitura que cai no meio disso é tentada de novo em vez de reprovar o teste.
 */
export async function keptState(dataDir: string): Promise<PersistedState> {
  const file = join(dataDir, 'dados', 'state.json');
  const giveUpAt = Date.now() + KEPT_PATIENCE_MS;
  for (;;) {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as PersistedState;
    } catch (error) {
      if (Date.now() >= giveUpAt) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

const SOUND_FILE = /\.(wav|webm|ogg|opus|pcm|mp3|m4a|weba)$/i;

/** Arquivos de som gravados desde `since`, em qualquer lugar dentro de `folder`: nunca deveria haver nenhum. */
export async function soundFilesIn(folder: string, since: number): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile() || !SOUND_FILE.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const info = await stat(path).catch(() => null);
    if (info && info.mtimeMs >= since) found.push(path);
  }
  return found;
}

/** Largura e altura escritas no cabeçalho de um arquivo PNG. */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.subarray(1, 4).toString('latin1') !== 'PNG') throw new Error('not a PNG file');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** O vermelho, o verde e o azul de alguns pontos de uma imagem. Quem olha é a própria janela do app. */
export async function coloursOf(window: Page, png: Buffer, points: Array<{ x: number; y: number }>): Promise<number[][]> {
  return window.evaluate(
    async ({ source, at }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return at.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)));
    },
    { source: `data:image/png;base64,${png.toString('base64')}`, at: points },
  );
}
