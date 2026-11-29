import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test.describe('a primeira tela de relance', () => {
  test('mostra o que precisa de mim agora, o que está pendente e o que estou fazendo, e nada mais', async ({ page }) => {
    await page.goto('/');
    // Primeiro a tarefa em que a pessoa está; depois o que precisa dela, o que está pendente, o que está em mãos.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Agora', 'Precisa de você agora', 'Pendências', 'Fazendo']);

    // O que bloqueia uma entrega vem primeiro; o que está marcado para hoje, em seguida.
    const attention = section(page, 'Precisa de você agora');
    // Três de relance: poucos, para os primeiros contarem.
    await expect(attention.getByRole('link')).toHaveCount(3);
    await expect(attention.getByRole('link').nth(0)).toContainText('approver-web');
    await expect(attention.getByRole('link').nth(2)).toContainText(/Subida para Homologação marcada para hoje às \d\d:\d\d/);
    await attention.getByRole('button', { name: 'Ver mais 5' }).click();
    await expect(attention.getByRole('link')).toHaveCount(8);
    // Um card que acabou de chegar do Azure, e uma dúvida que a IA deixou para perguntar.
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

  test('uma pendência é marcada como feita com um clique, e um engano se desfaz do mesmo jeito', async ({ page }) => {
    await page.goto('/');
    const pending = section(page, 'Pendências');
    await expect(pending.getByRole('checkbox')).toHaveCount(4);

    const logo = pending.getByRole('checkbox', { name: 'Logo da empresa maior no cabeçalho do PDF.' });
    await logo.check();
    // Ela fica onde estava, riscada, para o clique poder ser desfeito.
    await expect(logo).toBeChecked();
    await expect(pending.getByRole('heading', { level: 2 }).locator('..')).toContainText('3');
    await logo.uncheck();
    await expect(pending.getByRole('heading', { level: 2 }).locator('..')).toContainText('4');

    await logo.check();
    await pending.getByRole('link', { name: 'Extrato em PDF' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Extrato em PDF' })).toBeVisible();
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'Logo da empresa maior' })).toBeChecked();

    // De volta à primeira tela, o que está feito não pede mais nada.
    await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
    await expect(section(page, 'Pendências').getByRole('checkbox')).toHaveCount(3);
  });
});

test.describe('pendências de uma tarefa', () => {
  test('uma é escrita com Enter e removida com um clique', async ({ page }) => {
    await page.goto('/#tarefa-5120');
    const pending = section(page, 'Pendências');
    await expect(pending.getByRole('checkbox')).toHaveCount(1);

    await pending.getByLabel('Nova pendência').fill('Conferir o lote com mais de 50 pedidos');
    await pending.getByLabel('Nova pendência').press('Enter');
    await expect(pending.getByRole('checkbox', { name: 'Conferir o lote com mais de 50 pedidos' })).toBeVisible();
    await expect(pending.getByLabel('Nova pendência')).toHaveValue('');

    await pending.getByRole('button', { name: 'Remover: Mostrar o total selecionado antes de aprovar' }).click();
    await expect(pending.getByRole('checkbox')).toHaveCount(1);

    // O quadro conta o que está aberto.
    await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
    await expect(page.getByRole('article').filter({ hasText: 'Aprovação em lote' })).toContainText('1 pendência');
  });

  test('um pedido da Caixa de entrada pode virar pendência de uma tarefa', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const request = page.getByRole('listitem').filter({ hasText: 'Carlos Lima' });
    await request.getByRole('button', { name: 'É pendência de…' }).click();

    const dialog = page.getByRole('dialog', { name: 'É pendência de qual tarefa?' });
    // As tarefas que essa pessoa pediu vêm primeiro (o botão de fechar da janela é a última coisa nela).
    await expect(dialog.getByRole('button').first()).toContainText('Aprovação em lote');
    await expect(dialog.getByRole('button').last()).toHaveAccessibleName('Fechar');
    await dialog.getByRole('button', { name: /Aprovação em lote/ }).click();

    await expect(page.getByRole('status')).toContainText('Virou pendência de “Aprovação em lote”.');
    await expect(page.getByRole('listitem').filter({ hasText: 'Carlos Lima' })).toHaveCount(0);
    await expect(page.getByRole('navigation').getByText('2 pedidos novos')).toBeAttached();

    await page.goto('/#tarefa-5120');
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: /histórico de quem já aprovou/ })).toBeVisible();
  });

  test('subir avisa quando algo ainda está pendente, sem impedir a subida', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog.getByText('Esta tarefa tem 2 pendências abertas.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Abrir Pull Request' })).toBeEnabled();
  });

  test('o print de uma mensagem pega abre em tamanho cheio e fecha voltando para onde estava', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const print = page.getByRole('button', { name: /^Print da mensagem: No aviso de limite/ });
    await print.click();
    const dialog = page.getByRole('dialog', { name: 'Ver o print' });
    await expect(dialog.getByRole('img', { name: /^Print da mensagem/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(print).toBeFocused();
  });
});

