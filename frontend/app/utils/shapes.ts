// app/utils/shapes.ts
export type Shape = [number, number][];
export type BoardMask = bigint;

const N = 8;

export function cellBit(r: number, c: number): bigint {
  return 1n << BigInt(r * N + c);
}

export function normalize(cells: Shape): Shape {
  const minR = Math.min(...cells.map(([r]) => r));
  const minC = Math.min(...cells.map(([, c]) => c));
  return cells
    .map(([r, c]) => [r - minR, c - minC] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

export function shapeKey(cells: Shape): string {
  return normalize(cells).map(([r, c]) => `${r},${c}`).join(";");
}

export function shapeDims(cells: Shape): { w: number; h: number } {
  return {
    w: Math.max(...cells.map(([, c]) => c)) + 1,
    h: Math.max(...cells.map(([r]) => r)) + 1,
  };
}
