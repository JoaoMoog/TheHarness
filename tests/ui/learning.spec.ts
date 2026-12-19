import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab, openModalRow } from './tabs';

/**
 * Aprender (Inteligência › Aprender): onde o trabalho espera, os bugs que
 * voltaram e as regras que a revisão aprendeu. E, na tarefa, onde ela esperou
 * e de onde veio o bug.
 */

/** Quinta-feira, 10 de dezembro de 2026, 15:00 em São Paulo. */
/** Abre um bloco recolhido da Qualidade (18/12: só "Antes da homologação" começa aberto). */
async function unfold(page: Page, name: string): Promise<void> {
  await page.getByRole('region', { name }).getByRole('button', { name, exact: true }).click();
}

async function clockAt(page: Page, iso = '2026-12-10T18:00:00Z'): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

test.describe('onde o trabalho espera', () => {
  test('mostra os números, o tempo em cada etapa, o maior gargalo e o que espera agora', async ({ page }) => {
    await clockAt(page);
    // O endereço antigo (#aprender) abre a Qualidade, o novo nome da tela.
    await page.goto('/#aprender');
    await expect(page.getByRole('heading', { level: 1, name: 'Qualidade' })).toBeVisible();
    // A aba fica em Inteligência, junto de Agentes e Cérebro.
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Qualidade' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Antes da homologação' })).toBeVisible();
    const flow = page.getByRole('region', { name: 'Onde o trabalho espera' });
    // Recolhido, ainda diz quanto do tempo foi espera.
    await expect(flow).toContainText('do tempo esperando');
    await unfold(page, 'Onde o trabalho espera');
    await expect(flow).toContainText('Do tempo foi espera');
    await expect(flow).toContainText('Maior gargalo');
    await expect(flow.getByRole('region', { name: 'Horas úteis em cada etapa no período' }).getByRole('listitem').first()).toBeVisible();
    await expect(flow.getByRole('region', { name: 'Maior gargalo' })).toContainText('O que ajuda');
    const waiting = flow.getByRole('region', { name: 'Esperando agora' });
    await expect(waiting.getByRole('listitem').first()).toBeVisible();
    // O período muda os números.
    await flow.getByText('30 dias').click();
    await expect(flow).toContainText('Do tempo foi espera');
  });
});

test.describe('bugs que voltaram', () => {
  test('o bug da segunda via é ligado à entrega dos juros, e a ligação aparece na tarefa', async ({ page }) => {
    await clockAt(page);
    await page.goto('/#aprender');
    const rework = page.getByRole('region', { name: 'Bugs que voltaram' });
    await expect(rework).toContainText('para confirmar');
    await unfold(page, 'Bugs que voltaram');
    const confirm = rework.getByRole('region', {
      name: 'Confirme de onde veio',
    });
    await expect(confirm).toContainText('Erro ao gerar segunda via de boleto');
    await expect(confirm).toContainText('Ajuste no cálculo de juros');
    await expect(confirm).toContainText('juros');
    await confirm.getByRole('button', { name: 'É dessa entrega' }).click();
    await expect(confirm).toContainText('Nenhum bug novo com origem provável para confirmar.');
    // O reaberto do Approver também conta.
    await expect(rework.getByRole('region', { name: 'Casos' })).toContainText('Filtro por período na lista de pedidos');

    await page.goto('/#tarefa-4498');
    await openModalRow(page, 'bug-origin');
    const origin = page.getByRole('region', { name: 'De onde veio este bug' });
    await expect(origin).toContainText('Veio de: #4412Ajuste no cálculo de juros');
    await origin.getByRole('button', { name: 'Desfazer' }).click();
    await expect(origin.getByRole('button', { name: 'É dessa entrega' })).toBeVisible();
  });

  test('a tarefa mostra por onde passou e quanto esperou', async ({ page }) => {
    await clockAt(page);
    await page.goto('/#tarefa-4467');
    await openTab(page, 'Detalhes');
    const journey = page.getByRole('region', {
      name: 'Onde esta tarefa esperou',
    });
    await expect(journey).toContainText('Esperando a homologação');
    await expect(journey).toContainText('esperando');
  });
});

test.describe('regras que a revisão aprendeu', () => {
  test('o comentário que se repete vira regra do time, e o revisor passa a cobrar', async ({ page }) => {
    await clockAt(page);
    await page.goto('/#aprender');
    const lessons = page.getByRole('region', {
      name: 'Regras que a revisão aprendeu',
    });
    await expect(lessons).toContainText('para decidir');
    await unfold(page, 'Regras que a revisão aprendeu');
    const suggested = lessons.getByRole('region', { name: 'Sugeridas' });
    const nulls = suggested.getByRole('article').filter({ hasText: 'Valor nulo ou vazio sem tratar' });
    await expect(nulls).toContainText('Apareceu 3 vezes, em 3 lugares');
    await nulls.getByText('Ver os 3 comentários').click();
    await expect(nulls).toContainText('A taxa de juros pode vir nula');
    await nulls.getByRole('textbox').fill('Trate valores nulos ou ausentes antes de usar (cadastro, filtros e telas).');
    await nulls.getByRole('button', { name: 'Virar regra do time' }).click();
    await expect(page.getByText('Regra do time adotada: o revisor passa a cobrar.')).toBeVisible();
    const adopted = lessons.getByRole('region', { name: 'Regras do time' });
    await expect(adopted).toContainText('Trate valores nulos ou ausentes antes de usar');

    // A outra fica de lado, e dá para voltar a sugerir.
    await suggested.getByRole('article').filter({ hasText: 'Log sem contexto' }).getByRole('button', { name: 'Não é regra' }).click();
    await lessons.getByText('Deixadas de lado (1)').click();
    await lessons.getByRole('button', { name: 'Voltar a sugerir' }).click();
    await expect(suggested.getByRole('article').filter({ hasText: 'Log sem contexto' })).toBeVisible();

    // A regra está no "deve" do Revisor de código.
    await adopted.getByRole('button', { name: 'Deixar de cobrar' }).click();
    await expect(page.getByText('O revisor deixou de cobrar esta regra.')).toBeVisible();
    await expect(suggested.getByRole('article').filter({ hasText: 'Valor nulo ou vazio sem tratar' })).toBeVisible();
  });
});
