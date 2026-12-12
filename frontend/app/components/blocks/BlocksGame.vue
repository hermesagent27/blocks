<script setup lang="ts">
import type { GameId, ShapeDef } from "~/utils/games";
import type { ShapeSets } from "~/utils/githubShapes";
import type { Move } from "~/utils/solver";

import { BOARD_SIZES, DEFAULT_BOARD_SIZE, GAMES, PIECE_COUNTS, SHAPES_BY_GAME } from "~/utils/games";
import { loadShapes, saveShapes } from "~/utils/githubShapes";
import { normalize } from "~/utils/shapes";
import { clearMask, planOrder, resolveClears } from "~/utils/solver";

const { appVersion } = useRuntimeConfig().public;
const STEP_MS = 300;
const PIECE_COLORS = ["#3b82f6", "#f59e0b", "#10b981", "#ec4899"];

const game = ref<GameId>("triumph");
const size = ref<number>(DEFAULT_BOARD_SIZE);
const pieceCount = ref<number>(3);
const menuOpen = ref(false);
const editing = ref(false);
const busy = ref(false);
const statusLine = ref("Select the shapes you were dealt");

const board = ref(0n);
const placing = ref<Map<number, number>>(new Map()); // cell index -> slot, piece animating in
const clearing = ref(0n);
const lastSlot = ref<Map<number, number>>(new Map()); // cell index -> slot, colours of filled cells
const selected = ref<string[]>([]);

const shapeSets = ref<ShapeSets>(JSON.parse(JSON.stringify(SHAPES_BY_GAME)));
const editingShapes = ref(false);
const dirty = ref(false);
const saving = ref(false);
const draft = ref<{ id: string | null; cells: string[] } | null>(null);
const EDITOR_SIZE = 5;

onMounted(async () => {
  const remote = await loadShapes();
  if (remote && !dirty.value)
    shapeSets.value = { ...shapeSets.value, ...remote };
});

async function commitShapes() {
  saving.value = true;
  try {
    await saveShapes(shapeSets.value);
    dirty.value = false;
    statusLine.value = "Shapes saved to GitHub";
  }
  catch {
    statusLine.value = "Save failed — check the server's GitHub token";
  }
  finally {
    saving.value = false;
  }
}

const shapes = computed(() => shapeSets.value[game.value]);
const shapeById = computed(() => new Map(shapes.value.map(s => [s.id, s])));
const full = computed(() => selected.value.length >= pieceCount.value);

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const counts = (id: string) => selected.value.filter(s => s === id).length;

function startShapeEdit() {
  menuOpen.value = false;
  if (busy.value)
    return;
  selected.value = [];
  editing.value = false;
  editingShapes.value = true;
  statusLine.value = "Tap a shape to edit it, or add a new one";
}

function doneShapeEdit() {
  editingShapes.value = false;
  draft.value = null;
  statusLine.value = "Select the shapes you were dealt";
}

function openDraft(shape?: ShapeDef) {
  draft.value = {
    id: shape?.id ?? null,
    cells: shape ? shape.cells.map(([r, c]) => `${r},${c}`) : [],
  };
}

function toggleDraftCell(r: number, c: number) {
  if (!draft.value)
    return;
  const key = `${r},${c}`;
  draft.value.cells = draft.value.cells.includes(key)
    ? draft.value.cells.filter(k => k !== key)
    : [...draft.value.cells, key];
}

function saveDraft() {
  if (!draft.value || !draft.value.cells.length)
    return;
  const cells = normalize(draft.value.cells.map(k => k.split(",").map(Number) as [number, number]));
  const list = shapeSets.value[game.value];
  const i = list.findIndex(s => s.id === draft.value!.id);
  if (i >= 0)
    list[i] = { ...list[i]!, cells };
  else
    list.push({ id: `custom-${Date.now()}`, label: "Custom", cells });
  dirty.value = true;
  draft.value = null;
}

function deleteShape(id: string) {
  shapeSets.value[game.value] = shapes.value.filter(s => s.id !== id);
  dirty.value = true;
}

function add(id: string) {
  if (busy.value || editing.value)
    return;
  if (editingShapes.value) {
    openDraft(shapeById.value.get(id));
    return;
  }
  if (!full.value)
    selected.value = [...selected.value, id];
  else if (counts(id))
    remove(id);
}

