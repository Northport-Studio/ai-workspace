/**
 * Renders the raster brand assets from the logo mark: PNG icons for browsers
 * and home screens, and the 1200 × 630 card shown when a link is shared.
 * Run after changing the mark or the tagline:
 *
 *   bun apps/web/scripts/brand.ts        (CHROMIUM_PATH picks the browser)
 */
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = join(import.meta.dir, "..", "static");
const LIT = [1, 0, 1, 0, 1, 0, 0, 1, 0];
const mark = (size: number) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">${LIT.map(
		(lit, i) => `<rect x="${4.5 + (i % 3) * 14}" y="${4.5 + Math.floor(i / 3) * 14}" width="11" height="11" rx="3" fill="#9d7cff"${lit ? "" : ' opacity=".24"'}/>`,
	).join("")}</svg>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });

async function shot(name: string, width: number, height: number, html: string, transparent = false) {
	const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
	await page.setContent(`<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;${transparent ? "" : "background:#0b0a0f;"}">${html}</body></html>`);
	await page.screenshot({ path: join(out, name), omitBackground: transparent });
	await page.close();
	console.log(`wrote static/${name}`);
}

// Small sizes keep the mark edge to edge on a transparent ground; home-screen icons sit on the app's dark ground with room around them.
await shot("favicon-32.png", 32, 32, mark(32), true);
await shot("apple-touch-icon.png", 180, 180, mark(124));
await shot("icon-192.png", 192, 192, mark(132));
await shot("icon-512.png", 512, 512, mark(330));
await shot(
	"og.png",
	1200,
	630,
	`<div style="width:100%;height:100%;box-sizing:border-box;padding:84px 88px;display:flex;flex-direction:column;justify-content:space-between;font-family:Geist,Inter,system-ui,sans-serif;color:#ecebf2;background:radial-gradient(900px 500px at 78% -10%, rgba(124,92,240,.34), transparent 62%)">
		<div style="display:flex;align-items:center;gap:20px;font-size:40px;font-weight:600;letter-spacing:-.01em">${mark(64)}Yard</div>
		<div>
			<div style="font-size:74px;font-weight:600;line-height:1.04;letter-spacing:-.04em;max-width:960px">A shared canvas for everyone working on the product</div>
			<div style="margin-top:28px;font-size:28px;color:#a3a1ae">A workspace for your team and its coding agents · useyard.app</div>
		</div>
	</div>`,
);
await browser.close();
