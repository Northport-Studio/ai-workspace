import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// The example uses Pane through its package exports (`@yard/pane/pane.css`, `@yard/pane/icons.svg?url`, ...).
// Every export of ../../package.json becomes an alias onto the file in this repo, so nothing has to be installed
// or linked. The repo root is also allowed for the dev server, since the files live outside this directory.
const repoRoot = decodeURIComponent(new URL('../..', import.meta.url).pathname);
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, string>;
};

export const paneAliases = Object.entries(pkg.exports)
  // Longest first, so `./tokens.json` wins over `./tokens`.
  .sort(([a], [b]) => b.length - a.length)
  .map(([sub, file]) => ({
    find: new RegExp(`^${(pkg.name + sub.slice(1)).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?=\\?|$)`),
    replacement: repoRoot + file.slice(2),
  }));

export default defineConfig({
  base: './',
  plugins: [svelte()],
  resolve: { alias: paneAliases },
  server: { fs: { allow: [repoRoot] } },
});
