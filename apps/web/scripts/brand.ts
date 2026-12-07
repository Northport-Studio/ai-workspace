/**
 * Renders the brand assets from the logo (packages/shared/ui/logo-art.ts): the SVG and PNG icons for browsers and
 * home screens, the email logo, and the 1200 × 630 card shown when a link is shared. The mark is its own dusk tile,
 * so it reads on light and dark browser tabs alike.
 * Run after changing the logo or the tagline:
 *
 *   bun apps/web/scripts/brand.ts        (CHROMIUM_PATH picks the browser)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { MARK, WORD, type BrandColour } from "../../../packages/shared/ui/logo-art.ts";

const out = join(import.meta.dir, "..", "static");

/** Backyard '86, as tokens.css has them (`--brand-*`). */
const BRAND: Record<BrandColour, string> = {
	sun: "#F7C548",
	orange: "#F28C28",
	tomato: "#E2552E",
	lichen: "#C6DD5E",
	turf: "#6BA34A",
	pine: "#2F6B3A",
	cream: "#F4EAD2",
	ink: "#1E2421",
	dusk: "#2B4F5C",
};
/** The stone frame's granite (`--surface` in `.frame-stone`), the card's ground. */
const GRANITE = BRAND.ink;

const bands = (list: readonly { y: number; h: number; colour: BrandColour }[], x = 0, w = MARK.size) =>
	list.map((b) => `<rect x="${x}" y="${b.y}" width="${w}" height="${b.h}" fill="${BRAND[b.colour]}"/>`).join("");

/**
 * The mark's art on its 64-unit grid. `pad` is the room around the tile, in mark units; `square` draws the tile
 * without rounded corners (home-screen icons, which the system masks itself).
 */
function markSvg(px: number, { pad = 0, square = false, fence = px >= MARK.fenceFrom, id = "m" } = {}) {
	const side = MARK.size + pad * 2;
	const tile = BRAND[MARK.tile];
	const fenceArt = fence
		? `<rect x="${MARK.fenceRail.x}" y="${MARK.fenceRail.y}" width="${MARK.fenceRail.w}" height="${MARK.fenceRail.h}" fill="${tile}"/>` +
			MARK.pickets.map((d) => `<path d="${d}" fill="${tile}"/>`).join("")
		: "";
	// Padded icons fill the whole square with the sky and lawn, so the art bleeds to the edge.
	const bleed = pad > 0;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${side} ${side}" width="${px}" height="${px}">
<defs><clipPath id="${id}t"><rect x="${-pad}" y="${-pad}" width="${side}" height="${side}" rx="${square ? 0 : MARK.radius + pad / 2}"/></clipPath><clipPath id="${id}s"><circle cx="${MARK.sun.cx}" cy="${MARK.sun.cy}" r="${MARK.sun.r}"/></clipPath></defs>
<g clip-path="url(#${id}t)"><rect x="${-pad}" y="${-pad}" width="${side}" height="${side}" fill="${tile}"/>
<g clip-path="url(#${id}s)">${bands(MARK.sunBands)}</g>${fenceArt}${bands(
		bleed ? MARK.lawnBands.map((b, i, all) => (i === all.length - 1 ? { ...b, h: b.h + pad } : b)) : MARK.lawnBands,
		-pad,
		side,
	)}</g></svg>`;
}

/** The wordmark: YARD slanted on its tomato shadow. */
const wordSvg = (height: number, colour = BRAND.cream) => {
	const width = Math.round((height * WORD.viewWidth) / WORD.viewHeight);
	const path = (fill: string, t = "") => `<path d="${WORD.d}"${t} fill="${fill}" stroke="${fill}"/>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${WORD.viewBox}" width="${width}" height="${height}"><g transform="skewX(${WORD.skew})" fill-rule="evenodd" stroke-linejoin="round" stroke-width="${WORD.round}">${path(BRAND.tomato, ` transform="translate(${WORD.drop} ${WORD.drop})"`)}${path(colour)}</g></svg>`;
};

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

