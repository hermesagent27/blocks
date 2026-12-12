// app/composables/useVision.ts
import type { Box, Point } from "~/utils/detect";
import type { Shape } from "~/utils/shapes";
import { maskToShape, orderCorners } from "~/utils/detect";
import { normalize } from "~/utils/shapes";

export type BoardScan = {
  corners: Point[];
  pieceShapes: Shape[];
};

let cvReady: Promise<any> | null = null;

async function loadCv(): Promise<any> {
  // Bundled with the app so it works offline and doesn't depend on a CDN URL.
  cvReady ??= (async () => {
    const mod: any = await import("@techstark/opencv-js");
    let cv: any = mod.default ?? mod;
    if (cv?.then) cv = await cv;
    if (cv?.default?.then) cv = await cv.default();
    if (cv?.then) cv = await cv;
    if (!cv?.imread) throw new Error("OpenCV failed to load");
    return cv;
  })();
  return cvReady;
}

export function useVision() {
  const error = ref<string | null>(null);

  async function warmup() {
    try { await loadCv(); }
    catch (e) { error.value = e instanceof Error ? e.message : String(e); }
  }

  async function scan(source: HTMLCanvasElement): Promise<BoardScan | null> {
    const cv = await loadCv();
    const scale = Math.min(1, 1200 / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    const src = cv.imread(canvas);
    const gray = new cv.Mat(); const blur = new cv.Mat(); const edges = new cv.Mat();
    const contours = new cv.MatVector(); const hierarchy = new cv.Mat();
    try {
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
      cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
      // The board grid lines are the largest 4-point contour in any theme.
      cv.adaptiveThreshold(blur, edges, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 11, 2);
      cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      let best: Point[] | null = null; let bestArea = 0;
      const minArea = canvas.width * canvas.height * 0.02;
      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i);
        const approx = new cv.Mat();
        try {
          const area = cv.contourArea(contour);
          if (area < minArea) continue;
          cv.approxPolyDP(contour, approx, 0.02 * cv.arcLength(contour, true), true);
          if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
          const pts: Point[] = [];
          for (let r = 0; r < 4; r++) pts.push({ x: approx.data32S[r * 2]!, y: approx.data32S[r * 2 + 1]! });
          const corners = orderCorners(pts);
          // square-ish gate
          const [a, b, c, d] = corners;
          const w1 = Math.hypot(b.x - a.x, b.y - a.y);
          const w2 = Math.hypot(c.x - d.x, c.y - d.y);
          const h1 = Math.hypot(d.x - a.x, d.y - a.y);
          const h2 = Math.hypot(c.x - b.x, c.y - b.y);
          const arW = Math.max(w1, w2) / Math.min(w1, w2);
          const arH = Math.max(h1, h2) / Math.min(h1, h2);
          if (arW > 1.6 || arH > 1.6) continue;
          if (area > bestArea) { bestArea = area; best = corners; }
        }
        finally { contour.delete(); approx.delete(); }
      }
      if (!best) return null;

      // Board corners only locate the tray (below the board) and give a cell-size cap.
      const boardBottom = Math.round(Math.max(best[2]!.y, best[3]!.y));
      const boardCell = Math.hypot(best[1]!.x - best[0]!.x, best[1]!.y - best[0]!.y) / 8;
      if (boardBottom >= src.rows - 4) return { corners: best, pieceShapes: [] };

      const hsv = new cv.Mat(); const mask = new cv.Mat(); const merged = new cv.Mat();
      let lo: any; let hi: any;
      const trayContours = new cv.MatVector(); const trayHier = new cv.Mat();
      const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(7, 7));
      try {
        cv.cvtColor(src, hsv, cv.COLOR_RGBA2RGB);
        cv.cvtColor(hsv, hsv, cv.COLOR_RGB2HSV);
        lo = new cv.Mat(hsv.rows, hsv.cols, hsv.type(), [0, 70, 40, 0]);
        hi = new cv.Mat(hsv.rows, hsv.cols, hsv.type(), [179, 255, 255, 255]);
        cv.inRange(hsv, lo, hi, mask);
        // Close gaps between a piece's cells so each piece is one blob.
        cv.dilate(mask, merged, kernel);
        cv.findContours(merged, trayContours, trayHier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
        const boxes: Box[] = [];
        for (let i = 0; i < trayContours.size(); i++) {
          const contour = trayContours.get(i);
          const area = cv.contourArea(contour);
          const r = cv.boundingRect(contour);
          contour.delete();
          if (area < 400 || r.y < boardBottom) continue;
          boxes.push({ x: r.x, y: r.y, w: r.width, h: r.height });
        }
        if (!boxes.length) return { corners: best, pieceShapes: [] };
        // Assume at least one piece is one cell thick; cap at the board's cell size.
        const cell = Math.min(boardCell, Math.min(...boxes.map(b => Math.min(b.w, b.h))));
        const mdata = mask.data as Uint8Array;
        const pieceShapes = boxes
          .sort((p, q) => p.x - q.x)
          .map(b => normalize(maskToShape(mdata, mask.cols, b, cell)))
          .filter(sh => sh.length > 0);
        return { corners: best, pieceShapes };
      }
      finally {
        hsv.delete(); mask.delete(); merged.delete(); lo?.delete(); hi?.delete();
        trayContours.delete(); trayHier.delete(); kernel.delete();
      }
    }
    finally {
      src.delete(); gray.delete(); blur.delete(); edges.delete(); contours.delete(); hierarchy.delete();
    }
  }

  return { warmup, scan, error };
}
