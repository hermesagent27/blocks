import tailwindcss from "@tailwindcss/vite";

import pkg from "./package.json";
// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  runtimeConfig: {
    // Private (server-only); set NUXT_GITHUB_TOKEN in the environment.
    githubToken: "",
    githubRepo: "hermesagent27/blocks",
    githubBranch: "main",
    githubShapesPath: "data/shapes.json",
    public: { appVersion: pkg.version },
  },
  devtools: { enabled: true },
  modules: [
    "@nuxt/eslint",
    "@nuxt/hints",
    "@nuxt/icon",
    "@nuxtjs/color-mode",
  ],
  colorMode: {
    preference: "system",
    fallback: "light",
  },
  css: ["~/assets/css/main.css"],
  eslint: {
    config: {
      standalone: false,
    },
  },
  vite: {
    plugins: [
      tailwindcss(),
    ],
  },
});
