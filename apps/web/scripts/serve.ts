/**
 * Serves the static build with the SPA fallback (`200.html`), the way a
 * static host does in production. Used by e2e and screenshot capture.
 *   bun apps/web/scripts/serve.ts [--port 4173]
 */
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "build");
const portArg = process.argv.indexOf("--port");
const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 4173;

export function serveBuild(dir: string, listenPort: number) {
	return Bun.serve({
		port: listenPort,
		async fetch(req) {
			const path = normalize(decodeURIComponent(new URL(req.url).pathname));
			if (path.includes("..")) return new Response("bad path", { status: 400 });
			for (const candidate of [path, `${path}.html`, join(path, "index.html")]) {
				const file = Bun.file(join(dir, candidate));
				if ((await file.exists()) && (await file.stat()).isFile()) {
					const immutable = candidate.includes("/_app/immutable/");
					return new Response(file, {
						headers: { "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" },
					});
				}
			}
			return new Response(Bun.file(join(dir, "200.html")), { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});
}

if (import.meta.main) {
	const server = serveBuild(root, port);
	console.log(JSON.stringify({ tag: "web_listening", url: `http://localhost:${server.port}` }));
}
