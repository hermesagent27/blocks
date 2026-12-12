// app/utils/trayScan.ts
// Reads the tray pieces from a frame without needing to find the board first.
import type { Shape } from "./shapes";

import { estimateCell, maskToShape } from "./detect";
import { normalize } from "./shapes";

const TRAY_SIZE = 3;
type Box = { x: number; y: number; w: number; h: number };
export type TrayPiece = { shape: Shape; color: string };

const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** Median colour of the saturated pixels inside a piece's box, as a CSS hex string. */
function pieceColor(rgba: Uint8Array, mask: Uint8Array, W: number, b: Box): string {
  const ch: number[][] = [[], [], []];
  for (let y = b.y; y < b.y + b.h; y++) {
    for (let x = b.x; x < b.x + b.w; x++) {
      const i = y * W + x;
      if (!mask[i])
        continue;
      for (let k = 0; k < 3; k++) ch[k]!.push(rgba[i * 4 + k]!);
    }
  }
  return `#${ch.map(v => median(v).toString(16).padStart(2, "0")).join("")}`;
}

/** Median tilt (degrees, -45..45) of the blobs' min-area rectangles. */
export function trayTilt(cv: any, contours: any[]): number {
  const angles = contours.map((c) => {
    const a = cv.minAreaRect(c).angle % 90;
    return a > 45 ? a - 90 : a < -45 ? a + 90 : a;
  });
  return median(angles);
}

/**
 * `cv` is an OpenCV.js instance and `src` an RGBA Mat. Pieces are glowing
 * saturated blobs; they are told apart from the board by sitting in the
 * lowest band of blobs (above the footer logo), which holds for any theme.
 */
export function detectTrayShapes(cv: any, src: any): Shape[] {
  return detectTrayPieces(cv, src).map(p => p.shape);
}

/** Like detectTrayShapes, but also reports each piece's colour. Ordered left to right. */
export function detectTrayPieces(cv: any, src: any, deskewed = false): TrayPiece[] {
  const W = src.cols;
  const H = src.rows;
  const rgb = new cv.Mat();
  const hsv = new cv.Mat();
  const mask = new cv.Mat();
  const merged = new cv.Mat();
  const blur = new cv.Mat();
  const chans = new cv.MatVector();
  const sOnly = new cv.Mat();
  const sOtsu = new cv.Mat();
  const hi = new cv.Mat(H, W, cv.CV_8UC3, [179, 255, 255, 0]);
  let lo: any = null;
  const contours = new cv.MatVector();
  const hier = new cv.Mat();
  const k = Math.max(3, Math.round(W * 0.008) | 1);
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(k, k));
  const filled = cv.Mat.zeros(H, W, cv.CV_8UC1);
  try {
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    // Smooth sensor noise so mask edges and cell interiors are stable.
    cv.GaussianBlur(rgb, blur, new cv.Size(3, 3), 0);
    cv.cvtColor(blur, hsv, cv.COLOR_RGB2HSV);
    // Adapt the saturation floor to lighting: Otsu split, clamped near the old fixed value.
    cv.split(hsv, chans);
    chans.get(1).copyTo(sOnly);
    const otsu = cv.threshold(sOnly, sOtsu, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    const satMin = Math.min(90, Math.max(40, Math.round(otsu * 0.6)));
    lo = new cv.Mat(H, W, cv.CV_8UC3, [0, satMin, 90, 0]);
    cv.inRange(hsv, lo, hi, mask);
    // Merge a piece's cells and its glow into one blob.
    cv.dilate(mask, merged, kernel);
    cv.findContours(merged, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    const blobs: { box: Box; idx: number }[] = [];
    const minArea = W * H * 0.0002;
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      const area = cv.contourArea(c);
      const r = cv.boundingRect(c);
      c.delete();
      if (area < minArea) {
        continue;
      }
      // Thin neon frame lines and rings have little area for their box.
      if (area / (r.width * r.height) < 0.4) {
        continue;
      }
      const cy = r.y + r.height / 2;
      if (cy > H * 0.92) {
        continue; // footer logo
      }
      blobs.push({ box: { x: r.x, y: r.y, w: r.width, h: r.height }, idx: i });
    }
    if (!blobs.length) {
      return [];
    }

    // The tray is the lowest band of blobs; board tiles sit well above it.
    // The game always deals exactly 3 pieces (fewer once played), the lowest blobs on screen.
    const cyOf = (b: { box: Box }) => b.box.y + b.box.h / 2;
    const tray = [...blobs].sort((a, b) => cyOf(b) - cyOf(a)).slice(0, TRAY_SIZE);

    // A tilted camera skews the cell grid; level the frame once, then rescan.
    if (!deskewed) {
      const angle = trayTilt(cv, tray.map(b => contours.get(b.idx)));
      if (Math.abs(angle) >= 2 && Math.abs(angle) <= 30) {
        const rotated = new cv.Mat();
        const m = cv.getRotationMatrix2D(new cv.Point(W / 2, H / 2), angle, 1);
        try {
          cv.warpAffine(src, rotated, m, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 255));
          return detectTrayPieces(cv, rotated, true);
        }
        finally {
          rotated.delete();
          m.delete();
        }
      }
    }

    const draw = new cv.MatVector();
    for (const b of tray) {
      draw.push_back(contours.get(b.idx));
    }
    cv.drawContours(filled, draw, -1, new cv.Scalar(255), cv.FILLED);
    draw.delete();

    // Undo the dilation so boxes hug the real cells.
    const pad = Math.floor(k / 2);
    const boxes = tray
      .map(b => ({ x: b.box.x + pad, y: b.box.y + pad, w: b.box.w - 2 * pad, h: b.box.h - 2 * pad }))
      .filter(b => b.w > 2 && b.h > 2)
      .sort((p, q) => p.x - q.x);
    if (!boxes.length) {
      return [];
    }
    const cell = estimateCell(boxes);
    const data = filled.data as Uint8Array;
    return boxes
      .map(b => ({
        shape: normalize(maskToShape(data, W, b, cell)),
        color: pieceColor(src.data as Uint8Array, mask.data as Uint8Array, W, b),
      }))
      .filter(p => p.shape.length > 0);
  }
  finally {
    rgb.delete();
    hsv.delete();
    mask.delete();
    merged.delete();
    lo?.delete();
    blur.delete();
    chans.delete();
    sOnly.delete();
    sOtsu.delete();
    hi.delete();
    contours.delete();
    hier.delete();
    kernel.delete();
    filled.delete();
  }
}
