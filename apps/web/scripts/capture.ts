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
 * first). Output goes to test-results/screenshots/<runId>/ (not tracked) with a manifest.
 * Fails on console errors or horizontal overflow, so a plausible-looking
 * screenshot of a broken page cannot slip through.
 *
 * `--stack` also boots the API in-process on a free port (in-memory
 * Postgres), points the served build at it, seeds the demo org and captures
 * the targets that need a signed-in session.
 *
 * Set CHROMIUM_PATH to use a system Chromium instead of Playwright's download.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { CAPTURE_TARGETS, THEMES, VIEWPORTS } from "../src/lib/catalog/targets.ts";
import type { Seeded } from "./seed.ts";
import { servePreviewFixture } from "./preview-fixture.ts";
import { serveBuild } from "./serve.ts";
import { bootDemoStack, type DemoStack } from "./stack.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
	const i = args.indexOf(`--${name}`);
	return i > -1 ? args[i + 1] : undefined;
};

const root = join(import.meta.dir, "..", "..", "..");
const runId = opt("run") ?? new Date().toISOString().replace(/[:.]/g, "-");
const outDir = opt("out") ?? join(root, "test-results", "screenshots", runId);
/** One target id, or several separated by commas. */
const only = opt("target");
const wanted = only ? new Set(only.split(",")) : null;
const viewportFilter = opt("viewport");
/** `light` or `dark`; both without it. */
const themeFilter = opt("theme");
/** `--marketing`: only the marketing page's screenshots, written to apps/web/static/marketing/ (needs the stack). */
const marketing = args.includes("--marketing");
const withStack = args.includes("--stack") || marketing;
const targets = CAPTURE_TARGETS.filter((t) => (marketing ? !!t.marketing : !t.marketing) && (withStack || !t.needsStack) && (marketing || args.includes("--all") || !wanted || wanted.has(t.id)));
if (only && targets.length === 0) {
	console.error(`unknown target "${only}". Known: ${CAPTURE_TARGETS.map((t) => t.id).join(", ")}`);
	process.exit(1);
}

const webConfig: { apiUrl?: string } = {};
let baseUrl = opt("base-url");
let server: ReturnType<typeof serveBuild> | undefined;
if (!baseUrl) {
	server = serveBuild(join(import.meta.dir, "..", "build"), 0, webConfig);
	baseUrl = `http://localhost:${server.port}`;
}

let seeded: Seeded | undefined;
let stack: DemoStack | undefined;
if (withStack) {
	stack = await bootDemoStack({ webUrl: baseUrl, apiPort: Number(opt("api-port") ?? 0) || undefined });
	// The served build reads the API origin from /config.js.
	webConfig.apiUrl = stack.apiUrl;
	seeded = stack.seeded;
}

// A page for link blocks to preview, for the targets that put its address (`{fixture}`) on a canvas.
const fixture = withStack && targets.some((t) => t.steps?.some((step) => step.fill?.[1].includes("{fixture}"))) ? servePreviewFixture() : undefined;

mkdirSync(outDir, { recursive: true });
if (marketing) mkdirSync(join(root, "apps", "web", "static", "marketing"), { recursive: true });
const browser = await chromium.launch({
	executablePath: process.env.CHROMIUM_PATH || undefined,
	args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars"],
});

interface Shot {
	target: string;
	viewport: string;
	theme: string;
	file: string;
	consoleErrors: string[];
	overflowPx: number;
}
const shots: Shot[] = [];

