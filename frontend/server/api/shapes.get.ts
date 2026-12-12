export default defineEventHandler(async (event) => {
  const { token, url, branch } = githubConfig(event);
  try {
    return await $fetch(`${url}?ref=${branch}`, {
      headers: githubHeaders(token, "application/vnd.github.raw+json"),
      parseResponse: JSON.parse,
    });
  }
  catch {
    throw createError({ statusCode: 502, statusMessage: "Could not load shapes from GitHub" });
  }
});
