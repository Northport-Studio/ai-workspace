/**
 * A web page for link blocks to preview, served from this process: an
 * article with Open Graph tags and a picture. The runner of the demo stack
 * runs in-process and can reach it, and so can the browser, so the browser
 * journeys and the screenshot capture need no network.
 */
import { join } from "node:path";

export const PREVIEW_FIXTURE = {
	site: "Northport Handbook",
	title: "How we ship: bulk actions",
	description: "Select many assets, then delete, move or tag them in one go. What we learned shipping it, and what we would do differently.",
};

/**
 * Serves `/article` (the page), `/cover.png` (its picture) and `/plain` (a page that says nothing about itself).
 * `page` is what the article says right now: change it and the next read of the page sees the change.
 */
export function servePreviewFixture(): { url: string; page: typeof PREVIEW_FIXTURE; stop(): Promise<void> } {
	const page = { ...PREVIEW_FIXTURE };
	const cover = Bun.file(join(import.meta.dir, "..", "static", "og.png"));
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(req) {
			const path = new URL(req.url).pathname;
			if (path === "/cover.png") return new Response(cover, { headers: { "content-type": "image/png" } });
			if (path === "/plain") return new Response("<!doctype html><html><head></head><body>Nothing to see.</body></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
			if (path !== "/article") return new Response("not found", { status: 404 });
			const html = `<!doctype html><html><head>
<title>${page.title} | page title</title>
<meta property="og:site_name" content="${page.site}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${page.description}">
<meta property="og:image" content="/cover.png">
</head><body><h1>${page.title}</h1></body></html>`;
			return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});
	return { url: `http://127.0.0.1:${server.port}`, page, stop: () => server.stop(true) };
}
