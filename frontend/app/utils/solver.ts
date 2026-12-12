// app/utils/solver.ts
import type { Shape } from "./shapes";

import { cellBit, shapeDims } from "./shapes";

// Test harness note: node --experimental-strip-types resolves extensionless
// imports against tsconfig paths; app/utils shapes + solver live in the same
// dir so relative resolution works without allowImportingTsExtensions.

export const BOARD_SIZE = 8;

export type Placement = {
  piece: number;
  mask: bigint;
  anchors: [number, number];
};

export type Move = { piece: number; r: number; c: number; mask: bigint };

/** All legal placements of each piece on `board` (bigint occupancy, 64 bits). */
export function legalPlacements(board: bigint, pieces: Shape[], n = BOARD_SIZE): Placement[][] {
  return pieces.map((shape, piece) => {
    const { w, h } = shapeDims(shape);
    const out: Placement[] = [];
    for (let r = 0; r + h <= n; r++) {
      for (let c = 0; c + w <= n; c++) {
        let mask = 0n;
        for (const [dr, dc] of shape) mask |= cellBit(r + dr, c + dc, n);
        if ((board & mask) === 0n)
          out.push({ piece, mask, anchors: [r, c] });
      }
    }
    return out;
  });
}

/** Mask of every cell in a full row or column. */
export function clearMask(board: bigint, n = BOARD_SIZE): bigint {
  const rowMask = (1n << BigInt(n)) - 1n;
  let clear = 0n;
  for (let r = 0; r < n; r++) {
    if (((board >> BigInt(r * n)) & rowMask) === rowMask) {
      for (let c = 0; c < n; c++) clear |= cellBit(r, c, n);
    }
  }
  for (let c = 0; c < n; c++) {
    let full = true;
    for (let r = 0; r < n; r++) {
      if (((board >> BigInt(r * n + c)) & 1n) === 0n) {
        full = false;
        break;
      }
    }
    if (full) {
      for (let r = 0; r < n; r++) clear |= cellBit(r, c, n);
    }
  }
  return clear;
}