function remove(id: string) {
  if (busy.value)
    return;
  const i = selected.value.lastIndexOf(id);
  if (i >= 0)
    selected.value = selected.value.filter((_, j) => j !== i);
}

function bitsOf(mask: bigint) {
  const out: number[] = [];
  for (let bit = 0; bit < size.value * size.value; bit++) {
    if ((mask >> BigInt(bit)) & 1n)
      out.push(bit);
  }
  return out;
}

async function animate(moves: Move[]) {
  for (const move of moves) {
    board.value |= move.mask;
    const cells = new Map(bitsOf(move.mask).map(bit => [bit, move.piece]));
    placing.value = cells;
    lastSlot.value = new Map([...lastSlot.value, ...cells]);
    await sleep(STEP_MS);
    placing.value = new Map();
    const clear = clearMask(board.value, size.value);
    if (clear) {
      clearing.value = clear;
      await sleep(STEP_MS);
      board.value = resolveClears(board.value, size.value);
      clearing.value = 0n;
    }
  }
}

async function play() {
  busy.value = true;
  const picked = selected.value.map(id => shapeById.value.get(id)!.cells);
  statusLine.value = "Placing…";
  await sleep(STEP_MS);
  const plan = planOrder(board.value, picked, size.value);
  if (plan) {
    await animate(plan);
    statusLine.value = "Select the next shapes";
  }
  else {
    statusLine.value = "No fitting placement — edit the board or reset";
  }
  selected.value = [];
  busy.value = false;
}

watch(selected, (value) => {
  if (value.length >= pieceCount.value && !busy.value)
    void play();
});

watch([size, game], () => resetBoard());

watch(pieceCount, (n) => {
  if (selected.value.length > n)
    selected.value = selected.value.slice(0, n);
  else if (selected.value.length === n && !busy.value)
    void play();
});

function resetBoard() {
  board.value = 0n;
  placing.value = new Map();
  lastSlot.value = new Map();
  clearing.value = 0n;
  selected.value = [];
  editing.value = false;
  statusLine.value = "Board cleared";
}

function startEdit() {
  menuOpen.value = false;
  if (busy.value)
    return;
  selected.value = [];
  editing.value = true;
  statusLine.value = "Tap cells to fill or empty them";
}

function cellTap(bit: number) {
  if (editing.value)
    board.value ^= 1n << BigInt(bit);
}

function doneEditing() {
  editing.value = false;
  statusLine.value = "Select the shapes you were dealt";
}

const isOn = (bit: number) => ((board.value >> BigInt(bit)) & 1n) === 1n;
const isClearing = (bit: number) => ((clearing.value >> BigInt(bit)) & 1n) === 1n;

function cellStyle(bit: number) {
  const slot = placing.value.get(bit) ?? lastSlot.value.get(bit);
  return isOn(bit) && slot !== undefined ? { backgroundColor: PIECE_COLORS[slot % PIECE_COLORS.length] } : undefined;
}
</script>

