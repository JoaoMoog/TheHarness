import { GripHorizontal } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useState,
} from "react";
import type { KeyboardEvent, ReactNode } from "react";
import {
  columnOf,
  parsePlaces,
  placeCard,
  serializePlaces,
  stepCard,
} from "@shared/domain/control/room-places";
import type {
  PlaceKey,
  RoomCardId,
  RoomPlaceColumn,
  RoomPlaces,
} from "@shared/domain/control/room-places";
import { cx } from "@/components/kit";
import { forgetRemembered, useRememberedText } from "@/lib/remembered";
import { t } from "@/textos";

/**
 * Mover os cartões da Sala (0.117.0, pedido do João: "o usuário conseguir mover os cards, não só aumentar e
 * diminuir"). A alça no alto de cada cartão arrasta para outro lugar, na mesma coluna ou em outra; com ela focada, as
 * setas fazem o mesmo. O lugar fica lembrado; "Voltar ao de sempre" em "O que eu vejo" devolve tudo.
 */

const PLACES_KEY = "sala-lugar";
const DRAG_TYPE = "application/x-maestro-card";

export function useRoomPlaces(): [RoomPlaces, (next: RoomPlaces) => void] {
  const [text, setText] = useRememberedText(PLACES_KEY);
  const places = useMemo(() => parsePlaces(text || null), [text]);
  const change = useCallback(
    (next: RoomPlaces) => setText(serializePlaces(next) ?? ""),
    [setText],
  );
  return [places, change];
}

/** Todos os cartões voltam ao lugar de sempre. */
export function resetRoomPlaces(): void {
  forgetRemembered(PLACES_KEY);
}

interface Target {
  column: RoomPlaceColumn;
  before?: RoomCardId;
}

interface MoveContext {
  places: RoomPlaces;
  shown: readonly RoomCardId[];
  dragging: RoomCardId | null;
  target: Target | null;
  start: (card: RoomCardId) => void;
  over: (target: Target | null) => void;
  drop: (card: RoomCardId, target: Target) => void;
  step: (card: RoomCardId, key: PlaceKey) => void;
  end: () => void;
}

const Move = createContext<MoveContext | null>(null);

/** Quem guarda os lugares e o arrasto em andamento: envolve as colunas da Sala. */
export function RoomPlacesProvider({
  places,
  change,
  shown,
  children,
}: {
  places: RoomPlaces;
  change: (next: RoomPlaces) => void;
  shown: readonly RoomCardId[];
  children: ReactNode;
}): ReactNode {
  const [said, say] = useState("");
  const [dragging, setDragging] = useState<RoomCardId | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const m = t.organize.room.move;
  const tell = useCallback(
    (card: RoomCardId, next: RoomPlaces) => {
      const column = columnOf(next, card);
      const visible = next[column].filter(
        (each) => each === card || shown.includes(each),
      );
      say(
        m.moved(
          m.names[card],
          m.columns[column],
          visible.indexOf(card) + 1,
          visible.length,
        ),
      );
    },
    [m, shown],
  );
  const value = useMemo<MoveContext>(
    () => ({
      places,
      shown,
      dragging,
      target,
      start: (card) => setDragging(card),
      over: (next) =>
        setTarget((current) =>
          current?.column === next?.column && current?.before === next?.before
            ? current
            : next,
        ),
      drop: (card, where) => {
        const next = placeCard(places, card, where.column, where.before);
        setDragging(null);
        setTarget(null);
        if (serializePlaces(next) === serializePlaces(places)) return;
        change(next);
        tell(card, next);
      },
      step: (card, key) => {
        const next = stepCard(places, card, key, shown);
        if (next === places) return;
        change(next);
        tell(card, next);
      },
      end: () => {
        setDragging(null);
        setTarget(null);
      },
    }),
    [places, shown, dragging, target, change, tell],
  );
  return (
    <Move.Provider value={value}>
      {children}
      {/* Para o leitor de tela: onde o cartão foi parar. */}
      <span aria-live="polite" data-move-said className="sr-only">
        {said}
      </span>
    </Move.Provider>
  );
}

/** Onde cai o cartão: antes do primeiro cartão da coluna cuja metade está abaixo do ponteiro, ou no fim. */
function targetAt(
  columnEl: HTMLElement,
  column: RoomPlaceColumn,
  y: number,
): Target {
  const cards = Array.from(
    columnEl.querySelectorAll<HTMLElement>("[data-movable]"),
  ).filter((el) => el.closest("[data-place-column]") === columnEl);
  for (const el of cards) {
    const rect = el.getBoundingClientRect();
    if (y < rect.top + rect.height / 2)
      return { column, before: el.dataset.movable as RoomCardId };
  }
  return { column };
}

