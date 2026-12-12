<script setup lang="ts">
import type { Shape } from "~/utils/shapes";

import { shapeDims } from "~/utils/shapes";

const props = defineProps<{
  cells: Shape;
  count: number;
  disabled?: boolean;
}>();

defineEmits<{ add: []; remove: [] }>();

const dims = computed(() => shapeDims(props.cells));
const filled = computed(() => new Set(props.cells.map(([r, c]) => `${r},${c}`)));
</script>

<template>
  <div class="relative">
    <button
      type="button"
      class="btn flex h-16 w-full items-center justify-center p-1"
      :class="count ? 'btn-primary' : 'btn-neutral'"
      :disabled="disabled"
      :aria-pressed="count > 0"
      @click="$emit('add')"
    >
      <div
        class="grid gap-px"
        :style="{
          gridTemplateColumns: `repeat(${dims.w}, 0.75rem)`,
          gridTemplateRows: `repeat(${dims.h}, 0.75rem)`,
        }"
      >
        <template v-for="r in dims.h" :key="r">
          <div
            v-for="c in dims.w"
            :key="c"
            class="rounded-[2px]"
            :class="filled.has(`${r - 1},${c - 1}`) ? 'bg-current' : 'bg-transparent'"
          />
        </template>
      </div>
    </button>
    <button
      v-if="count"
      type="button"
      class="badge badge-secondary absolute -right-1 -top-1 z-10 cursor-pointer font-bold"
      aria-label="Remove one"
      :disabled="disabled"
      @click.stop="$emit('remove')"
    >
      {{ count }}&times;
    </button>
  </div>
</template>
