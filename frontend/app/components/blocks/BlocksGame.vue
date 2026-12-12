<script setup lang="ts">
import type { Move } from "~/utils/solver";

import { cellBit } from "~/utils/shapes";
import { BOARD_SIZE, planOrder, resolveClears } from "~/utils/solver";

const { videoEl, canvasEl, ready: cameraReady, error: cameraError, start: startCamera, captureFrames } = useCamera();
const { warmup, scanVoted, error: visionError } = useVision();

const { appVersion } = useRuntimeConfig().public;
const SHAPE_MS = 250;

// The virtual board starts empty and only evolves from the moves we play on it.
const board = ref(0n);
const placed = ref<Map<number, number>>(new Map()); // cell index -> tray position, left to right (just-played highlight)
const statusLine = ref("Point the camera at the tray, then tap Refresh");
const pieceColors = ref<string[]>([]); // tray position -> original block colour
const busy = ref(false);

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function animate(moves: Move[]) {
  const step = SHAPE_MS;
  placed.value = new Map();
  for (const move of moves) {
    board.value |= move.mask;
    const next = new Map(placed.value);
    for (let bit = 0; bit < BOARD_SIZE * BOARD_SIZE; bit++) {
      if ((move.mask >> BigInt(bit)) & 1n)
        next.set(bit, move.piece);
    }
    placed.value = next;
    await sleep(step / 2);
    board.value = resolveClears(board.value);
    await sleep(step / 2);
  }
}

async function refresh() {
  if (busy.value)
    return;
  const frames = cameraReady.value ? await captureFrames(5) : [];
  if (!frames.length) {
    statusLine.value = "Camera not ready";
    return;
  }
  busy.value = true;
  statusLine.value = "Scanning…";
  try {
    const result = await scanVoted(frames);
    const shapes = result.pieceShapes;
    pieceColors.value = result.pieceColors;
    if (!shapes.length) {
      statusLine.value = "No shapes found";
      return;
    }
    const plan = planOrder(board.value, shapes);
    if (!plan) {
      statusLine.value = "No fitting placement";
      return;
    }
    statusLine.value = `Played ${plan.length} piece${plan.length > 1 ? "s" : ""} — sync your board, then Refresh`;
    await animate(plan);
  }
  finally { busy.value = false; }
}

function resetBoard() {
  board.value = 0n;
  placed.value = new Map();
  statusLine.value = "Board cleared";
}

function cellState(r: number, c: number) {
  const bit = r * BOARD_SIZE + c;
  const filled = (board.value & cellBit(r, c)) !== 0n;
  const move = placed.value.get(bit);
  return { filled, move };
}

onMounted(() => {
  void warmup();
  void startCamera();
});
</script>

<template>
  <div class="min-h-dvh bg-base-300 text-base-content">
    <header class="flex items-center justify-between px-3 py-2">
      <h1 class="text-lg font-black">
        blocks <span class="text-xs font-normal opacity-60">v{{ appVersion }}</span>
      </h1>
      <span class="text-xs opacity-60">{{ statusLine }}</span>
    </header>

    <div class="mx-auto grid aspect-square w-[min(92vw,60dvh)] grid-cols-8 gap-0.5 rounded bg-base-100 p-1">
      <template v-for="r in BOARD_SIZE" :key="r">
        <div
          v-for="c in BOARD_SIZE"
          :key="c"
          class="flex items-center justify-center rounded-sm text-xs font-black text-white transition-colors"
          :class="cellState(r - 1, c - 1).filled ? 'bg-primary' : 'bg-base-300'"
          :style="cellState(r - 1, c - 1).move !== undefined && cellState(r - 1, c - 1).filled
            ? { backgroundColor: pieceColors[cellState(r - 1, c - 1).move!] } : undefined"
        >
          <template v-if="cellState(r - 1, c - 1).move !== undefined && cellState(r - 1, c - 1).filled">
            {{ cellState(r - 1, c - 1).move! + 1 }}
          </template>
        </div>
      </template>
    </div>

    <div class="flex items-center justify-center gap-2 px-3 py-3">
      <button class="btn btn-primary" :disabled="busy || !cameraReady" @click="refresh">
        Refresh
      </button>
      <button class="btn btn-ghost" :disabled="busy" @click="resetBoard">
        Reset
      </button>
    </div>

    <div class="mx-auto h-32 w-48 overflow-hidden rounded">
      <video
        ref="videoEl"
        class="size-full object-cover"
        playsinline
        muted
      />
      <canvas ref="canvasEl" class="hidden" />
    </div>

    <p v-if="cameraError" class="px-3 text-sm text-error">
      {{ cameraError }}
    </p>
    <p v-if="visionError" class="px-3 text-sm text-error">
      {{ visionError }}
    </p>
  </div>
</template>
