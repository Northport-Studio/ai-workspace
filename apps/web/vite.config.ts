import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Hosted by Yard, the dev server answers at `<app>-<workspace>.<domain>`. Yard injects every domain its apps may be
// served under (the runner's verified domains and the public edge's) as YARD_HOSTING_DOMAINS; a leading dot allows
// the domain and every subdomain of it. npsruntime.com, the runtime domain Yard hosts apps under, is always allowed,
// so the app answers there even when it was started without those variables.
const hostingDomains = (process.env.YARD_HOSTING_DOMAINS ?? process.env.YARD_HOSTING_DOMAIN ?? "")
	.split(",")
	.map((d) => d.trim().replace(/^\.+/, ""))
	.filter(Boolean);
const allowedHosts = [...new Set(["npsruntime.com", ...hostingDomains])].map((d) => `.${d}`);

// The web app is a static SPA. It calls the API origin directly (CORS +
// cookies); there is deliberately no dev proxy and no server-side route.
export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter({ fallback: "200.html" }),
			// A content security policy in the page itself, so it holds on any static host. Scripts are
			// only the app's own files plus the one inline bootstrap, allowed by its hash; where the app
			// may connect is set by the host's headers (see deploy/Caddyfile.web), since the API origin
			// is only known at run time.
			csp: {
				mode: "hash",
				directives: {
					"script-src": ["self"],
					"worker-src": ["self", "blob:"],
					// Frames: the app's own pages, PDF previews (blob:) and the web pages link blocks show ("Show page").
					// Plain http is listed for local development; deploy/Caddyfile.web allows https pages only.
					"frame-src": ["self", "blob:", "https:", "http:"],
					"object-src": ["none"],
					"base-uri": ["self"],
				},
			},
		}),
	],
	// The legal pages are built from docs/legal at the repository root.
	server: { port: 5173, strictPort: true, allowedHosts, fs: { allow: ["../.."] } },
	preview: { port: 4173, strictPort: true, allowedHosts },
});
