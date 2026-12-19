import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { openConnection, openModalRow, openSystem } from './tabs';

/**
 * O próprio app: segredo barrado antes de enviar, compartilhar a configuração
 * com um colega, os avisos antes de a conexão cair e a versão nova.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-12T13:00:00Z") });
  await page.clock.resume();
});

test('a tarefa mostra o segredo achado no que ia sair, sem o valor, e "Tentar de novo"', async ({
  page,
}) => {
  await page.goto("/#tarefa-4498");
  // 0.128.0: o aviso é uma linha de "Avisos da tarefa" que abre o modal.
  await openModalRow(page, "secret");
  const panel = page.getByRole("region", { name: /Segredo no código/ });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("AKIA…(20)")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Tentar de novo" }),
  ).toBeVisible();
  await panel.getByRole("button", { name: "É falso alarme" }).first().click();
  await expect(
    page.getByText(/marcados? como falso alarme nesta tarefa/),
  ).toBeVisible();
  await expect(panel).toBeHidden();
});

test("compartilha a configuração num arquivo sem segredos e aplica escolhendo as partes", async ({
  page,
}) => {
  await page.goto("/#ajustes");
  const panel = page.getByRole("region", {
    name: "Compartilhar configuração",
  });
  await panel.getByRole("button", { name: "Exportar configuração" }).click();
  const choose = page.getByRole("dialog", { name: "O que vai no arquivo?" });
  // Sem o tema: ele não vai no arquivo.
  await choose.getByText("Tema", { exact: true }).click();
  const download = page.waitForEvent("download");
  await choose.getByRole("button", { name: "Exportar", exact: true }).click();
  const file = await (await download).path();
  const text = await readFile(file, "utf8");
  expect(JSON.parse(text)["maestro-ajustes"]).toBe(1);
  expect(JSON.parse(text).parts.theme).toBeUndefined();
  expect(text).not.toMatch(/_PAT=|_TOKEN=|SECRET/);
  await expect(choose).toBeHidden();

  await panel
    .locator("input[type=file]")
    .setInputFiles({
      name: "configuracao.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
  const dialog = page.getByRole("dialog", { name: "Aplicar configuração" });
  await expect(dialog.getByText("Agentes", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Tema", { exact: true })).toBeHidden();
  await dialog.getByRole("checkbox").first().click();
  await dialog.getByRole("button", { name: "Aplicar o que marquei" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(/Pronto: \d+ partes? aplicadas?/),
  ).toBeVisible();

  await panel
    .locator("input[type=file]")
    .setInputFiles({
      name: "outro.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"x":1}'),
    });
  await expect(
    page.getByText('Esse arquivo não veio do "Exportar configuração" do Maestro.'),
  ).toBeVisible();
});

test("configuração de um colega com projeto que falta aqui: avisa que ele vem marcado ao entrar no Azure", async ({
  page,
}) => {
  await page.goto("/#ajustes");
  const panel = page.getByRole("region", { name: "Compartilhar configuração" });
  const file = {
    "maestro-ajustes": 1,
    appVersion: "0.121.0",
    exportedAt: "2026-12-18T12:00:00Z",
    parts: {
      repositories: [
        { name: "Portal do Colega", codeProject: "Portal do Colega", cardsProject: "", board: "", pipelinesProject: "", aiAllowed: true, repositories: [{ name: "portal-web", baseBranch: "main", environmentBranches: { dev: "develop", hml: "homolog", prod: "main" } }] },
      ],
    },
  };
  await panel.locator("input[type=file]").setInputFiles({
    name: "colega.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(file)),
  });
  const dialog = page.getByRole("dialog", { name: "Aplicar configuração" });
  await expect(dialog.getByText("Projetos e repositórios", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Aplicar o que marquei" }).click();
  const waiting = page.getByRole("dialog", { name: "Falta entrar no Azure DevOps" });
  await expect(waiting.getByText(/Portal do Colega/)).toBeVisible();
  await waiting.getByRole("button", { name: "Ir para Conexões" }).click();
  await expect(waiting).toBeHidden();
  await expect(page).toHaveURL(/conex/);
});

test("ao entrar no Azure, o projeto da configuração recebida já vem marcado com os repositórios dela", async ({
  page,
}) => {
  await page.goto("/#ajustes");
  const panel = page.getByRole("region", { name: "Compartilhar configuração" });
  const file = {
    "maestro-ajustes": 1,
    appVersion: "0.121.0",
    exportedAt: "2026-12-18T12:00:00Z",
    parts: {
      repositories: [
        { name: "Plataforma Legada", codeProject: "Plataforma Legada", cardsProject: "", board: "", pipelinesProject: "", aiAllowed: true, repositories: [
          { name: "legado-api", baseBranch: "main", environmentBranches: { dev: "develop", hml: "homolog", prod: "main" } },
          { name: "legado-web", baseBranch: "main", environmentBranches: { dev: "develop", hml: "homolog", prod: "main" } },
        ] },
      ],
    },
  };
  await panel.locator("input[type=file]").setInputFiles({
    name: "colega.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.getByRole("dialog", { name: "Aplicar configuração" }).getByRole("button", { name: "Aplicar o que marquei" }).click();
  await page.getByRole("dialog", { name: "Falta entrar no Azure DevOps" }).getByRole("button", { name: "Ir para Conexões" }).click();

  const azure = await openConnection(page, "Azure DevOps");
  await azure.getByRole("button", { name: "Desconectar" }).click();
  await azure.getByRole("button", { name: "Conectar" }).click();
  const projects = azure.getByRole("group", { name: "Em quais projetos você trabalha? Cada um vira um sistema." });
  await expect(projects).toContainText("da configuração recebida");
  const picker = azure.getByRole("group", { name: "Repositórios de Plataforma Legada que o Maestro vai usar" });
  await expect(picker).toContainText("2 de 12 marcados");
  await azure.getByRole("button", { name: "Continuar" }).click();
  await expect(azure.getByText("Conectado", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await openSystem(page, "Plataforma Legada");
  await expect(page.getByRole("region", { name: "Plataforma Legada", exact: true })).toContainText(/usando 2 de 12 repositórios/i);
});

test("Conexões avisa o que vai cair: a cota do Copilot e os agentes da pipeline", async ({
  page,
}) => {
  await page.goto("/#conexoes");
  const panel = page.getByRole("region", { name: /Vencimentos e avisos/ });
  await expect(panel.getByText("Cota do Copilot: restam 14%")).toBeVisible();
  await expect(
    panel.getByText('Pool "agentes-windows": 1 de 3 agentes ligados'),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Conferir agora" }),
  ).toBeVisible();
});

test('Ajustes procura versão nova, baixa e oferece "Reiniciar e atualizar"', async ({
  page,
}) => {
  await page.goto("/#ajustes");
  const panel = page.getByRole("region", { name: "Versão e atualizações" });
  await panel.getByRole("button", { name: "Procurar agora" }).click();
  await expect(
    panel.getByRole("button", { name: "Reiniciar e atualizar" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("button", { name: /Versão [0-9.]+ pronta para instalar/ }),
  ).toBeVisible();
});
