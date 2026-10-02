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
 * `--stack` also boots the API in-process on a free port (in-memory
 * Postgres), points the served build at it, seeds the demo org and captures
 * the targets that need a signed-in session.
 *
 * Set CHROMIUM_PATH to use a system Chromium instead of Playwright's download.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { CAPTURE_TARGETS, VIEWPORTS } from "../src/lib/catalog/targets.ts";
import { seed, seedWorkspace, type Seeded } from "./seed.ts";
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
const withStack = args.includes("--stack");
const targets = CAPTURE_TARGETS.filter((t) => (withStack || !t.needsStack) && (args.includes("--all") || !only || t.id === only));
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
let api: { stop(): Promise<void> } | undefined;
let runner: { stop(): Promise<void> } | undefined;
if (withStack) {
	const apiSrc = join(import.meta.dir, "..", "..", "api", "src");
	const { bootApi } = await import(join(apiSrc, "index.ts"));
	const { loadEnv } = await import(join(apiSrc, "env.ts"));
	// The API needs its own public URL (upload links), so the port is chosen before it boots.
	let apiPort = Number(opt("api-port") ?? 0);
	if (!apiPort) {
		const probe = Bun.serve({ port: 0, fetch: () => new Response() });
		apiPort = probe.port!;
		await probe.stop(true);
	}
	const running = await bootApi({
		port: apiPort,
		env: loadEnv({ NODE_ENV: "test", WEB_ORIGINS: baseUrl, PUBLIC_WEB_URL: baseUrl, PUBLIC_API_URL: `http://localhost:${apiPort}`, HORUS_TEST_ENDPOINTS: "1" }),
	});
	api = running;
	// The served build reads the API origin from /config.js.
	webConfig.apiUrl = running.url;
	seeded = await seed(running.url, baseUrl);

	// One real runner (process driver, temp data dir) so pages show a live one next to an offline one.
	const runnerSrc = join(import.meta.dir, "..", "..", "runner", "src");
	const { Runner } = await import(join(runnerSrc, "runner.ts"));
	const { loadConfig } = await import(join(runnerSrc, "config.ts"));
	const dataDir = mkdtempSync(join(tmpdir(), "horus-capture-"));
	const instance = new Runner(loadConfig({ HORUS_DATA_DIR: dataDir, HORUS_RUNNER_DRIVER: "process", HORUS_UNSAFE_NO_ISOLATION: "1", HORUS_POSIX_MODE: "off", HORUS_BOX_IDLE_MINUTES: "0" }), {
		docTimings: { materializeMs: 100 },
	});
	await instance.connect(running.url, seeded.runners.online.token).waitUntilConnected(10_000);
	runner = instance;
	await seedWorkspace(seeded, baseUrl);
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
		const path = target.path.replace(":org", seeded?.org.slug ?? "").replace(":workspace", seeded?.workspace?.slug ?? "").replace(":inviteToken", seeded?.inviteUrl.split("/invite/")[1] ?? "");
		await page.goto(baseUrl + path, { waitUntil: "networkidle" });
		for (const step of target.steps ?? []) {
			if (step.click) await page.click(step.click);
			if (step.fill) await page.fill(step.fill[0], step.fill[1].replace("{viewport}", viewport.id));
			if (step.waitFor) await page.waitForSelector(step.waitFor, { timeout: 15_000 });
		}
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
await runner?.stop();
await api?.stop();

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
