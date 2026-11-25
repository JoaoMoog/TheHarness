import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test.describe('the first screen at a glance', () => {
  test('shows what needs me now, what is pending and what I am doing, and nothing else', async ({ page }) => {
    await page.goto('/');
    // First the task the person is on; then what needs them, what is pending, what is in hand.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Agora', 'Precisa de você agora', 'Pendências', 'Fazendo']);

    // What blocks a delivery comes first; what is booked for today next.
    const attention = section(page, 'Precisa de você agora');
    // Three at a glance: few, so the first ones count.
    await expect(attention.getByRole('link')).toHaveCount(3);
    await expect(attention.getByRole('link').nth(0)).toContainText('approver-web');
    await expect(attention.getByRole('link').nth(2)).toContainText(/Subida para Homologação marcada para hoje às \d\d:\d\d/);
    await attention.getByRole('button', { name: 'Ver mais 5' }).click();
    await expect(attention.getByRole('link')).toHaveCount(8);
    // A card that just came in from Azure, and a question the AI left to ask.
    await expect(attention.getByRole('link', { name: /Aviso de pagamento recusado/ })).toContainText('Card novo chegou do Azure');
    await expect(attention.getByRole('link', { name: /Filtro por centro de custo/ })).toContainText(
      '1 dúvida da pré-validação para perguntar a Carlos Lima',
    );

    const doing = section(page, 'Fazendo');
    await expect(doing.getByRole('heading', { level: 3 })).toHaveText([
      'Limite do PIX por horário',
      'Arquivo de retorno processado duas vezes',
      'Aprovação em lote',
      'Erro ao gerar segunda via de boleto',
    ]);
    await expect(doing).toContainText('“Validação do valor pronta. Falta subir para homologação e avisar a Marina.”');
    await expect(doing).toContainText('2 pendências');
    await expect(doing.getByRole('link', { name: '2 tarefas esperando para começar' })).toBeVisible();
  });

  test('a follow-up is ticked off in one click, and a slip is undone the same way', async ({ page }) => {
    await page.goto('/');
    const pending = section(page, 'Pendências');
    await expect(pending.getByRole('checkbox')).toHaveCount(4);

    const logo = pending.getByRole('checkbox', { name: 'Logo da empresa maior no cabeçalho do PDF.' });
    await logo.check();
    // It stays where it was, struck through, so the click can be taken back.
    await expect(logo).toBeChecked();
    await expect(pending.getByRole('heading', { level: 2 }).locator('..')).toContainText('3');
    await logo.uncheck();
    await expect(pending.getByRole('heading', { level: 2 }).locator('..')).toContainText('4');

    await logo.check();
    await pending.getByRole('link', { name: 'Extrato em PDF' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Extrato em PDF' })).toBeVisible();
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'Logo da empresa maior' })).toBeChecked();

    // Back on the first screen, what is done no longer asks for anything.
    await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
    await expect(section(page, 'Pendências').getByRole('checkbox')).toHaveCount(3);
  });
});

test.describe('follow-ups of a task', () => {
  test('one is written with Enter and removed with a click', async ({ page }) => {
    await page.goto('/#tarefa-5120');
    const pending = section(page, 'Pendências');
    await expect(pending.getByRole('checkbox')).toHaveCount(1);

    await pending.getByLabel('Nova pendência').fill('Conferir o lote com mais de 50 pedidos');
    await pending.getByLabel('Nova pendência').press('Enter');
    await expect(pending.getByRole('checkbox', { name: 'Conferir o lote com mais de 50 pedidos' })).toBeVisible();
    await expect(pending.getByLabel('Nova pendência')).toHaveValue('');

    await pending.getByRole('button', { name: 'Remover: Mostrar o total selecionado antes de aprovar' }).click();
    await expect(pending.getByRole('checkbox')).toHaveCount(1);

    // The board counts what is open.
    await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
    await expect(page.getByRole('article').filter({ hasText: 'Aprovação em lote' })).toContainText('1 pendência');
  });

  test('a request in the inbox can be filed under a task', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const request = page.getByRole('listitem').filter({ hasText: 'Carlos Lima' });
    await request.getByRole('button', { name: 'É pendência de…' }).click();

    const dialog = page.getByRole('dialog', { name: 'É pendência de qual tarefa?' });
    // The tasks this person asked for come first (the dialog's close button is the last thing in it).
    await expect(dialog.getByRole('button').first()).toContainText('Aprovação em lote');
    await expect(dialog.getByRole('button').last()).toHaveAccessibleName('Fechar');
    await dialog.getByRole('button', { name: /Aprovação em lote/ }).click();

    await expect(page.getByRole('status')).toContainText('Virou pendência de “Aprovação em lote”.');
    await expect(page.getByRole('listitem').filter({ hasText: 'Carlos Lima' })).toHaveCount(0);
    await expect(page.getByRole('navigation').getByText('2 pedidos novos')).toBeAttached();

    await page.goto('/#tarefa-5120');
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: /histórico de quem já aprovou/ })).toBeVisible();
  });

  test('going up says when something is still pending, without stopping it', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog.getByText('Esta tarefa tem 2 pendências abertas.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Abrir Pull Request' })).toBeEnabled();
  });

  test('the print of a picked message opens full size and closes back to where it was', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const print = page.getByRole('button', { name: /^Print da mensagem: No aviso de limite/ });
    await print.click();
    const dialog = page.getByRole('dialog', { name: 'Ver o print' });
    await expect(dialog.getByRole('img', { name: /^Print da mensagem/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(print).toBeFocused();
  });
});

