import assert from "node:assert/strict";
// scripts/test-solver.mts — node --experimental-strip-types --test scripts/test-solver.mts
import { test } from "node:test";

import { cellBit, shapeKey } from "../app/utils/shapes.ts";
import { BOARD_SIZE, legalPlacements, moveCells, planOrder, resolveClears } from "../app/utils/solver.ts";

const I3 = [[0, 0], [1, 0], [2, 0]] as [number, number][];
const L3 = [[0, 0], [1, 0], [1, 1]] as [number, number][];
const SQ2 = [[0, 0], [0, 1], [1, 0], [1, 1]] as [number, number][];

function boardWith(cells: [number, number][]) {
  let b = 0n;
  for (const [r, c] of cells) b |= cellBit(r, c);
  return b;
}

test("resolveClears empties a full row", () => {
  const full = Array.from({ length: 8 }, (_, c): [number, number] => [3, c]);
  const b = boardWith([...full, [0, 0]]);
  const after = resolveClears(b);
  for (const c of [0, 1, 2, 3, 4, 5, 6, 7]) assert.equal(after & cellBit(3, c), 0n);
  assert.notEqual(after & cellBit(0, 0), 0n);
});

test("resolveClears empties a full column", () => {
  const full = Array.from({ length: 8 }, (_, r): [number, number] => [r, 2]);
  const after = resolveClears(boardWith(full));
  assert.equal(after, 0n);
});

test("legalPlacements respects collisions", () => {
  const b = boardWith([[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6]]);
  const p = legalPlacements(b, [I3])[0]!;
  // vertical I3 in col 7 fits at rows 0..5 (6 spots); other columns blocked at row0
  assert.ok(p.length > 0);
  for (const pl of p) assert.equal(b & pl.mask, 0n);
});

test("planOrder picks the move that clears a line first", () => {
  // Row 0 has one hole at (0,7); piece 0 is a 1x1 square to fill it, piece 1 is SQ2 filler.
  const b = boardWith(Array.from({ length: 7 }, (_, c): [number, number] => [0, c]));
  const one = [[0, 0]] as [number, number][];
  const order = planOrder(b, [one, SQ2]);
  assert.ok(order);
  assert.equal(order![0]!.piece, 0);
  assert.deepEqual(order![0]!.anchors ? null : order![0], order![0]);
  assert.equal(order![0]!.r, 0);
  assert.equal(order![0]!.c, 7);
});

test("planOrder returns null when nothing fits", () => {
  const full = boardWith(Array.from({ length: 64 }, (_, i): [number, number] => [Math.floor(i / 8), i % 8]));
  assert.equal(planOrder(full, [SQ2]), null);
});

test("moveCells expands the mask", () => {
  assert.deepEqual(moveCells({ piece: 0, r: 0, c: 0, mask: cellBit(0, 0) | cellBit(2, 3) }), [[0, 0], [2, 3]]);
});

test("shapeKey normalizes translation", () => {
  assert.equal(shapeKey(L3), shapeKey([[5, 5], [6, 5], [6, 6]] as [number, number][]));
});

test("board size is 8", () => assert.equal(BOARD_SIZE, 8));

test("maskToShape snaps a blob to its cell grid", async () => {
  const { maskToShape } = await import("../app/utils/detect.ts");
  // L piece: 2x2 cells of 10px with the top-right cell empty, offset (5,5) in a 40x40 mask.
  const w = 40;
  const mask = new Uint8Array(w * w);
  const fill = (x0: number, y0: number) => {
    for (let y = y0; y < y0 + 10; y++) {
      for (let x = x0; x < x0 + 10; x++) mask[y * w + x] = 1;
    }
  };
  fill(5, 5);
  fill(5, 15);
  fill(15, 15);
  const cells = maskToShape(mask, w, { x: 5, y: 5, w: 20, h: 20 }, 10);
  assert.equal(shapeKey(cells), shapeKey(L3));
});

test("estimateCell finds the cell size when no piece is one cell thick", async () => {
  const { estimateCell } = await import("../app/utils/detect.ts");
  const boxes = [{ x: 0, y: 0, w: 80, h: 80 }, { x: 0, y: 0, w: 52, h: 53 }, { x: 0, y: 0, w: 80, h: 80 }];
  assert.ok(Math.abs(estimateCell(boxes) - 26.5) < 1);
});

test("clears respect board size", () => {
  const row = Array.from({ length: 6 }, (_, c): [number, number] => [2, c]);
  let b = 0n;
  for (const [r, c] of row) b |= cellBit(r, c, 6);
  assert.equal(resolveClears(b, 6), 0n);
});

test("triumph shape library", async () => {
  const { TRIUMPH_SHAPES } = await import("../app/utils/games.ts");
  assert.equal(TRIUMPH_SHAPES.length, 1 + 8 + 4 + 4 + 8 + 3 + 4);
  assert.equal(new Set(TRIUMPH_SHAPES.map(s => shapeKey(s.cells))).size, TRIUMPH_SHAPES.length);
});
