import { expect, test } from '@playwright/test';
import { openSideTab, showQuietBlocks } from './tabs';

/** "O que é isso?" em cada bloco, o glossário, as telas vazias que ensinam e as novidades da versão. */

test.describe('a ajuda de cada bloco', () => {
  test('o "?" de um bloco da Sala explica o bloco e leva à palavra no glossário', async ({ page }) => {
    await page.goto('/');
    await showQuietBlocks(page);
    for (const block of ['Agora e Precisa de mim']) {
      await expect(page.getByRole('button', { name: `O que é ${block}?` })).toBeVisible();
    }
    // O time inteiro abre num modal (0.115.0), com o "?" dele.
    await openSideTab(page, 'O time');
    await expect(page.getByRole('button', { name: 'O que é O time agora?' })).toBeVisible();
    await page.keyboard.press('Escape');
    // Os serviços do Datadog viraram indicador (0.119.0): o modal dele explica a lista do mesmo jeito.
    await page.locator('[data-kpi="datadog"]').click();
    await page.getByRole('dialog', { name: 'Serviços no Datadog' }).getByRole('button', { name: 'O que é Serviços no Datadog?' }).click();
    const tip = page.getByRole('dialog', { name: 'Serviços no Datadog' });
    await expect(tip.getByText(/Cada serviço que o Datadog olha/)).toBeVisible();
    await tip.getByRole('button', { name: 'Agente' }).click();

    const glossary = page.getByRole('dialog', { name: 'Glossário do Maestro' });
    await expect(glossary).toBeVisible();
    await expect(glossary.locator('[aria-current="true"]')).toContainText('Agente');
    await glossary.getByRole('searchbox', { name: 'Procurar uma palavra' }).fill('deploy');
    await expect(glossary.getByRole('term')).toHaveText(['Subida']);
    await page.keyboard.press('Escape');
    await expect(glossary).toBeHidden();
  });

  test('o "?" fecha com Esc e devolve o foco ao botão', async ({ page }) => {
    await page.goto('/');
    const button = page.getByRole('button', { name: 'O que é Agora e Precisa de mim?' });
    await button.click();
    await expect(page.getByRole('dialog', { name: 'Agora e Precisa de mim' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test('as telas também têm o "?" ao lado do título', async ({ page }) => {
    for (const [hash, title] of [['subidas', 'Gestão de release'], ['pipelines', 'Pipelines'], ['agentes', 'Agentes'], ['cerebro', 'Cérebro'], ['conexoes', 'Conexões']] as const) {
      await page.goto(`/#${hash}`);
      await expect(page.getByRole('button', { name: `O que é ${title}?` })).toBeVisible();
    }
  });
});

test.describe('telas vazias que ensinam', () => {
  test('sem nada conectado, a Sala diz uma vez o que falta e cada bloco diz o que apareceria ali', async ({ page }) => {
    await page.goto('/?dados=locais');
    const banner = page.getByTestId('setup-banner');
    // Os primeiros passos, no lugar de cada bloco vazio dizer "conecte" (0.46.0).
    await expect(banner).toContainText('Primeiros passos');
    await expect(banner.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('link', { name: 'Conecte uma IA' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Linha do tempo' })).toHaveCount(0);
    await banner.getByRole('button', { name: /Conectar o Azure DevOps/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Conexões' })).toBeVisible();
  });

  test('quem recebeu a configuração de um colega aplica pelos Primeiros passos (0.121.0)', async ({ page }) => {
    await page.goto('/?dados=locais');
    const banner = page.getByTestId('setup-banner');
    await expect(banner.getByRole('button', { name: 'Aplicar configuração' })).toBeVisible();
    await banner.getByTestId('apply-settings-file').setInputFiles({
      name: 'colega.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ 'maestro-ajustes': 1, appVersion: '0.121.0', exportedAt: '', parts: { general: { maxTasksInProgress: 4 } } })),
    });
    const dialog = page.getByRole('dialog', { name: 'Aplicar configuração' });
    await expect(dialog.getByText('Ajustes gerais', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Aplicar o que marquei' }).click();
    await expect(page.getByText('Pronto: 1 parte aplicada.')).toBeVisible();
  });

  test('com tudo conectado, não há aviso de conexão', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByTestId('setup-banner')).toHaveCount(0);
    await expect(page.locator('[data-empty="connect"]')).toHaveCount(0);
  });
});

test.describe('novidades desta versão', () => {
  test('abre sozinha depois de atualizar, uma vez só', async ({ page }) => {
    // O Playwright se anuncia como robô; aqui ele finge ser uma pessoa que acabou de atualizar.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      if (!sessionStorage.getItem('primeira')) {
        sessionStorage.setItem('primeira', '1');
        localStorage.setItem('maestro-novidades-vistas', '0.1.0');
        // O passeio da primeira vez, quando existir, já foi visto.
        localStorage.setItem('maestro-passeio-visto', '99');
      }
    });
    await page.goto('/');
    // Pulou várias versões: um resumo só, separado pelo lugar onde cada coisa fica.
    const news = page.getByRole('dialog', { name: 'O que mudou desde que você abriu' });
    await expect(news).toBeVisible({ timeout: 10_000 });
    await expect(news.getByText(/novidades de \d+ versões, num resumo só/)).toBeVisible();
    await expect(news.getByRole('heading', { name: /Em Inteligência/ })).toBeVisible();
    await expect(news.getByText('O Cérebro virou só a memória do Maestro')).toBeVisible();
    await expect(news.getByText('Gestão de release: tudo o que sobe numa tela')).toBeVisible();
    await news.getByRole('button', { name: 'Entendi' }).click();
    await expect(news).toBeHidden();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await page.waitForTimeout(2_000);
    await expect(news).toBeHidden();
  });

  test('"Abrir o glossário" de uma novidade leva ao glossário, e Ajustes mostra de novo', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Ver as novidades' }).click();
    const news = page.getByRole('dialog', { name: 'Novidades desta versão' });
    await expect(news.getByText('Versão 0.19.0')).toBeVisible();
    await news.getByRole('button', { name: 'Abrir o glossário' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Glossário do Maestro' })).toBeVisible();
  });

  test('"Mostrar onde ficam" passa por cada lugar novo, um de cada vez', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      localStorage.setItem('maestro-novidades-vistas', '0.27.0');
      localStorage.setItem('maestro-passeio-visto', '99');
    });
    await page.goto('/');
    const news = page.getByRole('dialog', { name: 'O que mudou desde que você abriu' });
    await expect(news).toBeVisible({ timeout: 10_000 });
    await news.getByRole('button', { name: 'Mostrar onde ficam' }).click();
    const walk = page.getByTestId('news-walk');
    await expect(walk).toBeVisible();
    await expect(walk).toContainText(/1 de \d+/);
    const first = await walk.getByRole('heading').textContent();
    await walk.getByRole('button', { name: 'Próximo lugar' }).click();
    await expect(walk).toContainText(/2 de \d+/);
    await expect(walk.getByRole('heading')).not.toHaveText(first ?? '');
    await walk.getByRole('button', { name: 'Sair do passeio' }).click();
    await expect(walk).toHaveCount(0);
  });

  test('não abre sozinha para os testes de tela', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await page.waitForTimeout(2_000);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
