/* eslint-disable no-console */
// Run: npm run test:vision [-- file.png ...]
// Feeds game images through the tray scan and prints the shapes it reads.
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { detectTrayShapes } from "../app/utils/trayScan.ts";

const mod: any = await import("@techstark/opencv-js");
let cv: any = mod.default ?? mod;
if (cv?.then) {
  cv = await cv;
}
if (cv?.default?.then) {
  cv = await cv.default();
}
if (cv?.then) {
  cv = await cv;
}

const FIX = path.join(import.meta.dirname, "..", "fixtures");
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["triumph-empty.png", "triumph-mid-10.png", "triumph-mid-1024.png", "triumph-mid-1048.png"];

for (const file of files) {
  const buf = await readFile(path.isAbsolute(file) ? file : path.join(FIX, file));
  const { data, info } = await sharp(buf)
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const src = cv.matFromArray(info.height, info.width, cv.CV_8UC4, new Uint8Array(data));
  const shapes = detectTrayShapes(cv, src);
  src.delete();
  console.log(`${file}: ${shapes.length} piece(s)`);
  for (const s of shapes) {
    const h = Math.max(...s.map(([r]) => r)) + 1;
    const w = Math.max(...s.map(([, c]) => c)) + 1;
    const rows = Array.from({ length: h }, (_, r) =>
      Array.from({ length: w }, (_, c) => (s.some(([sr, sc]) => sr === r && sc === c) ? "#" : ".")).join(""));
    console.log(`  ${rows.join(" / ")}`);
  }
}
