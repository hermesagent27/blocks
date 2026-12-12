// scripts/test-vision-fixtures.mts — feed the 10 game screenshots through the
// detection pipeline and report board occupancy + tray pieces per image.
// Run: node --experimental-strip-types scripts/test-vision-fixtures.mts
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const mod: any = await import("@techstark/opencv-js");
let cv: any = mod.default ?? mod;
if (cv?.then) cv = await cv;          // Promise<cv> export
if (cv?.default?.then) cv = await cv.default(); // some builds export { default: factory }
if (cv?.then) cv = await cv;
if (!cv?.imread) { console.error("cv not ready", Object.keys(cv ?? {})); process.exit(1); }

type Point = { x: number; y: number };

const FIX = "/home/tristan/work/blocks/frontend/fixtures";
const FILES = [
  "bucks-empty-start.png",
  "bucks-mid-12.png",
  "bucks-mid-19.png",
  "triumph-empty.png",
  "triumph-mid-10.png",
  "triumph-mid-1024.png",
  "triumph-mid-1048.png",
  "blast-empty.png",
  "blast-mid-9.png",
  "blast-mid-120.png",
];

async function loadMat(file: string): Promise<any> {
  const buf = await readFile(path.join(FIX, file));
  const { data, info } = await sharp(buf).flatten({ background: "#000000" }).raw().removeAlpha().toBuffer({ resolveWithObject: true });
  const mat = cv.matFromArray(info.height, info.width, cv.CV_8UC3, new Uint8Array(data));
  const rgba = new cv.Mat();
  cv.cvtColor(mat, rgba, cv.COLOR_RGB2RGBA);
  mat.delete();
  return rgba;
}

function orderCorners(points: Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p.y - q.y);
  const [t0, t1] = sorted.slice(0, 2).sort((p, q) => p.x - q.x);
  const [b0, b1] = sorted.slice(2).sort((p, q) => p.x - q.x);
  return [t0!, t1!, b1!, b0!];
}

