// server/utils/githubShapes.ts
// Shapes are committed to the repo; the token comes from NUXT_GITHUB_TOKEN and never reaches the client.
import type { H3Event } from "h3";

const API = "https://api.github.com";

export function githubConfig(event: H3Event) {
  const { githubToken, githubRepo, githubBranch, githubShapesPath } = useRuntimeConfig(event);
  return {
    token: githubToken as string,
    url: `${API}/repos/${githubRepo}/contents/${githubShapesPath}`,
    branch: githubBranch as string,
  };
}

export function githubHeaders(token: string, accept = "application/vnd.github+json") {
  return {
    "Accept": accept,
    "User-Agent": "blocks-app",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
