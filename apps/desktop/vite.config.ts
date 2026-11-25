import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Yard for desktop's window: static pages `yard desktop --ui dist` serves on 127.0.0.1 (apps/runner/src/desktop/).
// The Tauri shell (src-tauri) only opens a window on that address.
export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	resolve: { alias: { "#lib": new URL("./src/lib", import.meta.url).pathname } },
	build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
	server: { port: 5180, strictPort: true },
});
