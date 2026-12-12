// The app sits behind a password at a layer in front of it, so this route is only reachable by authenticated users.
import { Buffer } from "node:buffer";

export default defineEventHandler(async (event) => {
  const { token, url, branch } = githubConfig(event);
  if (!token)
    throw createError({ statusCode: 500, statusMessage: "NUXT_GITHUB_TOKEN is not configured" });

  const sets = await readBody(event);
  if (!sets || typeof sets !== "object" || Array.isArray(sets))
    throw createError({ statusCode: 400, statusMessage: "Invalid shapes payload" });

  const current = await $fetch<{ sha: string }>(`${url}?ref=${branch}`, {
    headers: githubHeaders(token),
  }).catch(() => null);

  await $fetch(url, {
    method: "PUT",
    headers: githubHeaders(token),
    body: {
      message: "Update shapes",
      branch,
      sha: current?.sha,
      content: Buffer.from(`${JSON.stringify(sets, null, 2)}\n`).toString("base64"),
    },
  }).catch(() => {
    throw createError({ statusCode: 502, statusMessage: "GitHub rejected the commit" });
  });
  return { ok: true };
});
