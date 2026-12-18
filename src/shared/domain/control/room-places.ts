/**
 * Onde cada cartão da Sala fica (0.117.0, pedido do João: "o usuário conseguir mover os cards, não só aumentar e
 * diminuir"). A Sala-painel tem três colunas: a da esquerda (ambientes, semana e o time), a do meio (o "Agora") e a da
 * direita (Datadog, custo da AWS). A pessoa arrasta um cartão para outra posição ou outra coluna, e o lugar fica
 * lembrado. No notebook, o meio e a direita dividem a mesma coluna; no celular, tudo fica numa só, na ordem das colunas.
 */

export type RoomCardId =
  | "environments"
  | "week"
  | "team"
  | "needsMe"
  | "services"
  | "awsCost";
export type RoomPlaceColumn = "left" | "center" | "right";

export const ROOM_CARDS: readonly RoomCardId[] = [
  "environments",
  "week",
  "team",
  "needsMe",
  "services",
  "awsCost",
];
export const ROOM_PLACE_COLUMNS: readonly RoomPlaceColumn[] = [
  "left",
  "center",
  "right",
];

export type RoomPlaces = Readonly<
  Record<RoomPlaceColumn, readonly RoomCardId[]>
>;

export const DEFAULT_PLACES: RoomPlaces = {
  left: ["environments", "week", "team"],
  center: ["needsMe"],
  right: ["services", "awsCost"],
};

const isCard = (value: unknown): value is RoomCardId =>
  typeof value === "string" &&
  (ROOM_CARDS as readonly string[]).includes(value);

/**
 * Lê o que foi guardado, venha como vier: um cartão que não existe mais sai, um repetido fica só na primeira vez e um
 * cartão novo (de uma versão mais nova) entra no fim da coluna de sempre dele.
 */
export function parsePlaces(text: string | null | undefined): RoomPlaces {
  if (!text) return DEFAULT_PLACES;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return DEFAULT_PLACES;
  }
  if (typeof raw !== "object" || raw === null) return DEFAULT_PLACES;
  const seen = new Set<RoomCardId>();
  const columns = Object.fromEntries(
    ROOM_PLACE_COLUMNS.map((column) => {
      const list = (raw as Record<string, unknown>)[column];
      const cards = (Array.isArray(list) ? list : [])
        .filter(isCard)
        .filter((card) => {
          if (seen.has(card)) return false;
          seen.add(card);
          return true;
        });
      return [column, cards];
    }),
  ) as Record<RoomPlaceColumn, RoomCardId[]>;
  for (const column of ROOM_PLACE_COLUMNS)
    for (const card of DEFAULT_PLACES[column])
      if (!seen.has(card)) columns[column].push(card);
  return columns;
}

/** Guarda só o que difere do de sempre: igual ao padrão, não guarda nada. */
export function serializePlaces(places: RoomPlaces): string | null {
  return isDefaultPlaces(places) ? null : JSON.stringify(places);
}

export function isDefaultPlaces(places: RoomPlaces): boolean {
  return ROOM_PLACE_COLUMNS.every(
    (column) =>
      places[column].length === DEFAULT_PLACES[column].length &&
      places[column].every((card, at) => DEFAULT_PLACES[column][at] === card),
  );
}

export function columnOf(
  places: RoomPlaces,
  card: RoomCardId,
): RoomPlaceColumn {
  return (
    ROOM_PLACE_COLUMNS.find((column) => places[column].includes(card)) ?? "left"
  );
}

/**
 * Põe um cartão numa coluna, antes de outro (`before`) ou no fim dela. Soltar um cartão em cima dele mesmo não muda nada.
 */
export function placeCard(
  places: RoomPlaces,
  card: RoomCardId,
  column: RoomPlaceColumn,
  before?: RoomCardId,
): RoomPlaces {
  if (before === card) return places;
  const without = Object.fromEntries(
    ROOM_PLACE_COLUMNS.map((each) => [
      each,
      places[each].filter((one) => one !== card),
    ]),
  ) as Record<RoomPlaceColumn, RoomCardId[]>;
  const target = without[column];
  const at = before ? target.indexOf(before) : -1;
  if (at < 0) target.push(card);
  else target.splice(at, 0, card);
  return without;
}

export type PlaceKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

/**
 * Pelo teclado: para cima e para baixo troca de lugar com o vizinho que aparece; para os lados vai para a coluna ao
 * lado, no fim dela. `shown` diz quais cartões estão na tela (um escondido não conta como vizinho).
 */
export function stepCard(
  places: RoomPlaces,
  card: RoomCardId,
  key: PlaceKey,
  shown: readonly RoomCardId[] = ROOM_CARDS,
): RoomPlaces {
  const column = columnOf(places, card);
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const at =
      ROOM_PLACE_COLUMNS.indexOf(column) + (key === "ArrowLeft" ? -1 : 1);
    const next = ROOM_PLACE_COLUMNS[at];
    return next ? placeCard(places, card, next) : places;
  }
  const visible = places[column].filter(
    (each) => each === card || shown.includes(each),
  );
  const at = visible.indexOf(card);
  if (key === "ArrowUp") {
    const above = visible[at - 1];
    return above ? placeCard(places, card, column, above) : places;
  }
  const below = visible[at + 1];
  if (!below) return places;
  const after = visible[at + 2];
  // Depois do vizinho de baixo: antes do que vem depois dele, ou no fim da coluna.
  return after
    ? placeCard(places, card, column, after)
    : placeCard(places, card, column);
}
