import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * Cada página do app diz o que pode carregar: a Content-Security-Policy dela,
 * escrita em src/renderer/*.html. No app gerado, as telas principais abrem sem
 * nada recusado, e os menores pedaços das letras carregam como os arquivos que
 * são. O que a política proíbe é recusado: código feito a partir de texto (eval,
 * new Function), WebAssembly e um worker vindo de um endereço blob:. Todos os
 * outros testes do app também falham com qualquer coisa que a política de uma
 * página recusar (veja app.ts).
 */

const SCREENS = [
  { hash: 'visao-geral', title: 'Visão geral' },
  { hash: 'tarefas', title: 'Tarefas' },
  { hash: 'caixa-de-entrada', title: 'Caixa de entrada' },
  { hash: 'cerebro', title: 'Cérebro' },
  { hash: 'conexoes', title: 'Conexões' },
  { hash: 'ajustes', title: 'Ajustes' },
] as const;

let launched: Launched | null = null;

/** Uma pasta de dados com o Copilot conectado (responde uma IA de mentira), para haver todas as telas principais, até o Cérebro. */
async function withEveryMainScreen(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 5,
      tasks: [],
      inbox: [],
      pending: [],
      systems: [],
      repositories: [],
      settings: {},
      variables: {},
      brainStats: {},
      azureProjects: [],
      connections: [{ id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  return dataDir;
}

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  // Este teste pede de propósito o que a política proíbe, e ele mesmo confere o que foi recusado.
  await closeApp(closing, { refusedByThePolicy: 'part of the test' });
});

test('as telas principais abrem sem nada recusado, e eval, WebAssembly e workers blob: são recusados', async () => {
  launched = await launchApp('ok', { dataDir: await withEveryMainScreen(), env: { HARNESS_FAKE_AI: '1' } });
  const { window } = launched;
  // Algumas recusas (eval, WebAssembly) o Chromium só conta às próprias ferramentas: da próxima carga em
  // diante, a janela também diz cada uma no console, onde a vigia sobre as janelas ouve.
  await window.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`Content Security Policy refused ${event.effectiveDirective}: ${event.blockedURI || 'inline'}`);
    });
  });
  // A janela carregou antes de a vigia começar: ela carrega de novo, vigiada desde a primeira linha.
  await window.reload();
  await window.waitForSelector('h1');

  for (const screen of SCREENS) {
    await window.evaluate((hash) => {
      location.hash = hash;
    }, `#${screen.hash}`);
    await expect(window.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
  }
  expect(launched.refused()).toEqual([]);

  // Os dois menores pedaços das letras (cirílico estendido), que o build embutia como endereços data:.
  const fonts = await window.evaluate(async () => {
    const load = async (family: string): Promise<number> => (await document.fonts.load(`16px "${family}"`, '\uA640')).length;
    return { manrope: await load('Manrope Variable'), mono: await load('JetBrains Mono Variable') };
  });
  expect(fonts).toEqual({ manrope: 1, mono: 1 });
  expect(launched.refused()).toEqual([]);

  // O que o teste roda na própria página, as ferramentas do navegador deixam passar (eval inclusive): por
  // isso as tentativas acontecem um instante depois, a partir do loop de eventos da própria página, como o
  // código dela rodaria.
  const tried = await window.evaluate(
    () =>
      new Promise<Record<string, string>>((resolve) => {
        const attempt = (code: () => unknown): string => {
          try {
            code();
            return 'ran';
          } catch (error) {
            return (error as Error).name;
          }
        };
        const later = async (): Promise<Record<string, string>> => {
          // O menor módulo WebAssembly que existe: o número mágico e a versão.
          const wasm = await WebAssembly.compile(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])).then(
            () => 'ran',
            (error: Error) => error.name,
          );
          // Um worker que fala assim que roda; um recusado, em vez disso, não carrega.
          const worker = await new Promise<string>((settle) => {
            const started = new Worker(URL.createObjectURL(new Blob(['postMessage("ran");'], { type: 'text/javascript' })));
            started.onmessage = () => settle('ran');
            started.onerror = () => settle('refused');
          });
          return { eval: attempt(() => (0, eval)('1')), function: attempt(() => new Function('return 1')()), wasm, worker };
        };
        setTimeout(() => void later().then(resolve), 0);
      }),
  );
  expect(tried).toEqual({ eval: 'EvalError', function: 'EvalError', wasm: 'CompileError', worker: 'refused' });

  // E a vigia sobre as janelas ouve cada uma dessas recusas; a do eval, a última tentada, vem por último.
  await expect.poll(() => launched?.refused().join('\n') ?? '').toMatch(/refused script-src: eval\b/);
  const refused = launched.refused().join('\n');
  expect(refused).toMatch(/refused script-src: wasm-eval\b/);
  expect(refused).toMatch(/refused worker-src: blob\b/);
});
