// app/utils/detect.ts
// OpenCV.js-free geometric helpers; the composable binds these to cv.

export type Point = { x: number; y: number };

export const BOARD_W = 8;
export const BOARD_H = 8;

/** Order four corners TL, TR, BR, BL from an arbitrary quad. */
export function orderCorners(points: Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p.y - q.y);
  const [t0, t1] = sorted.slice(0, 2).sort((p, q) => p.x - q.x);
  const [b0, b1] = sorted.slice(2).sort((p, q) => p.x - q.x);
  return [t0!, t1!, b1!, b0!];
}

/** Bilinear sample of a unit-square point back onto the quad. */
export function projectBoardPoint(corners: Point[], u: number, v: number): Point {
  const [a, b, c, d] = corners as [Point, Point, Point, Point];
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const dy3 = a.y - b.y + c.y - d.y;
  const denominator = dx1 * dy2 - dx2 * dy1;
  const g = denominator ? (dx3 * dy2 - dx2 * dy3) / denominator : 0;
  const h = denominator ? (dx1 * dy3 - dx3 * dy1) / denominator : 0;
  const scale = g * u + h * v + 1;
  return {
    x: ((b.x - a.x + g * b.x) * u + (d.x - a.x + h * d.x) * v + a.x) / scale,
    y: ((b.y - a.y + g * b.y) * u + (d.y - a.y + h * d.y) * v + a.y) / scale,
  };
}

/** Sample points (unit square) for the center of each board cell. */
export function cellCenters(): { u: number; v: number }[][] {
  return Array.from({ length: BOARD_H }, (_, r) =>
    Array.from({ length: BOARD_W }, (_, c) => ({ u: (c + 0.5) / BOARD_W, v: (r + 0.5) / BOARD_H })));
}

/** RGBA pixel stats at (x, y) over a radius-p patch. */
export function patchStats(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  radius: number,
): { r: number; g: number; b: number; s: number; v: number } {
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(y0 - radius)); y <= Math.min(Math.ceil(y0 + radius) - 1, height(data, width) - 1); y++) {
    for (let x = Math.max(0, Math.floor(x0 - radius)); x <= Math.min(Math.ceil(x0 + radius) - 1, width - 1); x++) {
      const i = (y * width + x) * 4;
      sr += data[i]!;
      sg += data[i + 1]!;
      sb += data[i + 2]!;
      n++;
    }
  }
  const r = sr / n;
  const g = sg / n;
  const b = sb / n;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const v = mx / 255;
  const s = mx ? (mx - mn) / mx : 0;
  return { r, g, b, s, v };
}
function height(data: Uint8ClampedArray, width: number): number {
  return data.length / 4 / width;
}

/**
 * Classify each cell as filled or empty. Empty cells run low saturation
 * (beige gray, dark navy) while placed pieces run saturated colors.
 * Threshold adapts to the board's own emptiest cells so any theme works.
 */
export function classifyCells(sat: number[][], val: number[][]): boolean[][] {
  const flatS = sat.flat().sort((a, b) => a - b);
  const emptyS = flatS.slice(0, 16); // lowest-saturation quartile is surely empty
  const base = emptyS.reduce((a, b) => a + b, 0) / emptyS.length;
  const threshold = Math.max(base + 0.18, 0.24);
  return sat.map(row => row.map((s, c) => {
    void val; // brightness unused so far; pieces and empty cells both span dark-to-light
    return s >= threshold || s - 0.07 >= med(row, c, sat);
  }));
}
function med(row: number[], c: number, sat: number[][]): number {
  // median of the row keeps a single dark-empty cell from skewing everything
  const s = [...row].sort((a, b) => a - b);
  void c;
  void sat;
  return s[Math.floor(s.length / 2)]!;
}

export type TrayPiece = { points: Point[]; size: number };

/**
 * Cluster tray-piece blobs by connected components in a downscaled binary
 * mask. Each piece is a set of cell blobs; grouping is by proximity.
 */
export function groupTray(mask: boolean[][], w: number, h: number): TrayPiece[] {
  const seen = new Uint8Array(w * h);
  const pieces: TrayPiece[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[Math.floor(start / w)]![start % w] || seen[start])
      continue;
    const queue = [start];
    seen[start] = 1;
    const cells: Point[] = [];
    while (queue.length) {
      const i = queue.pop()!;
      const y = Math.floor(i / w);
      const x = i % w;
      cells.push({ x, y });
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h)
          continue;
        const ni = ny * w + nx;
        if (!seen[ni] && mask[ny]![nx]) {
          seen[ni] = 1;
          queue.push(ni);
        }
      }
    }
    pieces.push({ points: cells, size: cells.length });
  }
  return pieces.filter(p => p.size >= 3);
}

export type Box = { x: number; y: number; w: number; h: number };

/**
 * Snap a tray blob to a cell grid: sample the binary mask at each cell center
 * inside `box` and return the filled cells as a normalized shape.
 */
export function maskToShape(mask: Uint8Array, width: number, box: Box, cell: number): [number, number][] {
  const cols = Math.max(1, Math.round(box.w / cell));
  const rows = Math.max(1, Math.round(box.h / cell));
  const cw = box.w / cols;
  const ch = box.h / rows;
  const cells: [number, number][] = [];
  // Vote over the central half of each cell so one noisy pixel can't flip it.
  const hx = Math.max(1, Math.floor(cw / 4));
  const hy = Math.max(1, Math.floor(ch / 4));
  const height = mask.length / width;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = Math.floor(box.x + (c + 0.5) * cw);
      const cy = Math.floor(box.y + (r + 0.5) * ch);
      let on = 0;
      let total = 0;
      for (let y = Math.max(0, cy - hy); y <= Math.min(height - 1, cy + hy); y++) {
        for (let x = Math.max(0, cx - hx); x <= Math.min(width - 1, cx + hx); x++) {
          total++;
          if (mask[y * width + x])
            on++;
        }
      }
      if (total && on / total >= 0.5)
        cells.push([r, c]);
    }
  }
  return cells;
}

/**
 * Largest cell size for which every box side is a whole number (1-5) of
 * cells. Tray cells are all one size, so this recovers it even when no piece
 * is a single cell thick.
 */
export function estimateCell(boxes: Box[], tolerance = 0.12, maxCells = 5): number {
  const dims = boxes.flatMap(b => [b.w, b.h]);
  const candidates = dims.flatMap(d => Array.from({ length: maxCells }, (_, i) => d / (i + 1)));
  const fits = (c: number) => dims.every((d) => {
    const n = Math.round(d / c);
    return n >= 1 && n <= maxCells && Math.abs(d - n * c) <= tolerance * c;
  });
  const ok = candidates.filter(fits);
  return ok.length ? Math.max(...ok) : Math.min(...dims);
}
