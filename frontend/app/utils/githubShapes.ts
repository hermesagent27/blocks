// app/utils/githubShapes.ts
import type { GameId, ShapeDef } from "./games";

export type ShapeSets = Record<GameId, ShapeDef[]>;

/** Shapes committed in the repo are the source of truth; the server holds the GitHub token. */
export async function loadShapes(): Promise<ShapeSets | null> {
  try {
    return await $fetch<ShapeSets>("/api/shapes");
  }
  catch {
    return null;
  }
}

export async function saveShapes(sets: ShapeSets): Promise<void> {
  await $fetch("/api/shapes", { method: "PUT", body: sets });
}