for (const target of targets) {
	for (const viewport of VIEWPORTS) {
	for (const theme of THEMES) {
		if ((viewportFilter && viewport.id !== viewportFilter) || (target.only && target.only !== viewport.id) || (themeFilter && theme !== themeFilter)) continue;
		const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1, colorScheme: theme });
		if (seeded && target.as) {
			const [name, value] = seeded.cookies[target.as].split("=");
			await context.addCookies([{ name: name!, value: value!, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
		}
		const page = await context.newPage();
		const consoleErrors: string[] = [];
		page.on("console", (msg) => {
			if (msg.type() === "error") consoleErrors.push(msg.text());
		});
		page.on("pageerror", (err) => consoleErrors.push(String(err)));
		const path = target.path.replace(":org", seeded?.org.slug ?? "").replace(":workspace", seeded?.workspace?.slug ?? "").replace(":container", seeded?.container?.slug ?? "").replace(":inviteToken", seeded?.inviteUrl.split("/invite/")[1] ?? "");
		// Stand-in API answers (see `mocks` in targets.ts), with the CORS headers a credentialed cross-origin call needs.
		for (const mock of target.mocks ?? []) {
			const pattern = new RegExp(mock.path);
			await page.route(
				(url) => pattern.test(url.pathname) && (mock.query === undefined || (mock.query === "" ? url.search === "" : url.search.includes(mock.query))),
				(route) =>
					route.request().method() === (mock.method ?? "GET")
						? route.fulfill({ status: mock.status ?? 200, contentType: "application/json", body: JSON.stringify(mock.body), headers: { "access-control-allow-origin": new URL(baseUrl!).origin, "access-control-allow-credentials": "true" } })
						: route.fallback(),
			);
		}
		await page.goto(baseUrl + path, { waitUntil: "networkidle" });
		for (const step of target.steps ?? []) {
			if (step.click) await page.click(step.click.replace("{viewport}", viewport.id));
			if (step.clickIfPresent && (await page.locator(step.clickIfPresent).count()) > 0) await page.click(step.clickIfPresent);
			if (step.shiftClick) await page.click(step.shiftClick.replace("{viewport}", viewport.id), { modifiers: ["Shift"] });
			if (step.ctrlClick) await page.click(step.ctrlClick.replace("{viewport}", viewport.id), { modifiers: ["Control"] });
			if (step.rightClick) await page.click(step.rightClick, { button: "right" });
			if (step.press) await page.keyboard.press(step.press);
			if (step.hover) await page.hover(step.hover);
			if (step.fill) await page.fill(step.fill[0], step.fill[1].replace("{viewport}", viewport.id).replace("{fixture}", fixture?.url ?? ""));
			if (step.waitFor) await page.waitForSelector(step.waitFor.replace("{viewport}", viewport.id), { timeout: 15_000 });
			if (step.gone) await page.waitForSelector(step.gone, { state: "detached", timeout: 15_000 });
		}
		await page.waitForSelector(target.waitFor, { timeout: target.marketing ? 120_000 : 15_000 });
		await page.evaluate(() => document.fonts.ready);
		const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		const file = `${target.id}.${viewport.id}.${theme}.png`;
		await page.screenshot({ path: join(outDir, file), fullPage: !target.marketing });
		// Marketing shots go where the site serves them from; the page itself drops the mouse first.
		if (target.marketing) {
			await page.mouse.move(0, 0);
			await page.screenshot({ path: join(root, "apps", "web", "static", "marketing", `${target.marketing}-${theme}.png`) });
		}
		if (args.includes("--split")) {
			const dir = join(outDir, `${target.id}.${viewport.id}.${theme}`);
			mkdirSync(dir, { recursive: true });
			for (const el of await page.locator("[data-component]").all()) {
				const name = await el.getAttribute("data-component");
				await el.screenshot({ path: join(dir, `${name}.png`) });
			}
		}
		shots.push({ target: target.id, viewport: viewport.id, theme, file, consoleErrors, overflowPx });
		await context.close();
	}
	}
}

await browser.close();
server?.stop(true);
await stack?.stop();
await fixture?.stop();

writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify({ runId, baseUrl, shots }, null, 2)}\n`);
mkdirSync(join(root, "test-results", "screenshots"), { recursive: true });
writeFileSync(join(root, "test-results", "screenshots", "latest.json"), `${JSON.stringify({ runId, dir: outDir }, null, 2)}\n`);

const failed = shots.filter((s) => s.consoleErrors.length > 0 || s.overflowPx > 1);
for (const s of shots) {
	const flags = [s.consoleErrors.length ? `${s.consoleErrors.length} console error(s)` : "", s.overflowPx > 1 ? `overflows by ${s.overflowPx}px` : ""].filter(Boolean);
	console.log(`${flags.length ? "✗" : "✓"} ${s.file}${flags.length ? `  — ${flags.join(", ")}` : ""}`);
	for (const e of s.consoleErrors.slice(0, 3)) console.log(`    ${e}`);
}
console.log(`\n${shots.length} screenshot(s) in ${outDir}`);
if (failed.length) process.exit(1);
