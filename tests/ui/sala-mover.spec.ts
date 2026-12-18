import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Mover os cartões da Sala (0.117.0, pedido do João: "o usuário conseguir mover os cards, não só aumentar e
 * diminuir"): a alça no alto arrasta o cartão para outro lugar ou outra coluna; as setas fazem o mesmo; o lugar fica
 * lembrado e "Voltar ao de sempre" em "O que eu vejo" devolve tudo.
 */

test.use({ viewport: { width: 1920, height: 1200 } });

const order = (page: Page, column: string): Promise<string[]> =>
  page
    .locator(`[data-place-column="${column}"] [data-movable]`)
    .evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-movable") ?? ""),
    );

test.describe("mover os cartões da Sala", () => {
  test('arrasta o "Agora" para cima dos ambientes, fica assim ao abrir de novo e volta ao de sempre', async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator('[data-movable="environments"]')).toBeVisible();
    expect(await order(page, "left")).toEqual(["environments", "week", "team"]);
    expect(await order(page, "center")).toEqual(["needsMe"]);

    const now = page.locator('[data-movable="needsMe"]');
    await now.hover();
    const grip = page.getByRole("button", { name: "Mover: Agora" });
    await expect(grip).toBeVisible();
    const environments = page.locator('[data-movable="environments"]');
    const box = (await environments.boundingBox())!;
    await grip.dragTo(page.locator('[data-place-column="left"]'), {
      targetPosition: { x: box.width / 2, y: 20 },
    });
    await expect
      .poll(() => order(page, "left"))
      .toEqual(["needsMe", "environments", "week", "team"]);
    expect(await order(page, "center")).toEqual([]);

    await page.reload();
    await expect
      .poll(() => order(page, "left"))
      .toEqual(["needsMe", "environments", "week", "team"]);

    await page.getByRole("button", { name: "O que eu vejo" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Voltar/ })
      .first()
      .click();
    await page.keyboard.press("Escape");
    await expect
      .poll(() => order(page, "left"))
      .toEqual(["environments", "week", "team"]);
    expect(await order(page, "center")).toEqual(["needsMe"]);
  });

  test("pelo teclado: setas mudam a posição e a coluna, e o leitor de tela ouve onde foi parar", async ({
    page,
  }) => {
    await page.goto("/");
    const grip = page.getByRole("button", { name: "Mover: Próximas subidas" });
    await grip.focus();
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(() => order(page, "left"))
      .toEqual(["week", "environments", "team"]);
    await expect(page.locator("[data-move-said]")).toHaveText(
      "Próximas subidas: coluna da esquerda, 1 de 3",
    );
    await expect(grip).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => order(page, "center")).toEqual(["needsMe", "week"]);
    await expect(
      page.getByRole("button", { name: "Mover: Próximas subidas" }),
    ).toBeFocused();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`a alça à vista é acessível (${theme})`, async ({ page }) => {
      await page.goto("/");
      await page.evaluate(
        (value) =>
          document.documentElement.classList.toggle("dark", value === "dark"),
        theme,
      );
      await page.locator('[data-movable="week"]').hover();
      await expect(
        page.getByRole("button", { name: "Mover: Próximas subidas" }),
      ).toBeVisible();
      const result = await new AxeBuilder({ page })
        .include("[data-room-grid]")
        .analyze();
      expect(
        result.violations.map(
          (v) =>
            `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
        ),
      ).toEqual([]);
    });
  }
});