/**
 * Uma coluna onde se pode soltar um cartão: entre dois cartões, ele cai ali; no espaço vazio, no fim.
 */
export function PlaceColumn({
  column,
  children,
  className,
  ...rest
}: {
  column: RoomPlaceColumn;
  children: ReactNode;
  className?: string;
} & Record<`data-${string}`, unknown>): ReactNode {
  const move = useContext(Move);
  const active = move?.dragging != null;
  const endHere =
    active &&
    move?.target?.column === column &&
    move.target.before === undefined;
  const empty =
    active &&
    !move?.places[column].some(
      (card) => move.shown.includes(card) && card !== move.dragging,
    );
  return (
    <div
      {...rest}
      data-place-column={column}
      data-drop-end={endHere || undefined}
      onDragOver={(event) => {
        if (!move?.dragging) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        move.over(targetAt(event.currentTarget, column, event.clientY));
      }}
      onDrop={(event) => {
        if (!move?.dragging) return;
        event.preventDefault();
        move.drop(
          move.dragging,
          targetAt(event.currentTarget, column, event.clientY),
        );
      }}
      className={cx(
        className,
        active && "min-h-24",
        endHere &&
          "rounded-xl outline-2 outline-dashed outline-primary/60 -outline-offset-2",
      )}
    >
      {children}
      {empty ? (
        <p className="grid min-h-20 place-items-center rounded-xl border border-dashed border-border-strong text-sm text-muted-foreground">
          {t.organize.room.move.dropHere}
        </p>
      ) : null}
    </div>
  );
}

/** Um cartão que se move: a alça no alto, no meio, e a linha que mostra onde ele vai cair. */
export function MovableCard({
  card,
  children,
}: {
  card: RoomCardId;
  children: ReactNode;
}): ReactNode {
  const move = useContext(Move);
  const keysId = useId();
  const m = t.organize.room.move;
  if (!move) return children;
  const column = columnOf(move.places, card);
  const dragging = move.dragging === card;
  const list = move.places[column];
  // A linha só aparece onde o cartão mudaria de lugar: logo depois dele mesmo, nada muda.
  const noOp =
    move.dragging !== null && list[list.indexOf(card) - 1] === move.dragging;
  const before =
    move.dragging &&
    move.dragging !== card &&
    !noOp &&
    move.target?.column === column &&
    move.target.before === card;
  const name = m.names[card];
  const onKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (
      !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
    )
      return;
    event.preventDefault();
    move.step(card, event.key as PlaceKey);
    // O cartão muda de lugar na tela: a alça dele continua com o foco.
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(`[data-move-grip="${card}"]`)
        ?.focus(),
    );
  };
  return (
    <div
      data-movable={card}
      data-dragging={dragging || undefined}
      data-drop-before={before || undefined}
      className={cx(
        "group/move relative min-w-0",
        dragging && "opacity-40",
        before &&
          "before:absolute before:inset-x-2 before:-top-2.5 before:z-30 before:h-1 before:rounded-full before:bg-primary",
      )}
    >
      <button
        type="button"
        draggable
        data-move-grip={card}
        aria-label={m.handle(name)}
        aria-describedby={keysId}
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
        title={m.hint}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(DRAG_TYPE, card);
          event.dataTransfer.setData("text/plain", name);
          const box = event.currentTarget.parentElement;
          if (box)
            event.dataTransfer.setDragImage(
              box,
              event.nativeEvent.offsetX + box.clientWidth / 2 - 20,
              12,
            );
          move.start(card);
        }}
        onDragEnd={() => move.end()}
        onKeyDown={onKey}
        className={cx(
          "absolute -top-3 left-1/2 z-30 grid h-6 w-10 -translate-x-1/2 cursor-grab place-items-center rounded-md border border-border bg-card text-muted-foreground shadow-xs transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing",
          dragging
            ? "opacity-100"
            : "opacity-0 group-hover/move:opacity-100 pointer-coarse:opacity-70",
        )}
      >
        <GripHorizontal aria-hidden className="size-4" />
      </button>
      <span id={keysId} hidden>
        {m.keys}
      </span>
      {children}
    </div>
  );
}
