import { expect, test } from '@playwright/test';

/**
 * Um print de cada tela com os dados de exemplo, num dia e hora fixos, nos
 * dois temas. O relógio parado e as animações desligadas deixam o print
 * sempre igual; o que muda é só o que a mudança mudou.
 */

const SCREENS: ReadonlyArray<[string, string]> = [
  ['sala', 'sala'],
  ['tarefa-4498', 'tarefa'],
  ['subidas', 'subidas'],
  ['ambientes', 'ambientes'],
  ['pipelines', 'pipelines'],
  ['agentes', 'agentes'],
  ['cerebro', 'cerebro'],
  ['custos', 'custos'],
  ['aprender', 'qualidade'],
  ['planejar', 'plano-da-semana'],
  ['conexoes', 'conexoes'],
  ['ajustes', 'ajustes'],
];

for (const theme of ['claro', 'escuro'] as const) {
  test.describe(`tema ${theme}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.install({ time: new Date('2026-12-14T13:30:00Z') });
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme === 'claro' ? 'light' : 'dark');
      // Os enfeites (Natal em dezembro) mudariam o print conforme a data: sem enfeite.
      await page.addInitScript(() => localStorage.setItem('maestro-enfeites', 'none'));
    });

    for (const [hash, name] of SCREENS) {
      test(name, async ({ page }, info) => {
        test.skip(theme === 'escuro' && info.project.name === 'celular', 'No celular, só o tema claro: o escuro já é conferido no notebook.');
        await page.goto(`/#${hash}`);
        await expect(page.getByRole('main')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500);
        // A tela rola por dentro (o cabeçalho fica parado): a janela cresce até caber tudo, e o print pega a tela inteira.
        const width = page.viewportSize()!.width;
        const height = await page.evaluate(() => {
          const scroller = document.querySelector<HTMLElement>('[data-screen-scroller]');
          return scroller ? Math.ceil(scroller.getBoundingClientRect().top + scroller.scrollHeight) : document.documentElement.scrollHeight;
        });
        await page.setViewportSize({ width, height: Math.min(Math.max(height, 900), 12_000) });
        await page.waitForTimeout(300);
        await expect(page).toHaveScreenshot(`${name}-${theme}.png`);
      });
    }
  });
}
