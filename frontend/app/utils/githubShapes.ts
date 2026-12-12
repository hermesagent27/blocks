// app/utils/githubShapes.ts
import type { GameId, ShapeDef } from "./games";

export type ShapeSets = Record<GameId, ShapeDef[]>;

const REPO = "hermesagent27/blocks";
const BRANCH = "main";
const PATH = "data/shapes.json";
const URL = `https://api.github.com/repos/${REPO}/contents/${PATH}`;

function headers(token: string, accept = "application/vnd.github+json") {
  return {
    Accept: accept,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Shapes committed in the repo are the source of truth. Returns null if unavailable. */
export async function loadShapes(token: string): Promise<ShapeSets | null> {
  try {
    const res = await fetch(`${URL}?ref=${BRANCH}`, {
      headers: headers(token, "application/vnd.github.raw+json"),
      cache: "no-store",
    });
    return res.ok ? await res.json() as ShapeSets : null;
  }
  catch {
    return null;
  }
}

/** Commit the shape sets to the repo via the GitHub contents API. */
export async function saveShapes(sets: ShapeSets, token: string): Promise<void> {
  const head = await fetch(`${URL}?ref=${BRANCH}`, { headers: headers(token), cache: "no-store" });
  const sha = head.ok ? (await head.json() as { sha: string }).sha : undefined;
  if (!head.ok && head.status !== 404)
    throw new Error(`GitHub ${head.status}`);
  const res = await fetch(URL, {
    method: "PUT",
    headers: { ...headers(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Update shapes",
      branch: BRANCH,
      sha,
      content: btoa(`${JSON.stringify(sets, null, 2)}\n`),
    }),
  });
  if (!res.ok)
    throw new Error(`GitHub ${res.status}`);
}
