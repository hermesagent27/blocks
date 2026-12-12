// app/utils/solver.ts
import type { Shape } from "./shapes";

import { cellBit, shapeDims } from "./shapes";

// Test harness note: node --experimental-strip-types resolves extensionless
// imports against tsconfig paths; app/utils shapes + solver live in the same
// dir so relative resolution works without allowImportingTsExtensions.

export const BOARD_SIZE = 8;
const ROW_MASK
  = (1n << BigInt(BOARD_SIZE)) - 1n; // low 8 bits

export type Placement = {
  piece: number;
  mask: bigint;
  anchors: [number, number];
};

export type Move = { piece: number; r: number; c: number; mask: bigint };

/** All legal placements of each piece on `board` (bigint occupancy, 64 bits). */
export function legalPlacements(board: bigint, pieces: Shape[]): Placement[][] {
  return pieces.map((shape, piece) => {
    const { w, h } = shapeDims(shape);
    const out: Placement[] = [];
    for (let r = 0; r + h <= BOARD_SIZE; r++) {
      for (let c = 0; c + w <= BOARD_SIZE; c++) {
        let mask = 0n;
        for (const [dr, dc] of shape) mask |= cellBit(r + dr, c + dc);
        if ((board & mask) === 0n)
          out.push({ piece, mask, anchors: [r, c] });
      }
    }
    return out;
  });
}

/** Resolve full-row/full-column clears. Returns the board after clearing. */
export function resolveClears(board: bigint): bigint {
  let clear = 0n;
  for (let r = 0; r < BOARD_SIZE; r++) {
    const rowBits = ((board >> BigInt(r * BOARD_SIZE)) & ROW_MASK) as bigint;
    if (rowBits === ROW_MASK) {
      for (let c = 0; c < BOARD_SIZE; c++) clear |= cellBit(r, c);
    }
  }
  for (let c = 0; c < BOARD_SIZE; c++) {
    let full = true;
    for (let r = 0; r < BOARD_SIZE; r++) {
      if (((board >> BigInt(r * BOARD_SIZE + c)) & 1n) === 0n) {
        full = false;
        break;
      }
    }
    if (full) {
      for (let r = 0; r < BOARD_SIZE; r++) clear |= cellBit(r, c);
    }
  }
  return clear ? (board & ~clear) : board;
}

function popcount(b: bigint): number {
  let n = 0;
  while (b) {
    n += Number(b & 1n);
    b >>= 1n;
  }
  return n;
}

type Node = { board: bigint; moves: Move[]; score: number };

/**
 * Pick an order to play `pieces` on `board` maximising line clears.
 * Beam search (width 64) over piece placements. Prefers moves that clear
 * lines immediately, then leaves space for the remaining pieces.
 */
export function planOrder(board: bigint, pieces: Shape[]): Move[] | null {
  if (!pieces.length)
    return [];
  let frontier: Node[] = [{ board, moves: [], score: 0 }];
  const WIDTH = 64;
  for (let depth = 0; depth < pieces.length; depth++) {
    const next: Node[] = [];
    for (const node of frontier) {
      const remaining = pieces.filter((_, i) => !node.moves.some(m => m.piece === i));
      for (let i = 0; i < remaining.length; i++) {
        const piece = pieces.indexOf(remaining[i]!);
        const { w, h } = shapeDims(remaining[i]!);
        for (let r = 0; r + h <= BOARD_SIZE; r++) {
          for (let c = 0; c + w <= BOARD_SIZE; c++) {
            let mask = 0n;
            for (const [dr, dc] of remaining[i]!) mask |= cellBit(r + dr, c + dc);
            if ((node.board & mask) !== 0n)
              continue;
            const placed = node.board | mask;
            const after = resolveClears(placed);
            const clears = popcount(placed) - popcount(after);
            // Tiny bias toward the bottom rows, weighted so lower shapes are played first
            const bottomBias = (r + h - 1) * (pieces.length - depth) * 0.01;
            const score = node.score + clears * 100 + (64 - popcount(after)) + bottomBias;
            next.push({
              board: after,
              moves: [...node.moves, { piece, r, c, mask }],
              score,
            });
          }
        }
      }
    }
    if (!next.length)
      return null;
    next.sort((a, b) => b.score - a.score);
    frontier = next.slice(0, WIDTH);
  }
  return frontier[0]!.moves;
}

/** Which cells of the recommended move should be highlighted on screen. */
export function moveCells(move: Move): [number, number][] {
  const out: [number, number][] = [];
  for (let bit = 0n; bit < 64n; bit++) {
    if ((move.mask >> bit) & 1n)
      out.push([Number(bit / 8n), Number(bit % 8n)]);
  }
  return out;
}
