// app/composables/useVision.ts
import type { Shape } from "~/utils/shapes";

import { detectTrayPieces } from "~/utils/trayScan";
import { voteReadings } from "~/utils/vote";

export type TrayScan = { pieceShapes: Shape[]; pieceColors: string[] };

let cvReady: Promise<any> | null = null;

async function loadCv(): Promise<any> {
  // Bundled with the app so it works offline and doesn't depend on a CDN URL.
  cvReady ??= (async () => {
    const mod: any = await import("@techstark/opencv-js");
    let cv: any = mod.default ?? mod;
    if (cv?.then)
      cv = await cv;
    if (cv?.default?.then)
      cv = await cv.default();
    if (cv?.then)
      cv = await cv;
    if (!cv?.imread)
      throw new Error("OpenCV failed to load");
    return cv;
  })();
  return cvReady;
}

export function useVision() {
  const error = ref<string | null>(null);

  async function warmup() {
    try {
      await loadCv();
    }
    catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
    }
  }

  async function scan(source: HTMLCanvasElement): Promise<TrayScan> {
    const cv = await loadCv();
    const scale = Math.min(1, 1200 / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
    const src = cv.imread(canvas);
    try {
      const pieces = detectTrayPieces(cv, src);
      return { pieceShapes: pieces.map(p => p.shape), pieceColors: pieces.map(p => p.color) };
    }
    finally {
      src.delete();
    }
  }

  /** Scan several frames and keep the most common reading (ties go to the most pieces). */
  async function scanVoted(frames: HTMLCanvasElement[]): Promise<TrayScan> {
    const results: TrayScan[] = [];
    for (const f of frames) results.push(await scan(f));
    return voteReadings(results);
  }

  return { warmup, scan, scanVoted, error };
}