test.describe('picking a message (simulated where the app cannot see the screen)', () => {
  const notice = (page: Page) => page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });

  async function pickTheTotalMessage(page: Page): Promise<void> {
    await page.goto('/');
    await page.getByRole('button', { name: 'Pegar mensagem' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pegar mensagem' });
    await expect(dialog).toContainText('Isto é uma simulação.');
    await dialog.getByRole('button', { name: /^Marcar a mensagem de Marina Duarte: No extrato em PDF/ }).click();
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await expect(dialog).toHaveCount(0);
  }

  test('one click files it under a task, and the click can be undone', async ({ page }) => {
    await pickTheTotalMessage(page);
    await expect(notice(page)).toContainText('Guardado na Caixa de entrada');
    await expect(notice(page)).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito.');
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('4 pedidos');

    // The tasks this person asked for are offered first.
    const offers = notice(page).getByRole('group', { name: 'É pendência de:' }).getByRole('button');
    await expect(offers).toHaveText([
      'Limite do PIX por horário',
      'Novo layout da tela de login',
      'Extrato em PDF',
      'Arquivo de retorno processado duas vezes',
    ]);
    await offers.nth(2).click();

    await expect(notice(page)).toContainText('Virou pendência de “Extrato em PDF”.');
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('3 pedidos');
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'No extrato em PDF, o total precisa vir em negrito.' })).toBeVisible();

    await notice(page).getByRole('button', { name: 'Desfazer' }).click();
    await expect(notice(page)).toContainText('Guardado na Caixa de entrada');
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('4 pedidos');
    await expect(section(page, 'Pendências').getByRole('checkbox')).toHaveCount(4);
  });

  test('ignoring the notice loses nothing: the message waits in the inbox, with its print', async ({ page }) => {
    await page.clock.install();
    await pickTheTotalMessage(page);
    await expect(notice(page)).toBeVisible();
    await page.clock.fastForward(9000);
    await expect(notice(page)).toHaveCount(0);

    await page.getByRole('navigation').getByRole('link', { name: /Caixa de entrada/ }).click();
    const saved = page.getByRole('listitem').filter({ hasText: 'o total precisa vir em negrito' });
    await expect(saved).toContainText('Marina Duarte');
    await expect(saved.getByRole('button', { name: /^Print da mensagem/ })).toBeVisible();
  });

  test('a second message picked while the first notice is still up gets a notice of its own', async ({ page }) => {
    await pickTheTotalMessage(page);
    await notice(page).getByRole('group', { name: 'É pendência de:' }).getByRole('button', { name: 'Extrato em PDF' }).click();
    await expect(notice(page)).toContainText('Virou pendência de “Extrato em PDF”.');
    // The mouse rests on the notice, so it stays up.
    await notice(page).hover();

    await page.getByRole('button', { name: 'Pegar mensagem' }).click();
    await page.getByRole('button', { name: /^Marcar a mensagem de Carlos Lima/ }).click();
    await page.getByRole('dialog', { name: 'Pegar mensagem' }).getByRole('button', { name: 'Pronto' }).click();

    await expect(notice(page)).toContainText('Guardado na Caixa de entrada');
    await expect(notice(page)).toContainText('Carlos Lima: Na aprovação em lote');
    await expect(notice(page).getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
    await notice(page).getByRole('button', { name: 'Só guardar' }).click();
    await expect(notice(page)).toHaveCount(0);
    // The first one stayed filed where it was put.
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'No extrato em PDF, o total precisa vir em negrito.' })).toBeVisible();
  });

  test('several messages marked one by one become one request, and a second click takes one back', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Pegar mensagem' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pegar mensagem' });
    const done = dialog.getByRole('button', { name: 'Pronto' });
    await expect(done).toBeDisabled();

    const total = dialog.getByRole('button', { name: /^Marcar a mensagem de Marina Duarte: No extrato em PDF/ });
    const footer = dialog.getByRole('button', { name: /^Marcar a mensagem de Marina Duarte: E consegue/ });
    const batch = dialog.getByRole('button', { name: /^Marcar a mensagem de Carlos Lima/ });
    await footer.click();
    await total.click();
    await batch.click();
    await expect(dialog).toContainText('3 mensagens marcadas');
    await batch.click();
    await expect(batch).toHaveAttribute('aria-pressed', 'false');
    await expect(dialog).toContainText('2 mensagens marcadas');
    await done.click();

    // In the order of the conversation, whatever order they were clicked in.
    await expect(notice(page)).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito. E consegue colocar a data de emissão no rodapé?');
    await expect(notice(page)).toContainText('2 mensagens');
    await notice(page).getByRole('button', { name: 'Só guardar' }).click();

    // The same messages again file nothing new.
    await page.getByRole('button', { name: 'Pegar mensagem' }).click();
    await total.click();
    await done.click();
    await expect(page.getByRole('status')).toContainText('Essa mensagem já está na Caixa de entrada.');
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('4 pedidos');
  });

  test('"Descartar" throws it away', async ({ page }) => {
    await pickTheTotalMessage(page);
    await notice(page).getByRole('button', { name: 'Descartar' }).click();
    await expect(notice(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('3 pedidos');
  });
});
