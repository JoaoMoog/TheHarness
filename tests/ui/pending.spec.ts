import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test.describe('a primeira tela de relance', () => {
  test('mostra o que precisa de mim agora, o que está pendente e o que estou fazendo, e nada mais', async ({ page }) => {
    await page.goto('/');
    // Primeiro as novidades desde a última visita; depois a tarefa em que a pessoa está; depois o que precisa dela e o que está pendente; embaixo, o quadro, dos pedidos ao que está pronto.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Novidades',
      'Agora',
      'Precisa de você',
      'Para revisar',
      'Pendências',
      'Pedidos',
      'A fazer',
      'Fazendo',
      'Em homologação',
      'Pronta para produção',
      /^Concluída/,
    ]);

    // O que bloqueia uma entrega vem primeiro; o que está marcado para hoje, em seguida.
    const attention = section(page, 'Precisa de você');
    // Três de relance: poucos, para os primeiros contarem.
    await expect(attention.getByRole('link')).toHaveCount(3);
    await expect(attention.getByRole('link').nth(0)).toContainText('approver-web');
    await expect(attention.getByRole('link').nth(2)).toContainText(/Subida para Homologação marcada para hoje às \d\d:\d\d/);
    await attention.getByRole('button', { name: 'Ver mais 8' }).click();
    await expect(attention.getByRole('link')).toHaveCount(11);
    // Um hotfix em produção que não voltou para a dev leva ao painel de ambientes.
    await expect(attention.getByRole('link', { name: /^portal-api 1 commit adiante/ })).toHaveAttribute('href', '#ambientes');
    // Um card que acabou de chegar do Azure, e uma dúvida que a IA deixou para perguntar.
    await expect(attention.getByRole('link', { name: /Aviso de pagamento recusado/ })).toContainText('Card novo chegou do Azure');
    await expect(attention.getByRole('link', { name: /Filtro por centro de custo/ })).toContainText(
      '1 dúvida da pré-validação para perguntar a Carlos Lima',
    );

    const doing = section(page, 'Fazendo');
    await expect(doing.getByRole('heading', { level: 3 })).toHaveText([
      // O quadro põe primeiro o mais urgente; a tarefa atual diz "Agora".
      /^Limite do PIX por horário/,
      'Erro ao gerar segunda via de boleto',
      'Arquivo de retorno processado duas vezes',
      'Aprovação em lote',
    ]);
    await expect(doing).toContainText('2 pendências');
    // O que precisa da pessoa numa tarefa também aparece no próprio cartão.
    await expect(page.getByRole('region', { name: 'A fazer' }).getByRole('article').filter({ hasText: 'Filtro por centro de custo' })).toContainText('1 dúvida da pré-validação');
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
    await page.getByRole('navigation').getByRole('link', { name: 'Hoje' }).click();
    await expect(section(page, 'Pendências').getByRole('checkbox')).toHaveCount(3);
  });
});

test.describe('pull requests para revisar', () => {
  test('a Hoje mostra os pull requests de colegas, o que a IA achou, e lê um novo com um clique', async ({ page }) => {
    await page.goto('/');
    const reviews = section(page, 'Para revisar');
    await expect(reviews.getByRole('heading', { level: 3 })).toHaveText(['Tela de comprovante com QR code', 'Aprovação por alçada de valor']);

    const read = reviews.getByRole('article').filter({ hasText: 'Tela de comprovante com QR code' });
    await expect(read).toContainText('A IA pediu atenção');
    await expect(read).toContainText('Rafael Nunes');
    await read.getByRole('button', { name: '2 pontos para olhar' }).click();
    await expect(read).toContainText('src/comprovante/Comprovante.tsx:58');
    await expect(read.getByRole('link', { name: 'Abrir no Azure: Tela de comprovante com QR code' })).toHaveAttribute('href', /pullrequest\/9821$/);

    const fresh = reviews.getByRole('article').filter({ hasText: 'Aprovação por alçada de valor' });
    await fresh.getByRole('button', { name: 'Revisar com a IA: Aprovação por alçada de valor' }).click();
    await expect(fresh.getByText(/^A IA (não achou problema|pediu atenção|achou um problema sério)$/)).toBeVisible({ timeout: 15_000 });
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
    await page.getByRole('navigation').getByRole('link', { name: 'Hoje' }).click();
    await expect(page.getByRole('article').filter({ hasText: 'Aprovação em lote' })).toContainText('1 pendência');
  });

  test('um pedido da Caixa de entrada pode virar pendência de uma tarefa', async ({ page }) => {
    await page.goto('/#hoje');
    const request = page.getByRole('region', { name: 'Pedidos' }).getByRole('listitem').filter({ hasText: 'Carlos Lima' });
    await request.getByRole('button', { name: 'É pendência de…' }).click();

    const dialog = page.getByRole('dialog', { name: 'É pendência de qual tarefa?' });
    // As tarefas que essa pessoa pediu vêm primeiro (o botão de fechar da janela é a última coisa nela).
    await expect(dialog.getByRole('button').first()).toContainText('Aprovação em lote');
    await expect(dialog.getByRole('button').last()).toHaveAccessibleName('Fechar');
    await dialog.getByRole('button', { name: /Aprovação em lote/ }).click();

    await expect(page.getByRole('status')).toContainText('Virou pendência de “Aprovação em lote”.');
    await expect(page.getByRole('region', { name: 'Pedidos' }).getByRole('listitem').filter({ hasText: 'Carlos Lima' })).toHaveCount(0);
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
