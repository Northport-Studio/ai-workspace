/**
 * Full-page screenshots of capture targets at desktop and mobile sizes.
 *
 *   bun apps/web/scripts/capture.ts --all
 *   bun apps/web/scripts/capture.ts --target design-system [--base-url http://localhost:5173]
 *
 * `--split` also writes one image per `[data-component]` element, which is
 * how individual components on /design-system are reviewed.
 *
 * Without --base-url it serves the production build (`bun run build:web`
 * first). Output goes to .context/visual-review/<runId>/ with a manifest.
 * Fails on console errors or horizontal overflow, so a plausible-looking
 * screenshot of a broken page cannot slip through.
 *
 * Set CHROMIUM_PATH to use a system Chromium instead of Playwright's download.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { CAPTURE_TARGETS, VIEWPORTS } from "../src/lib/catalog/targets.ts";
import { serveBuild } from "./serve.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
	const i = args.indexOf(`--${name}`);
	return i > -1 ? args[i + 1] : undefined;
};

const root = join(import.meta.dir, "..", "..", "..");
const runId = opt("run") ?? new Date().toISOString().replace(/[:.]/g, "-");
const outDir = opt("out") ?? join(root, ".context", "visual-review", runId);
const only = opt("target");
const viewportFilter = opt("viewport");
const targets = CAPTURE_TARGETS.filter((t) => !t.needsStack && (args.includes("--all") || !only || t.id === only));
if (only && targets.length === 0) {
	console.error(`unknown target "${only}". Known: ${CAPTURE_TARGETS.map((t) => t.id).join(", ")}`);
	process.exit(1);
}

let baseUrl = opt("base-url");
let server: ReturnType<typeof serveBuild> | undefined;
if (!baseUrl) {
	server = serveBuild(join(import.meta.dir, "..", "build"), 0);
	baseUrl = `http://localhost:${server.port}`;
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({
	executablePath: process.env.CHROMIUM_PATH || undefined,
	args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars"],
});

interface Shot {
	target: string;
	viewport: string;
	file: string;
	consoleErrors: string[];
	overflowPx: number;
}
const shots: Shot[] = [];

for (const target of targets) {
	for (const viewport of VIEWPORTS) {
		if (viewportFilter && viewport.id !== viewportFilter) continue;
		const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
		const page = await context.newPage();
		const consoleErrors: string[] = [];
		page.on("console", (msg) => {
			if (msg.type() === "error") consoleErrors.push(msg.text());
		});
		page.on("pageerror", (err) => consoleErrors.push(String(err)));
		await page.goto(baseUrl + target.path, { waitUntil: "networkidle" });
		await page.waitForSelector(target.waitFor, { timeout: 15_000 });
		await page.evaluate(() => document.fonts.ready);
		const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		const file = `${target.id}.${viewport.id}.png`;
		await page.screenshot({ path: join(outDir, file), fullPage: true });
		if (args.includes("--split")) {
			const dir = join(outDir, `${target.id}.${viewport.id}`);
			mkdirSync(dir, { recursive: true });
			for (const el of await page.locator("[data-component]").all()) {
				const name = await el.getAttribute("data-component");
				await el.screenshot({ path: join(dir, `${name}.png`) });
			}
		}
		shots.push({ target: target.id, viewport: viewport.id, file, consoleErrors, overflowPx });
		await context.close();
	}
}

await browser.close();
server?.stop(true);

writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify({ runId, baseUrl, shots }, null, 2)}\n`);
writeFileSync(join(root, ".context", "visual-review", "latest.json"), `${JSON.stringify({ runId, dir: outDir }, null, 2)}\n`);

const failed = shots.filter((s) => s.consoleErrors.length > 0 || s.overflowPx > 1);
for (const s of shots) {
	const flags = [s.consoleErrors.length ? `${s.consoleErrors.length} console error(s)` : "", s.overflowPx > 1 ? `overflows by ${s.overflowPx}px` : ""].filter(Boolean);
	console.log(`${flags.length ? "✗" : "✓"} ${s.file}${flags.length ? `  — ${flags.join(", ")}` : ""}`);
	for (const e of s.consoleErrors.slice(0, 3)) console.log(`    ${e}`);
}
console.log(`\n${shots.length} screenshot(s) in ${outDir}`);
if (failed.length) process.exit(1);
