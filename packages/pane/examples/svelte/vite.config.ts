import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
// The app imports pane.css, fonts and the icon sprite from the repo root.
const repoRoot = decodeURIComponent(new URL('../..', import.meta.url).pathname);

export default defineConfig({
  base: './',
  plugins: [svelte()],
  server: { fs: { allow: [repoRoot] } },
});
