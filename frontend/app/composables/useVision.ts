// app/composables/useVision.ts
import type { Point, TrayPiece } from "~/utils/detect";
import { cellCenters, classifyCells, groupTray, orderCorners } from "~/utils/detect";

export type BoardScan = {
  corners: Point[];
  filled: boolean[][];
  pieces: TrayPiece[];
  cellRgba: string[][];
};

declare global {
  interface Window { cv?: any }
}

let cvReady: Promise<any> | null = null;

async function loadCv(): Promise<any> {
  if (window.cv) return window.cv;
  cvReady ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://docs.opencv.org/5.0.0/opencv.js";
    script.onload = () => resolve(window.cv);
    script.onerror = () => reject(new Error("OpenCV failed to load"));
    document.head.appendChild(script);
  });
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

      // Warp to a known square so cell sampling is distance-invariant.
      const warpSize = 8 * 80;
      const from = cv.matFromArray(4, 1, cv.CV_32FC2, best.flatMap(p => [p.x, p.y]));
      const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, warpSize, 0, warpSize, warpSize, 0, warpSize]);
      const m = cv.getPerspectiveTransform(from, to);
      const warped = new cv.Mat();
      cv.warpPerspective(src, warped, m, new cv.Size(warpSize, warpSize));
      const rgba = (() => {
        const out = new Uint8ClampedArray(warpSize * warpSize * 4);
        const px = warped.data;
        // RGBA already after imread on the warped mat
        out.set(px.subarray(0, out.length));
        return out;
      })();
      const centers = cellCenters();
      const sat: number[][] = []; const val: number[][] = []; const cellRgba: string[][] = [];
      for (let r = 0; r < 8; r++) {
        sat.push([]); val.push([]); cellRgba.push([]);
        for (let c = 0; c < 8; c++) {
          const pt = centers[r]![c]!;
          const x = Math.round(pt.u * warpSize); const y = Math.round(pt.v * warpSize);
          const i = (y * warpSize + x) * 4;
          const R = rgba[i]!, G = rgba[i + 1]!, B = rgba[i + 2]!;
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          sat[r]!.push(mx ? (mx - mn) / mx : 0);
          val[r]!.push(mx / 255);
          cellRgba[r]!.push(`rgb(${R},${G},${B})`);
        }
      }
      const filled = classifyCells(sat, val);

      // Tray pieces: below the board, segment saturated blobs.
      const trayTop = Math.min(...best.map(p => Math.max(p.y, best[2]!.y, best[3]!.y)));
      const trayRoi = new cv.Rect(0, Math.round(trayTop / scale), source.width, source.height - Math.round(trayTop / scale));
      void trayRoi;
      const trayMat = cv.imread(source); // ROI via numpy-slice isn't available; cheap enough
      const trayHsv = new cv.Mat();
      cv.cvtColor(trayMat, trayHsv, cv.COLOR_RGBA2RGB);
      cv.cvtColor(trayHsv, trayHsv, cv.COLOR_RGB2HSV);
      const trayMask = new cv.Mat();
      cv.inRange(trayHsv, new cv.Scalar(0, 70, 40), new cv.Scalar(179, 255, 255), trayMask);
      const trayContours = new cv.MatVector();
      cv.findContours(trayMask, trayContours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      const pieces: TrayPiece[] = [];
      for (let i = 0; i < trayContours.size(); i++) {
        const contour = trayContours.get(i);
        const area = cv.contourArea(contour);
        const box = cv.boundingRect(contour);
        contour.delete();
        if (area < 900) continue; // drop specks/labels
        if (box.y < trayTop / scale) continue; // stay below the board
        pieces.push({ points: [{ x: box.x, y: box.y }, { x: box.width, y: box.height }] as unknown as Point[], size: Math.round(area / 3600) });
      }
      return { corners: best, filled, pieces, cellRgba };
    }
    finally {
      src.delete(); gray.delete(); blur.delete(); edges.delete(); contours.delete(); hierarchy.delete();
    }
  }

  return { warmup, scan, error };
}
