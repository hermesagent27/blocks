// Run: npm run test:vote
import assert from "node:assert/strict";
import { test } from "node:test";

import { voteReadings } from "../app/utils/vote.ts";

const r = (shapes: [number, number][][], color = "#fff") => ({ pieceShapes: shapes, pieceColors: shapes.map(() => color) });
const one: [number, number][][] = [[[0, 0]]];
const two: [number, number][][] = [[[0, 0], [0, 1]]];

test("most common reading wins", () => {
  assert.deepEqual(voteReadings([r(one), r(two), r(two), r(one), r(two)]).pieceShapes, two);
});

test("empty readings are ignored", () => {
  assert.deepEqual(voteReadings([r([]), r(one), r([])]).pieceShapes, one);
});

test("all empty yields empty reading", () => {
  assert.deepEqual(voteReadings([r([]), r([])]).pieceShapes, []);
});

test("tie prefers more pieces", () => {
  const more: [number, number][][] = [[[0, 0]], [[0, 0]]];
  assert.deepEqual(voteReadings([r(one), r(more)]).pieceShapes, more);
});
