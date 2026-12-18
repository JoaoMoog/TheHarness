import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLACES,
  isDefaultPlaces,
  parsePlaces,
  placeCard,
  serializePlaces,
  stepCard,
} from "../../src/shared/domain/control/room-places";

describe("lugar dos cartões da Sala", () => {
  it("lê o que foi guardado sem perder cartão: tira o que não existe e o repetido, devolve o que faltou", () => {
    expect(parsePlaces(null)).toEqual(DEFAULT_PLACES);
    expect(parsePlaces("não é json")).toEqual(DEFAULT_PLACES);
    const places = parsePlaces(
      JSON.stringify({
        left: ["needsMe", "velho", "needsMe"],
        center: ["environments"],
        right: [],
      }),
    );
    expect(places.left).toEqual(["needsMe", "week", "team"]);
    expect(places.center).toEqual(["environments"]);
    expect(places.right).toEqual(["services", "awsCost"]);
  });

  it("põe um cartão em outra coluna, antes de outro ou no fim; igual ao de sempre não guarda nada", () => {
    const moved = placeCard(DEFAULT_PLACES, "needsMe", "left", "environments");
    expect(moved.left).toEqual(["needsMe", "environments", "week", "team"]);
    expect(moved.center).toEqual([]);
    expect(serializePlaces(moved)).not.toBeNull();
    const back = placeCard(moved, "needsMe", "center");
    expect(isDefaultPlaces(back)).toBe(true);
    expect(serializePlaces(back)).toBeNull();
    expect(placeCard(DEFAULT_PLACES, "week", "left", "week")).toBe(
      DEFAULT_PLACES,
    );
  });

  it("pelo teclado: para cima e para baixo pula o que está escondido; para os lados muda de coluna", () => {
    expect(stepCard(DEFAULT_PLACES, "week", "ArrowUp").left).toEqual([
      "week",
      "environments",
      "team",
    ]);
    expect(stepCard(DEFAULT_PLACES, "week", "ArrowDown").left).toEqual([
      "environments",
      "team",
      "week",
    ]);
    expect(stepCard(DEFAULT_PLACES, "environments", "ArrowUp")).toBe(
      DEFAULT_PLACES,
    );
    expect(stepCard(DEFAULT_PLACES, "environments", "ArrowLeft")).toBe(
      DEFAULT_PLACES,
    );
    const right = stepCard(DEFAULT_PLACES, "team", "ArrowRight");
    expect(right.left).toEqual(["environments", "week"]);
    expect(right.center).toEqual(["needsMe", "team"]);
    // A semana escondida não conta como vizinha: o time sobe direto para cima dos ambientes.
    const shown = [
      "environments",
      "team",
      "needsMe",
      "services",
      "awsCost",
    ] as const;
    expect(stepCard(DEFAULT_PLACES, "team", "ArrowUp", shown).left).toEqual([
      "team",
      "environments",
      "week",
    ]);
  });
});
