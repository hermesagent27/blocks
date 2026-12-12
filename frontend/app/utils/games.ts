// app/utils/games.ts
import type { Shape } from "./shapes";

import { shapeKey } from "./shapes";

export type ShapeDef = { id: string; label: string; cells: Shape; tag?: string };

export const BOARD_SIZES = [6, 8, 10] as const;
export const DEFAULT_BOARD_SIZE = 8;
export const PIECE_COUNTS = [3, 2] as const;

export const GAMES = [
  { id: "triumph", label: "Triumph" },
  { id: "throne", label: "Throne" },
  { id: "wagr", label: "Wagr" },
] as const;
export type GameId = (typeof GAMES)[number]["id"];

function rect(h: number, w: number): Shape {
  return Array.from({ length: h * w }, (_, i) => [Math.floor(i / w), i % w] as [number, number]);
}

const mirror = (cells: Shape): Shape => cells.map(([r, c]) => [r, -c] as [number, number]);
const rotate = (cells: Shape): Shape => cells.map(([r, c]) => [c, -r] as [number, number]);

/** All distinct rotations/reflections of a shape. */
function variants(cells: Shape): Shape[] {
  const seen = new Map<string, Shape>();
  for (const base of [cells, mirror(cells)]) {
    let cur = base;
    for (let i = 0; i < 4; i++) {
      seen.set(shapeKey(cur), cur);
      cur = rotate(cur);
    }
  }
  return [...seen.values()];
}

function lCorner(size: number): Shape {
  return [
    ...Array.from({ length: size }, (_, r) => [r, 0] as [number, number]),
    ...Array.from({ length: size - 1 }, (_, c) => [size - 1, c + 1] as [number, number]),
  ];
}

function build(prefix: string, groups: Shape[][]): ShapeDef[] {
  return groups.flat().map((cells, i) => ({ id: `${prefix}-${i}`, label: `${prefix} ${i + 1}`, cells }));
}

const S_PIECE: Shape = [[0, 1], [0, 2], [1, 0], [1, 1]];

export const TRIUMPH_SHAPES: ShapeDef[] = build("triumph", [
  [rect(1, 1)],
  [rect(1, 2), rect(2, 1), rect(1, 3), rect(3, 1), rect(1, 4), rect(4, 1), rect(1, 5), rect(5, 1)],
  variants(lCorner(2)),
  variants(lCorner(3)),
  variants([[0, 0], [1, 0], [2, 0], [2, 1]]), // 4-tile L, 3x2
  [rect(2, 3), rect(3, 2), rect(3, 3)],
  variants(S_PIECE),
]);

// Throne and Wagr are placeholders until their shape sets are defined.
export const SHAPES_BY_GAME: Record<GameId, ShapeDef[]> = {
  triumph: TRIUMPH_SHAPES,
  throne: TRIUMPH_SHAPES,
  wagr: TRIUMPH_SHAPES,
};
