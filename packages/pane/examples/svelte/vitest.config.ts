import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { paneAliases } from './vite.config';

// Component tests (`*.spec.ts`) in jsdom with @testing-library/svelte. `smoke.test.ts` is for `bun test`.
export default defineConfig({
  plugins: [svelte()],
  resolve: { alias: paneAliases, conditions: ['browser'] },
  test: { environment: 'jsdom', include: ['src/**/*.spec.ts'] },
});
