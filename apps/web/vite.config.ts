import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// The web app is a static SPA. It calls the API origin directly (CORS +
// cookies); there is deliberately no dev proxy and no server-side route.
export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter({ fallback: "200.html" }),
		}),
	],
	server: { port: 5173, strictPort: true },
	preview: { port: 4173, strictPort: true },
});
