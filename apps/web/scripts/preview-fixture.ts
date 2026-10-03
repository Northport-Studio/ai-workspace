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
 * Serves `/article` (the page; any site may frame it), `/cover.png` (its picture), `/plain` (a page that says
 * nothing about itself) and `/private` (a page that refuses frames: `X-Frame-Options: DENY` and
 * `frame-ancestors 'none'`, for a link block's "Show page").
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
			if (path === "/private") {
				const html = `<!doctype html><html><head><title>Northport admin</title><meta property="og:site_name" content="Northport Admin"><meta property="og:title" content="Northport admin"></head><body>Private.</body></html>`;
				return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'" } });
			}
			if (path === "/plain") return new Response("<!doctype html><html><head></head><body>Nothing to see.</body></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
			if (path !== "/article") return new Response("not found", { status: 404 });
			const html = `<!doctype html><html><head>
<title>${page.title} | page title</title>
<meta property="og:site_name" content="${page.site}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${page.description}">
<meta property="og:image" content="/cover.png">
</head><body style="margin:0;font:15px/1.6 system-ui,sans-serif;background:#f6f4ef;color:#22212a">
<header style="padding:14px 22px;background:#22212a;color:#f6f4ef;font-weight:600">${page.site}</header>
<main style="padding:18px 22px"><h1 style="margin:0 0 8px;font-size:22px" data-fixture-title>${page.title}</h1><p style="margin:0 0 12px">${page.description}</p>
<p style="margin:0"><button type="button" data-fixture-button onclick="this.textContent='Clicked'">Try it</button> <a href="/plain">Another page</a></p></main>
</body></html>`;
			return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
		},
	});
	return { url: `http://127.0.0.1:${server.port}`, page, stop: () => server.stop(true) };
}
