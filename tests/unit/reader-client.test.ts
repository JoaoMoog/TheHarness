import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseReading } from '@shared/capture/parse';
import { ScreenReader } from '../../src/main/capture/reader-client';

const FAKE = fileURLToPath(new URL('../fixtures/fake-reader.mjs', import.meta.url));
const QUICK = { helloMs: 1500, wakeMs: 300, readMs: 400 };

const readers: ScreenReader[] = [];

/** Um leitor rodando o programa de mentira no humor pedido. */
function reader(mode: string): ScreenReader {
  process.env['FAKE_READER'] = mode;
  const created = new ScreenReader({ command: process.execPath, args: [FAKE] }, QUICK);
  readers.push(created);
  return created;
}

afterEach(() => {
  for (const created of readers.splice(0)) created.stop();
  delete process.env['FAKE_READER'];
});

describe('conversando com o leitor da tela', () => {
  it('inicia o leitor, acorda a janela e lê o que está sob o mouse', async () => {
    const screen = reader('ok');
    expect(screen.installed).toBe(true);
    expect(await screen.start()).toMatchObject({ hello: 1, uia: true });

    await screen.wake();
    const reading = await screen.read([1234]);
    expect(reading.ok).toBe(true);
    if (reading.ok) {
      expect(parseReading(reading)).toMatchObject({
        how: 'message',
        from: 'Marina Duarte',
        text: 'No extrato em PDF, o total precisa vir em negrito.',
      });
    }
  });

  it('responde "unavailable" onde não há leitor nenhum', async () => {
    const none = new ScreenReader(null);
    expect(none.installed).toBe(false);
    expect(await none.start()).toBeNull();
    expect(await none.read([])).toEqual({ ok: false, error: 'unavailable', detail: '' });
  });

  it('responde "unavailable", com o motivo, quando o computador não o deixa ver outras janelas', async () => {
    const screen = reader('blind');
    expect(await screen.start()).toBeNull();
    expect(await screen.read([])).toEqual({ ok: false, error: 'unavailable', detail: 'blocked on this computer' });
  });

  it('desiste de um leitor que nunca diz olá', async () => {
    const screen = new ScreenReader({ command: process.execPath, args: [FAKE] }, { ...QUICK, helloMs: 300 });
    readers.push(screen);
    process.env['FAKE_READER'] = 'mute';
    expect(await screen.start()).toBeNull();
    expect(await screen.read([])).toMatchObject({ ok: false, error: 'unavailable' });
  });

  it('não fica tentando um leitor que não conseguiu iniciar: as próximas capturas respondem na hora', async () => {
    const screen = new ScreenReader({ command: process.execPath, args: [FAKE] }, { ...QUICK, helloMs: 300 });
    readers.push(screen);
    process.env['FAKE_READER'] = 'mute';
    expect(await screen.start()).toBeNull();

    // Mesmo um leitor que agora funcionaria fica de lado por um tempo.
    process.env['FAKE_READER'] = 'ok';
    const started = Date.now();
    expect(await screen.read([])).toMatchObject({ ok: false, error: 'unavailable' });
    await screen.wake([1234]);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('pede para acordar uma janela por vez, olhando através das janelas do próprio app', async () => {
    const screen = reader('ok');
    await screen.start();
    // Três pedidos seguidos enquanto o primeiro ainda não voltou: só um é enviado.
    await Promise.all([screen.wake([1234]), screen.wake([1234]), screen.wake([1234])]);
    const reading = await screen.read([1234]);
    expect(reading.ok && reading.attempts).toBe(1);
  });

  it('para um leitor que demora demais, e inicia um novo para o próximo pedido', async () => {
    const screen = reader('slow');
    expect(await screen.read([])).toEqual({ ok: false, error: 'timeout' });

    // O próximo pedido não herda o que travou.
    process.env['FAKE_READER'] = 'ok';
    expect((await screen.read([])).ok).toBe(true);
  });

  it('não trava quando o leitor morre ou fala besteira', async () => {
    expect(await reader('crash').read([])).toMatchObject({ ok: false, error: 'unavailable' });
    expect(await reader('garbage').read([])).toMatchObject({ ok: false, error: 'timeout' });
  });

  it('um leitor que morreu há um instante custa uma resposta, e não vira um erro lançado para ninguém', async () => {
    // Diz olá e morre logo em seguida: na próxima pergunta, o app ainda não ficou sabendo.
    const hello = JSON.stringify({ hello: 1, protocol: 1, reader: 'dying', os: 'test', uia: true });
    const dying = new ScreenReader(
      { command: process.execPath, args: ['-e', `console.log(${JSON.stringify(hello)}); setTimeout(() => process.exit(0), 20)`] },
      QUICK,
    );
    readers.push(dying);
    // Um erro que ninguém escuta derruba um app inteiro; aqui ele só é contado.
    const thrown: unknown[] = [];
    const count = (error: unknown): void => void thrown.push(error);
    process.on('uncaughtException', count);
    try {
      expect(await dying.start()).toMatchObject({ uia: true });
      // Espera ocupada, para que o leitor já tenha ido e a notícia disso ainda não tenha sido entregue.
      for (const until = Date.now() + 400; Date.now() < until; );

      expect(await dying.read([])).toMatchObject({ ok: false, error: 'unavailable' });
      // Tempo bastante para o erro de pipe quebrado ter sido lançado, se fosse ser.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(thrown).toEqual([]);
    } finally {
      process.off('uncaughtException', count);
    }
  });

  it('responde "unavailable" quando o programa nem consegue iniciar', async () => {
    const missing = new ScreenReader({ command: '/no/such/program', args: [] }, QUICK);
    readers.push(missing);
    expect(await missing.read([])).toMatchObject({ ok: false, error: 'unavailable' });
  });
});