test.describe('pegar uma mensagem (simulado onde o app não consegue ver a tela)', () => {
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

  test('um clique a coloca numa tarefa, e o clique pode ser desfeito', async ({ page }) => {
    await pickTheTotalMessage(page);
    await expect(notice(page)).toContainText('Guardado na Caixa de entrada');
    await expect(notice(page)).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito.');
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('4 pedidos');

    // As tarefas que essa pessoa pediu são oferecidas primeiro.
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

  test('ignorar o aviso não perde nada: a mensagem espera na Caixa de entrada, com o print', async ({ page }) => {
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

  test('uma segunda mensagem pega enquanto o primeiro aviso ainda está na tela ganha um aviso só dela', async ({ page }) => {
    await pickTheTotalMessage(page);
    await notice(page).getByRole('group', { name: 'É pendência de:' }).getByRole('button', { name: 'Extrato em PDF' }).click();
    await expect(notice(page)).toContainText('Virou pendência de “Extrato em PDF”.');
    // O mouse fica parado sobre o aviso, então ele continua na tela.
    await notice(page).hover();

    await page.getByRole('button', { name: 'Pegar mensagem' }).click();
    await page.getByRole('button', { name: /^Marcar a mensagem de Carlos Lima/ }).click();
    await page.getByRole('dialog', { name: 'Pegar mensagem' }).getByRole('button', { name: 'Pronto' }).click();

    await expect(notice(page)).toContainText('Guardado na Caixa de entrada');
    await expect(notice(page)).toContainText('Carlos Lima: Na aprovação em lote');
    await expect(notice(page).getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
    await notice(page).getByRole('button', { name: 'Só guardar' }).click();
    await expect(notice(page)).toHaveCount(0);
    // A primeira continuou guardada onde foi colocada.
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'No extrato em PDF, o total precisa vir em negrito.' })).toBeVisible();
  });

  test('várias mensagens marcadas uma a uma viram um pedido só, e um segundo clique desmarca uma', async ({ page }) => {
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

    // Na ordem da conversa, seja qual for a ordem em que foram clicadas.
    await expect(notice(page)).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito. E consegue colocar a data de emissão no rodapé?');
    await expect(notice(page)).toContainText('2 mensagens');
    await notice(page).getByRole('button', { name: 'Só guardar' }).click();

    // As mesmas mensagens de novo não guardam nada novo.
    await page.getByRole('button', { name: 'Pegar mensagem' }).click();
    await total.click();
    await done.click();
    await expect(page.getByRole('status')).toContainText('Essa mensagem já está na Caixa de entrada.');
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('4 pedidos');
  });

  test('"Descartar" joga fora', async ({ page }) => {
    await pickTheTotalMessage(page);
    await notice(page).getByRole('button', { name: 'Descartar' }).click();
    await expect(notice(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('3 pedidos');
  });
});
