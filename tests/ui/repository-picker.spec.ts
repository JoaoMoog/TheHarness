import { expect, test } from '@playwright/test';
import { openConnection, openSystem } from './tabs';
import type { Page } from '@playwright/test';

/**
 * Escolher quais repositórios de cada projeto o Maestro usa: ao conectar o
 * Azure DevOps, num projeto novo, e depois, em Sistemas. Os desmarcados somem
 * de tudo que o app faz com código.
 */

const card = (page: Page, name: string) => openConnection(page, name);
const system = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('ao conectar, um projeto novo com muitos repositórios pergunta quais usar', async ({ page }) => {
  await page.goto('/#conexoes');
  const azure = await card(page, 'Azure DevOps');
  await azure.getByRole('button', { name: 'Desconectar' }).click();
  await azure.getByRole('button', { name: 'Conectar' }).click();

  const projects = azure.getByRole('group', { name: 'Em quais projetos você trabalha? Cada um vira um sistema.' });
  await expect(projects).toContainText('Os repositórios dos projetos já em uso são escolhidos em Sistemas, mais abaixo.');
  await projects.getByText('Plataforma Legada').click();

  const picker = azure.getByRole('group', { name: 'Repositórios de Plataforma Legada que o Maestro vai usar' });
  await expect(picker).toContainText('12 de 12 marcados');
  await picker.getByRole('button', { name: 'Desmarcar todos' }).click();
  await expect(picker).toContainText('0 de 12 marcados');
  // Muitos repositórios: dá para filtrar pelo nome.
  await picker.getByRole('textbox', { name: 'Filtrar repositórios' }).fill('api');
  await picker.getByRole('checkbox', { name: 'legado-api' }).check();
  await picker.getByRole('textbox', { name: 'Filtrar repositórios' }).fill('');
  await picker.getByRole('checkbox', { name: 'legado-web' }).check();
  await expect(picker).toContainText('2 de 12 marcados');
  await azure.getByRole('button', { name: 'Continuar' }).click();

  await expect(azure.getByText('Conectado', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await openSystem(page, 'Plataforma Legada');
  await expect(system(page, 'Plataforma Legada')).toContainText(/usando 2 de 12 repositórios/i);
});

test('em Sistemas, desmarcar um repositório tira ele do sistema; marcar põe de volta', async ({ page }) => {
  await page.goto('/#conexoes');
  await openSystem(page, 'Portal de Pagamentos MM');
  const portal = system(page, 'Portal de Pagamentos MM');
  await expect(portal).toContainText(/usando 3 de 7 repositórios/i);
  // As branches e os testes de cada repositório ficam escondidos, no avançado.
  await portal.getByRole('button', { name: 'Branches e testes por repositório (avançado)' }).click();
  await expect(portal.getByRole('rowheader', { name: /portal-web/ })).toBeVisible();

  await portal.getByRole('button', { name: 'Mudar onde fica cada coisa' }).click();
  await portal.getByRole('button', { name: 'Escolher repositórios' }).click();
  const picker = portal.getByRole('group', { name: 'Escolher repositórios' });
  await expect(picker.getByRole('checkbox', { name: 'portal-legado-asp' })).not.toBeChecked();
  await picker.getByRole('checkbox', { name: 'portal-web' }).uncheck();
  await expect(portal).toContainText(/usando 2 de 7 repositórios/i);
  await portal.getByRole('button', { name: 'Salvar' }).first().click();
  await expect(page.getByRole('status')).toContainText('Portal de Pagamentos MM');
  await expect(portal.getByRole('rowheader', { name: /portal-web/ })).toHaveCount(0);

  await picker.getByRole('checkbox', { name: 'portal-web' }).check();
  await portal.getByRole('button', { name: 'Salvar' }).first().click();
  await expect(portal.getByRole('rowheader', { name: /portal-web/ })).toBeVisible();
});
