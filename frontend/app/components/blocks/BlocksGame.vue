<script setup lang="ts">
import type { Point } from "~/utils/detect";
import type { Shape } from "~/utils/shapes";
import type { Move } from "~/utils/solver";
import { planOrder } from "~/utils/solver";
import { cellBit } from "~/utils/shapes";
import { projectBoardPoint } from "~/utils/boardGeometry";

const { videoEl, canvasEl, ready: cameraReady, error: cameraError, start: startCamera, captureFrame } = useCamera();
const { warmup, scan, error: visionError } = useVision();

const stageEl = ref<HTMLElement | null>(null);
const snapshotEl = ref<HTMLCanvasElement | null>(null);
const statusLine = ref("Starting…");
const scanning = ref(false);
const corners = ref<Point[] | null>(null);
const occupancy = ref<boolean[][] | null>(null);
const pieces = ref<Shape[]>([]);
const moves = ref<Move[]>([]);
const frozen = ref<{ width: number; height: number } | null>(null);
const lastSignature = ref("");

let scanTimer: ReturnType<typeof setInterval> | null = null;
let working = false;
let pending: HTMLCanvasElement | null = null;

const COLORS = ["#ef4444", "#facc15", "#16a34a"];

function boardMask(occ: boolean[][]): bigint {
  let b = 0n;
  occ.forEach((row, r) => row.forEach((f, c) => { if (f) b |= cellBit(r, c); }));
  return b;
}

function signatureOf(occ: boolean[][], pcs: Shape[]): string {
  return occ.flat().map(f => f ? "1" : "0").join("") + "|" + pcs.map(p => p.length).join(",");
}

async function processFrame(frame: HTMLCanvasElement) {
  const result = await scan(frame);
  if (!result) {
    if (!frozen.value) { corners.value = null; occupancy.value = null; statusLine.value = "Board not visible"; }
    return;
  }
  const occ = result.filled;
  const pcs = result.pieceShapes ?? [];
  const sig = signatureOf(occ, pcs);
  corners.value = result.corners;
  occupancy.value = occ;
  pieces.value = pcs;
  if (sig === lastSignature.value) return; // zero-touch: only re-solve on change
  lastSignature.value = sig;
  const plan = planOrder(boardMask(occ), pcs);
  moves.value = plan ?? [];
  statusLine.value = plan
    ? plan.length ? `Play ${plan.length} piece${plan.length > 1 ? "s" : ""}` : "Nothing to play"
    : "No fitting placement — waiting for board to change";
  // Freeze the snapshot the moment we have a solvable board.
  const canvas = snapshotEl.value;
  if (canvas && plan?.length) {
    canvas.width = frame.width; canvas.height = frame.height;
    canvas.getContext("2d")!.drawImage(frame, 0, 0);
    frozen.value = { width: frame.width, height: frame.height };
  }
}

function captureSnapshot() {
  if (!cameraReady.value || working) return;
  const source = captureFrame();
  if (!source) return;
  pending = source;
  working = true;
  void processFrame(pending).finally(() => { working = false; });
}

function startScanning() {
  if (scanTimer) return;
  scanning.value = true;
  scanTimer = setInterval(captureSnapshot, 400);
  statusLine.value = "Scanning…";
}

onMounted(() => {
  void warmup();
  void startCamera().then(() => startScanning());
});

onUnmounted(() => {
  if (scanTimer) clearInterval(scanTimer);
});

function highlightCells(move: Move): { x: number; y: number }[] {
  if (!corners.value) return [];
  const pts: { x: number; y: number }[] = [];
  for (let bit = 0n; bit < 64n; bit++) {
    if ((move.mask >> bit) & 1n) {
      const r = Number(bit / 8n), c = Number(bit % 8n);
      pts.push(projectBoardPoint(corners.value, (c + 0.5) / 8, (r + 0.5) / 8));
    }
  }
  return pts;
}

const stageTransform = ref("");
watch([corners, frozen], () => {
  if (!corners.value || !stageEl.value) { stageTransform.value = ""; return; }
  const el = stageEl.value;
  const xs = corners.value.map(p => p.x);
  const ys = corners.value.map(p => p.y);
  const boxW = Math.max(...xs) - Math.min(...xs);
  const boxH = Math.max(...ys) - Math.min(...ys);
  const scaleZ = Math.min(el.clientWidth / boxW, el.clientHeight / boxH) * 0.92;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  stageTransform.value = `translate(${el.clientWidth / 2}px, ${el.clientHeight / 2}px) scale(${scaleZ}) translate(${-cx}px, ${-cy}px)`;
}, { deep: true });
</script>

<template>
  <div class="min-h-dvh bg-base-300 text-base-content">
    <header class="flex items-center justify-between px-3 py-2">
      <h1 class="text-lg font-black">blocks</h1>
      <span class="text-xs opacity-60">{{ statusLine }}</span>
    </header>

    <div ref="stageEl" class="relative h-[70dvh] overflow-hidden">
      <video ref="videoEl" class="absolute inset-0 size-full object-contain" playsinline muted :class="{ invisible: frozen }" />
      <canvas ref="canvasEl" class="hidden" />
      <canvas v-if="frozen" ref="snapshotEl" class="absolute inset-0 size-full object-contain" />
      <svg v-if="corners && frozen" class="absolute inset-0 size-full" :viewBox="`0 0 ${frozen.width} ${frozen.height}`" preserveAspectRatio="xMidYMid meet">
        <g v-for="(move, i) in moves" :key="i">
          <circle
            v-for="(p, j) in highlightCells(move)"
            :key="j"
            :cx="p.x" :cy="p.y" r="26"
            :fill="COLORS[i % COLORS.length]"
            fill-opacity="0.55"
            stroke="#ffffff" stroke-width="3"
          />
          <text
            v-if="highlightCells(move).length"
            :x="highlightCells(move)[0]!.x" :y="highlightCells(move)[0]!.y"
            text-anchor="middle" dominant-baseline="central"
            font-size="48" font-weight="900" fill="#ffffff"
            stroke="#000" stroke-width="6" paint-order="stroke"
          >{{ i + 1 }}</text>
        </g>
      </svg>
    </div>

    <p v-if="cameraError" class="px-3 text-sm text-error">{{ cameraError }}</p>
    <p v-if="visionError" class="px-3 text-sm text-error">{{ visionError }}</p>
  </div>
</template>