/** The share card's sunset: the mark's sun, large, setting into lawn stripes across the card. */
const stripeRows = [BRAND.sun, BRAND.orange, BRAND.tomato, BRAND.lichen, BRAND.turf, BRAND.pine];
const cardArt = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" style="position:absolute;inset:0">
<defs><clipPath id="cs"><circle cx="960" cy="470" r="250"/></clipPath></defs>
<g clip-path="url(#cs)"><rect x="700" y="220" width="520" height="96" fill="${BRAND.sun}"/><rect x="700" y="328" width="520" height="52" fill="${BRAND.orange}"/><rect x="700" y="400" width="520" height="32" fill="${BRAND.tomato}"/></g>
<rect x="0" y="470" width="1200" height="160" fill="${BRAND.pine}"/>
${stripeRows.slice(3).map((c, i) => `<rect x="0" y="${470 + i * 40}" width="1200" height="28" fill="${c}"/>`).join("")}
</svg>`;

/** One-colour versions (stamps, embossing, a fax): the stripes of the sun and the lawn, gaps left open. */
const markMono = (colour: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><defs><clipPath id="s"><circle cx="${MARK.sun.cx}" cy="${MARK.sun.cy}" r="${MARK.sun.r}"/></clipPath></defs><g fill="${colour}"><g clip-path="url(#s)">${MARK.sunBands.map((b) => `<rect x="0" y="${b.y}" width="64" height="${b.h}"/>`).join("")}</g>${MARK.lawnBands.map((b, i) => `<rect x="${4 + i * 4}" y="${b.y + 2}" width="${56 - i * 8}" height="${b.h - 3}" rx="${(b.h - 3) / 2}"/>`).join("")}</g></svg>`;
/** The horizontal lockup: the mark, then the wordmark, on a line. `word` is the letters' colour. */
const lockup = (word: string) => {
	const h = 64;
	const ww = Math.round((50 * WORD.viewWidth) / WORD.viewHeight);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${h + 16 + ww} ${h}" width="${h + 16 + ww}" height="${h}">${markSvg(64, { id: "l" }).replace("<svg ", '<svg x="0" y="0" ')}${wordSvg(50, word).replace("<svg ", `<svg x="${h + 16}" y="7" `)}</svg>`;
};

// The master vectors for print, slides and partners (docs/design/brand/).
const kit = join(import.meta.dir, "..", "..", "..", "docs", "design", "brand");
mkdirSync(kit, { recursive: true });
const KIT: Record<string, string> = {
	"yard-mark.svg": markSvg(64, { fence: true }),
	"yard-mark-small.svg": markSvg(24, { fence: false }),
	"yard-mark-mono.svg": markMono(BRAND.ink),
	"yard-wordmark-cream.svg": wordSvg(118, BRAND.cream),
	"yard-wordmark-ink.svg": wordSvg(118, BRAND.ink),
	"yard-lockup-on-dark.svg": lockup(BRAND.cream),
	"yard-lockup-on-light.svg": lockup(BRAND.ink),
};
for (const [name, svg] of Object.entries(KIT)) {
	writeFileSync(join(kit, name), `${svg.replace(/\n/g, "")}\n`);
	console.log(`wrote docs/design/brand/${name}`);
}

// favicon.svg and the small sizes: the rounded tile, so the mark stays large in a tab. Home-screen icons are square
// and keep the sun inside the middle 80% (a maskable icon may be cut to a circle).
writeFileSync(join(out, "favicon.svg"), markSvg(64, { fence: true }).replace(/\n/g, ""));
console.log("wrote static/favicon.svg");
await shot("favicon-32.png", 32, 32, markSvg(32, { fence: false }), true);
await shot("email-logo.png", 96, 96, markSvg(96), true);
await shot("apple-touch-icon.png", 180, 180, markSvg(180, { pad: 6, square: true }));
await shot("icon-192.png", 192, 192, markSvg(192, { pad: 7, square: true }));
await shot("icon-512.png", 512, 512, markSvg(512, { pad: 7, square: true }));
await shot(
	"og.png",
	1200,
	630,
	`<div style="position:relative;width:100%;height:100%;box-sizing:border-box;padding:72px 88px;font-family:'Atkinson Hyperlegible Next',system-ui,sans-serif;color:${BRAND.cream};background:${GRANITE};overflow:hidden">
		${cardArt}
		<div style="position:relative;display:flex;align-items:center;gap:22px">${markSvg(72, { id: "og" })}${wordSvg(64)}</div>
		<div style="position:relative;margin-top:48px;font-size:52px;font-weight:700;line-height:1.15;max-width:640px">Plan a change together. A coding agent builds it in its own container.</div>
		<div style="position:absolute;left:88px;bottom:28px;font-size:28px;font-weight:700;color:${BRAND.cream}">useyard.app</div>
	</div>`,
);
await browser.close();
