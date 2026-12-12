import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

/**
 * O próprio app: segredo barrado antes de enviar, levar os ajustes para outro
 * computador, os avisos antes de a conexão cair e a versão nova.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-12T13:00:00Z") });
  await page.clock.resume();
});

test('a tarefa mostra o segredo achado no que ia sair, sem o valor, e "Tentar de novo"', async ({
  page,
}) => {
  await page.goto("/#tarefa-4498");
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

test("exporta os ajustes num arquivo sem segredos e importa escolhendo as partes", async ({
  page,
}) => {
  await page.goto("/#ajustes");
  const panel = page.getByRole("region", {
    name: "Levar para outro computador",
  });
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Exportar ajustes" }).click();
  const file = await (await download).path();
  const text = await readFile(file, "utf8");
  expect(JSON.parse(text)["maestro-ajustes"]).toBe(1);
  expect(text).not.toMatch(/_PAT=|_TOKEN=|SECRET/);

  await panel
    .locator("input[type=file]")
    .setInputFiles({
      name: "ajustes.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
  const dialog = page.getByRole("dialog", {
    name: "O que trazer deste arquivo?",
  });
  await expect(dialog.getByText("Agentes", { exact: true })).toBeVisible();
  await dialog.getByRole("checkbox").first().click();
  await dialog.getByRole("button", { name: "Trazer o que marquei" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(/Pronto: \d+ partes? (entrou|entraram)/),
  ).toBeVisible();

  await panel
    .locator("input[type=file]")
    .setInputFiles({
      name: "outro.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"x":1}'),
    });
  await expect(
    page.getByText('Esse arquivo não veio do "Exportar ajustes" do Maestro.'),
  ).toBeVisible();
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