<template>
  <div class="flex h-dvh flex-col bg-base-300 text-base-content">
    <section class="flex h-1/2 flex-col">
      <header class="relative flex items-center justify-between px-3 py-2">
        <h1 class="text-lg font-black">
          blocks
        </h1>
        <button
          type="button"
          class="btn btn-ghost btn-square btn-sm"
          aria-label="Settings"
          @click="menuOpen = !menuOpen"
        >
          <Icon name="tabler:settings" size="22" />
        </button>

        <div
          v-if="menuOpen"
          class="absolute right-2 top-11 z-30 w-64 space-y-3 rounded-box bg-base-100 p-3 shadow-xl"
        >
          <label class="block">
            <span class="text-xs opacity-70">Play style</span>
            <select v-model="game" class="select select-sm w-full">
              <option v-for="g in GAMES" :key="g.id" :value="g.id">{{ g.label }}</option>
            </select>
          </label>
          <button
            type="button"
            class="-mt-2 block text-xs text-blue-500"
            :disabled="busy"
            @click="startShapeEdit"
          >
            edit shapes
          </button>
          <label class="block">
            <span class="text-xs opacity-70">Board size</span>
            <select v-model.number="size" class="select select-sm w-full">
              <option v-for="n in BOARD_SIZES" :key="n" :value="n">{{ n }}x{{ n }}</option>
            </select>
          </label>
          <label class="block">
            <span class="text-xs opacity-70">Shapes per round</span>
            <select v-model.number="pieceCount" class="select select-sm w-full">
              <option v-for="n in PIECE_COUNTS" :key="n" :value="n">{{ n }}</option>
            </select>
          </label>
          <div class="flex gap-2">
            <button class="btn btn-sm flex-1" :disabled="busy" @click="resetBoard(); menuOpen = false">
              Reset
            </button>
            <button class="btn btn-sm flex-1" :disabled="busy" @click="startEdit">
              Edit board
            </button>
          </div>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 pb-2">
        <div
          class="grid aspect-square gap-0.5 rounded bg-base-100 p-1"
          :style="{
            width: 'min(92vw, calc(50dvh - 5.5rem))',
            gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
          }"
        >
          <div
            v-for="bit in size * size"
            :key="bit"
            class="rounded-sm"
            :class="[
              isOn(bit - 1) ? (cellStyle(bit - 1) ? '' : 'bg-primary') : 'bg-base-300',
              placing.has(bit - 1) ? 'cell-place' : '',
              isClearing(bit - 1) ? 'cell-clear' : '',
              editing ? 'cursor-pointer' : '',
            ]"
            :style="cellStyle(bit - 1)"
            @click="cellTap(bit - 1)"
          />
        </div>
        <div class="flex h-7 items-center gap-2 text-xs opacity-70">
          <span>{{ statusLine }}</span>
          <button v-if="editing" class="btn btn-primary btn-xs" @click="doneEditing">
            Done
          </button>
        </div>
      </div>
    </section>

    <section class="flex h-1/2 flex-col bg-base-200">
      <div class="min-h-0 flex-1 overflow-y-auto p-3">
        <div v-if="editingShapes" class="mx-auto mb-3 flex max-w-md items-center justify-between">
          <span class="text-sm font-bold">Editing shapes</span>
          <div class="flex gap-2">
            <button class="btn btn-sm" @click="openDraft()">
              Add shape
            </button>
            <button class="btn btn-secondary btn-sm" :disabled="!dirty || saving" @click="commitShapes">
              Save to GitHub
            </button>
            <button class="btn btn-primary btn-sm" @click="doneShapeEdit">
              Done
            </button>
          </div>
        </div>

        <div v-if="draft" class="mx-auto mb-3 max-w-md space-y-2 rounded-box bg-base-100 p-3">
          <div
            class="mx-auto grid w-40 gap-0.5"
            :style="{ gridTemplateColumns: `repeat(${EDITOR_SIZE}, minmax(0, 1fr))` }"
          >
            <template v-for="r in EDITOR_SIZE" :key="r">
              <button
                v-for="c in EDITOR_SIZE"
                :key="c"
                type="button"
                class="aspect-square rounded-sm"
                :class="draft.cells.includes(`${r - 1},${c - 1}`) ? 'bg-primary' : 'bg-base-300'"
                @click="toggleDraftCell(r - 1, c - 1)"
              />
            </template>
          </div>
          <div class="flex justify-center gap-2">
            <button class="btn btn-primary btn-sm" :disabled="!draft.cells.length" @click="saveDraft">
              Save
            </button>
            <button class="btn btn-sm" @click="draft = null">
              Cancel
            </button>
          </div>
        </div>

        <div class="mx-auto grid max-w-md grid-cols-4 gap-3">
          <div v-for="s in shapes" :key="s.id" class="relative">
            <BlocksShapeButton
              :cells="s.cells"
              :count="counts(s.id)"
              :disabled="busy || editing"
              @add="add(s.id)"
              @remove="remove(s.id)"
            />
            <button
              v-if="editingShapes"
              type="button"
              class="badge badge-error absolute -left-1 -top-1 z-10 cursor-pointer font-bold"
              aria-label="Delete shape"
              @click="deleteShape(s.id)"
            >
              &times;
            </button>
          </div>
        </div>
      </div>
      <footer class="py-1 text-center text-xs opacity-60">
        blocks v{{ appVersion }}
      </footer>
    </section>
  </div>
</template>

<style scoped>
.cell-place {
  animation: place-in 300ms ease-out both;
}
.cell-clear {
  animation: clear-out 300ms ease-in both;
}
@keyframes place-in {
  from {
    transform: translateY(60dvh) scale(0.6);
    opacity: 0.4;
  }
  to {
    transform: translateY(0) scale(1);
    opacity: 1;
  }
}
@keyframes clear-out {
  to {
    transform: scale(0);
    opacity: 0;
  }
}
</style>
