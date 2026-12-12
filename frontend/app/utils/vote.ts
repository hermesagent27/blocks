// app/utils/vote.ts
import type { Shape } from "./shapes";

export type Reading = { pieceShapes: Shape[]; pieceColors: string[] };

/**
 * Pick the most common non-empty reading by shape; ties go to the reading with
 * more pieces. Returns the median-positioned member of the winning group.
 */
export function voteReadings(readings: Reading[]): Reading {
  const groups = new Map<string, Reading[]>();
  for (const r of readings) {
    if (!r.pieceShapes.length)
      continue;
    const k = JSON.stringify(r.pieceShapes);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const best = [...groups.values()].sort(
    (a, b) => b.length - a.length || b[0]!.pieceShapes.length - a[0]!.pieceShapes.length,
  )[0];
  return best?.[Math.floor(best.length / 2)] ?? { pieceShapes: [], pieceColors: [] };
}