/** Resolve full-row/full-column clears. Returns the board after clearing. */
export function resolveClears(board: bigint, n = BOARD_SIZE): bigint {
  const clear = clearMask(board, n);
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

type Node = { board: bigint; moves: Move[]; bonus: number; score: number };

export type PlanOptions = {
  /**
   * Streak-lookahead bias: penalize placements that add cells to rows/columns
   * already at least this full (of n) without completing them, so future
   * line-clears stay reachable and the player's streak stays alive.
   * Pass 0 (default) to disable. Typical value: Math.ceil(n * 5 / 8).
   */
  preserveThreshold?: number;
  /** Weight multiplier for the preserve penalty. Default 3. */
  preserveWeight?: number;
}

/**
 * Heuristic quality of a board (higher is better). Favors one large contiguous
 * free region, few tiny pockets, a short free/occupied boundary (pieces hug
 * walls and each other), and rows/columns that are close to completion.
 */
export function evaluateBoard(board: bigint, n = BOARD_SIZE): number {
  const free: boolean[] = [];
  for (let i = 0; i < n * n; i++) free.push(((board >> BigInt(i)) & 1n) === 0n);
  const seen: boolean[] = Array.from({ length: n * n }, () => false);
  let largest = 0;
  let score = 0;
  let boundary = 0;
  for (let i = 0; i < n * n; i++) {
    if (!free[i])
      continue;
    const r = Math.floor(i / n);
    const c = i % n;
    if (r + 1 < n && !free[i + n])
      boundary++;
    if (c + 1 < n && !free[i + 1])
      boundary++;
    if (r > 0 && !free[i - n])
      boundary++;
    if (c > 0 && !free[i - 1])
      boundary++;
    if (seen[i])
      continue;
    let size = 0;
    const stack = [i];
    seen[i] = true;
    while (stack.length) {
      const cur = stack.pop()!;
      size++;
      const cr = Math.floor(cur / n);
      const cc = cur % n;
      const nbrs = [
        cr > 0 ? cur - n : -1,
        cr + 1 < n ? cur + n : -1,
        cc > 0 ? cur - 1 : -1,
        cc + 1 < n ? cur + 1 : -1,
      ];
      for (const nb of nbrs) {
        if (nb >= 0 && free[nb] && !seen[nb]) {
          seen[nb] = true;
          stack.push(nb);
        }
      }
    }
    largest = Math.max(largest, size);
    score -= 4;
    if (size < 4)
      score -= (4 - size) * 6;
  }
  score += largest * 1.5 - boundary * 1.2;
  for (let k = 0; k < n; k++) {
    let rowOcc = 0;
    let colOcc = 0;
    for (let j = 0; j < n; j++) {
      if (!free[k * n + j])
        rowOcc++;
      if (!free[j * n + k])
        colOcc++;
    }
    score += (rowOcc * rowOcc + colOcc * colOcc) * 0.1;
  }
  return score;
}

/**
 * Count rows/columns of `board` with occupancy >= threshold.
 * Used by the streak lookahead: placements that grow this count without
 * clearing are "altering the board" toward clutter, making the next clear harder.
 */
export function nearLineCount(board: bigint, threshold: number, n = BOARD_SIZE): number {
  if (threshold <= 0)
    return 0;
  let count = 0;
  const rowMask = (1n << BigInt(n)) - 1n;
  for (let r = 0; r < n; r++) {
    if (popcount((board >> BigInt(r * n)) & rowMask) >= threshold)
      count++;
  }
  for (let c = 0; c < n; c++) {
    let occ = 0;
    for (let r = 0; r < n; r++) {
      if (((board >> BigInt(r * n + c)) & 1n) !== 0n)
        occ++;
    }
    if (occ >= threshold)
      count++;
  }
  return count;
}

/**
 * Pick an order to play `pieces` on `board` maximising line clears.
 * Beam search (width 64) over piece placements. Prefers moves that clear
 * lines, then boards that keep free space contiguous (see evaluateBoard).
 *
 * When `opts.preserveThreshold > 0` (streak alive), placements that clear
 * nothing get an extra penalty per near-complete row/column they touch —
 * placements that grow near-line occupancy without finishing a line make the
 * next clear harder to reach, so the solver avoids them to keep a streak alive.
 */
export function planOrder(board: bigint, pieces: Shape[], n = BOARD_SIZE, opts: PlanOptions = {}): Move[] | null {
  if (!pieces.length)
    return [];
  const threshold = opts.preserveThreshold ?? 0;
  const preserveWeight = opts.preserveWeight ?? 3;
  let frontier: Node[] = [{ board, moves: [], bonus: 0, score: 0 }];
  const WIDTH = 64;
  for (let depth = 0; depth < pieces.length; depth++) {
    const next: Node[] = [];
    for (const node of frontier) {
      const remaining = pieces.filter((_, i) => !node.moves.some(m => m.piece === i));
      for (let i = 0; i < remaining.length; i++) {
        const piece = pieces.indexOf(remaining[i]!);
        const { w, h } = shapeDims(remaining[i]!);
        for (let r = 0; r + h <= n; r++) {
          for (let c = 0; c + w <= n; c++) {
            let mask = 0n;
            for (const [dr, dc] of remaining[i]!) mask |= cellBit(r + dr, c + dc, n);
            if ((node.board & mask) !== 0n)
              continue;
            const placed = node.board | mask;
            const after = resolveClears(placed, n);
            const clears = popcount(placed) - popcount(after);
            const bonus = node.bonus + clears * 100;
            // Streak lookahead: a placement that clears nothing but leaves the
            // board with more nearly-full rows/columns has "altered the board"
            // against the streak. Penalize those boards so the beam prefers
            // placements that keep near-complete lines untouched, preserving
            // the chance of a clear on the next deal.
            const preservePenalty = threshold > 0 && clears === 0
              ? nearLineCount(after, threshold, n) * preserveWeight
              : 0;
            // Tiny tie-break toward the top-left so equal placements are deterministic
            const score = bonus + evaluateBoard(after, n) - preservePenalty - (r + c) * 0.001;
            next.push({
              board: after,
              moves: [...node.moves, { piece, r, c, mask }],
              bonus,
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
export function moveCells(move: Move, n = BOARD_SIZE): [number, number][] {
  const out: [number, number][] = [];
  const size = BigInt(n);
  for (let bit = 0n; bit < size * size; bit++) {
    if ((move.mask >> bit) & 1n)
      out.push([Number(bit / size), Number(bit % size)]);
  }
  return out;
}
