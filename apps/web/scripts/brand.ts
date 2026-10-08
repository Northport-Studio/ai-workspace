/**
 * Renders the raster brand assets from the logo mark: PNG icons for browsers
 * and home screens, and the 1200 × 630 card shown when a link is shared.
 * Run after changing the mark or the tagline:
 *
 *   bun apps/web/scripts/brand.ts        (CHROMIUM_PATH picks the browser)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = join(import.meta.dir, "..", "static");
const LIT = [1, 0, 1, 0, 1, 0, 0, 1, 0];
/** The one-colour mark, as Logo.svelte draws it, in the light theme's accent. */
const mark = (size: number, color = "#C2410C") =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="${color}">${LIT.map(
		(lit, i) => `<rect x="${1.5 + (i % 3) * 7.5}" y="${1.5 + Math.floor(i / 3) * 7.5}" width="6" height="6" rx="1.6"${lit ? "" : ' opacity=".42"'}/>`,
	).join("")}</svg>`;

/** The product font, inlined so the card renders the same on any machine. */
const fontDir = join(import.meta.dir, "..", "..", "..", "packages", "shared", "node_modules", "@fontsource", "atkinson-hyperlegible-next", "files");
const font = (weight: number) =>
	`@font-face{font-family:"Atkinson Hyperlegible Next";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(join(fontDir, `atkinson-hyperlegible-next-latin-${weight}-normal.woff2`)).toString("base64")}) format("woff2")}`;
const FONTS = `<style>${font(400)}${font(700)}</style>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });

async function shot(name: string, width: number, height: number, html: string, transparent = false) {
	const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
	await page.setContent(`<!doctype html><html><body style="margin:0;width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;${transparent ? "" : "background:#ffffff;"}">${FONTS}${html}</body></html>`);
	await page.screenshot({ path: join(out, name), omitBackground: transparent });
	await page.close();
	console.log(`wrote static/${name}`);
}

// Small sizes keep the mark edge to edge on a transparent ground; home-screen icons sit on the light ground with room around them.
await shot("favicon-32.png", 32, 32, mark(32), true);
await shot("apple-touch-icon.png", 180, 180, mark(124));
await shot("icon-192.png", 192, 192, mark(132));
await shot("icon-512.png", 512, 512, mark(330));
await shot(
	"og.png",
	1200,
	630,
	`<div style="width:100%;height:100%;box-sizing:border-box;padding:80px 88px;display:flex;flex-direction:column;justify-content:space-between;font-family:'Atkinson Hyperlegible Next',system-ui,sans-serif;color:#1a1a19;background:#ffffff">
		<div style="display:flex;align-items:center;gap:18px;font-size:44px;font-weight:700">${mark(56)}Yard</div>
		<div>
			<div style="font-size:64px;font-weight:700;line-height:1.15;max-width:1000px">A shared workspace where your team plans a change and a coding agent builds it in its own container.</div>
			<div style="margin-top:28px;font-size:30px;color:#595956">useyard.app</div>
		</div>
	</div>`,
);
await browser.close();