async function detect(file: string) {
  const src = await loadMat(file);
  const W = src.cols; const H = src.rows;
  const scale = Math.min(1, 600 / Math.max(W, H));
  const small = new cv.Mat();
  cv.resize(src, small, new cv.Size(Math.round(W * scale), Math.round(H * scale)));

  const gray = new cv.Mat(); const blur = new cv.Mat(); const edges = new cv.Mat();
  const contours = new cv.MatVector(); const hierarchy = new cv.Mat();
  cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
  cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);

  function quadFromMask(mask: any): { corners: Point[]; area: number } | null {
    const vec = new cv.MatVector(); const hie = new cv.Mat();
    cv.findContours(mask, vec, hie, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    let bestQ: { corners: Point[]; area: number } | null = null;
    for (let i = 0; i < vec.size(); i++) {
      const contour = vec.get(i); const approx = new cv.Mat();
      try {
        const area = cv.contourArea(contour);
        if (area < small.rows * small.cols * 0.02 || area > small.rows * small.cols * 0.95) continue;
        for (const eps of [0.02, 0.03, 0.04]) {
          cv.approxPolyDP(contour, approx, eps * cv.arcLength(contour, true), true);
          if (approx.rows === 4) break;
        }
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        const pts: Point[] = [];
        for (let r = 0; r < 4; r++) pts.push({ x: approx.data32S[r * 2]! / scale, y: approx.data32S[r * 2 + 1]! / scale });
        const cs = orderCorners(pts);
        const [a, b2, c, d] = cs;
        const w1 = Math.hypot(b2.x - a.x, b2.y - a.y);
        const h1 = Math.hypot(d.x - a.x, d.y - a.y);
        const ar = Math.max(w1, h1) / Math.min(w1, h1);
        if (ar > 1.4) continue;
        if (!bestQ || area > bestQ.area) bestQ = { corners: cs, area };
      } finally { contour.delete(); approx.delete(); }
    }
    vec.delete(); hie.delete();
    return bestQ;
  }

  // Dark-mask quad: Triumph's board sits on a dark background with a lighter panel
  // behind; threshold dark then close, and the board's grid rectangle surfaces.
  const darkMask = new cv.Mat();
  cv.threshold(blur, darkMask, 0, 255, cv.THRESH_BINARY_INV | cv.THRESH_OTSU);
  const kD = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9));
  cv.morphologyEx(darkMask, darkMask, cv.MORPH_CLOSE, kD);
  kD.delete();
  const darkQuad = quadFromMask(darkMask);
  darkMask.delete();

  // Tile-first bright cluster: Bucks/Blast tiles read bright on any theme.
  const bright = new cv.Mat();
  cv.threshold(blur, bright, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
  const kB = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9));
  cv.morphologyEx(bright, bright, cv.MORPH_CLOSE, kB);
  kB.delete();
  const tileContours = new cv.MatVector(); const th = new cv.Mat();
  cv.findContours(bright, tileContours, th, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  type Blob = { cx: number; cy: number; side: number; mat: any };
  const blobs: Blob[] = [];
  for (let i = 0; i < tileContours.size(); i++) {
    const contour = tileContours.get(i);
    const area = cv.contourArea(contour);
    if (area < small.rows * small.cols * 0.0002) { contour.delete(); continue; }
    const box = cv.boundingRect(contour);
    blobs.push({ cx: box.x + box.width / 2, cy: box.y + box.height / 2, side: Math.max(box.width, box.height), mat: contour });
  }
  blobs.sort((a, b) => b.side - a.side);
  let cluster: Blob[] = [];
  if (blobs.length) {
    cluster = [blobs[0]!];
    let changed = true;
    while (changed) {
      changed = false;
      const maxSide = Math.max(...cluster.map(b => b.side));
      const pitch = maxSide / 0.86;
      const reach = pitch * 1.3;
      for (const b of blobs) {
        if (cluster.includes(b)) continue;
        if (cluster.some(m => Math.hypot(m.cx - b.cx, m.cy - b.cy) < reach)) {
          cluster.push(b); changed = true;
        }
      }
    }
  }
  let brightQuad: { corners: Point[]; area: number } | null = null;
  if (cluster.length >= 8) {
    const hullPoints = new cv.MatVector();
    for (const b of cluster) hullPoints.push_back(b.mat);
    const all = new cv.Mat();
    cv.vconcat(hullPoints, all);
    const hull = new cv.Mat();
    cv.convexHull(all, hull);
    const approxH = new cv.Mat();
    for (const eps of [0.01, 0.02, 0.03, 0.04]) {
      cv.approxPolyDP(hull, approxH, eps * cv.arcLength(hull, true), true);
      if (approxH.rows === 4) break;
    }
    if (approxH.rows === 4) {
      const pts: Point[] = [];
      for (let r = 0; r < 4; r++) pts.push({ x: approxH.data32S[r * 2]! / scale, y: approxH.data32S[r * 2 + 1]! / scale });
      const cs = orderCorners(pts);
      const [a, b2, c, d] = cs;
      brightQuad = { corners: cs, area: Math.hypot(b2.x - a.x, b2.y - a.y) * Math.hypot(d.x - a.x, d.y - a.y) };
    }
    hullPoints.delete(); all.delete(); hull.delete(); approxH.delete();
  }
  for (const b of blobs) b.mat.delete();
  tileContours.delete(); th.delete(); bright.delete();

  // Pick the better-scoring quad. Prefer whichever exists; on tie, bright tile-cluster.
  const best = brightQuad?.corners ?? darkQuad?.corners ?? null;
  if (!best) {
    console.log(`${file}: NO BOARD (dark=${!!darkQuad} bright=${!!brightQuad})`);
    src.delete(); small.delete(); gray.delete(); blur.delete(); edges.delete(); contours.delete(); hierarchy.delete(); return;
  }

  // Warp to square, sample cell centers.
  const warp = 560;
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, best.flatMap(p => [p.x * scale, p.y * scale]));
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, warp, 0, warp, warp, 0, warp]);
  const m = cv.getPerspectiveTransform(from, to);
  const warped = new cv.Mat();
  const warpOn = new cv.Mat();
  cv.resize(small, warpOn, new cv.Size(small.cols, small.rows));
  cv.warpPerspective(warpOn, warped, m, new cv.Size(warp, warp));

  const filled: boolean[][] = [];
  const px = warped.data;
  const sats: number[] = [];
  const gridS: number[][] = [];
  for (let r = 0; r < 8; r++) {
    gridS[r] = [];
    for (let c = 0; c < 8; c++) {
      const x = Math.floor((c + 0.5) / 8 * warp);
      const y = Math.floor((r + 0.5) / 8 * warp);
      const i = (y * warp + x) * 4;
      const R = px[i], G = px[i + 1], B = px[i + 2];
      const mx = Math.max(R, G, B);
      const s = mx ? (mx - Math.min(R, G, B)) / mx : 0;
      gridS[r]![c] = s;
      sats.push(s);
    }
  }
  const base = [...sats].sort((a, b2) => a - b2).slice(0, 16);
  const baseAvg = base.reduce((a, b2) => a + b2, 0) / base.length;
  const threshold = Math.max(baseAvg + 0.18, 0.24);
  for (let r = 0; r < 8; r++) {
    filled.push(gridS[r]!.map(s => s >= threshold));
  }

  // Tray pieces: HSV sat mask, contours below the board.
  const hsv = new cv.Mat();
  cv.cvtColor(small, hsv, cv.COLOR_RGBA2RGB);
  cv.cvtColor(hsv, hsv, cv.COLOR_RGB2HSV);
  const trayMask = new cv.Mat();
  const lo = new cv.Mat(hsv.rows, hsv.cols, hsv.type(), [0, 80, 60, 0]);
  const hi = new cv.Mat(hsv.rows, hsv.cols, hsv.type(), [179, 255, 255, 255]);
  cv.inRange(hsv, lo, hi, trayMask);
  lo.delete(); hi.delete();
  const trayContours = new cv.MatVector();
  const boardBottom = Math.round(Math.max(best[2]!.y, best[3]!.y) * scale);
  const roi = trayMask.roi(new cv.Rect(0, boardBottom, small.cols, small.rows - boardBottom));
  cv.findContours(roi, trayContours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const pieces: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < trayContours.size(); i++) {
    const contour = trayContours.get(i);
    const area = cv.contourArea(contour); const box = cv.boundingRect(contour);
    contour.delete();
    if (area < 60) continue;
    // Phone camera cutout / status pill: wide skinny blob. Drop it.
    if (box.width > small.cols * 0.6 && box.height < small.rows * 0.04) continue;
    pieces.push({ x: box.x, y: box.y + boardBottom, w: box.width, h: box.height });
  }

  const boardStr = filled.map(row => row.map(f => f ? "#" : ".").join("")).join("\n                ");
  console.log(`${file}: board=${JSON.stringify(best.map(p => [Math.round(p.x), Math.round(p.y)]))} sBase=${baseAvg.toFixed(2)} thr=${threshold.toFixed(2)}`);
  console.log(`  occupancy:\n                ${boardStr}`);
  console.log(`  tray pieces: ${pieces.length} @ ${pieces.map(p => `(${p.x},${p.y} ${p.w}x${p.h})`).join(" ")}`);

  src.delete(); small.delete(); gray.delete(); blur.delete(); edges.delete(); contours.delete(); hierarchy.delete();
  from.delete(); to.delete(); m.delete(); warped.delete(); warpOn.delete(); hsv.delete(); trayMask.delete(); trayContours.delete(); roi.delete();
}

for (const f of FILES) {
  try { await detect(f); }
  catch (e) { console.log(`${f}: ERROR ${(e as Error).message}`); }
}
