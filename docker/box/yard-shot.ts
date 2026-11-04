#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image (Node + playwright-core), not in any workspace tsconfig; the runner embeds it as a file.
/**
 * Screenshots from inside a box.
 *
 *   yard-shot url <url> [--viewport 1440x900] [--full-page] [--wait <ms>] -o <file.png>
 *   yard-shot file <file.html> [--viewport …] [--full-page] [--wait <ms>] -o <file.png>
 *   yard-shot dir <folder> [--path /index.html] [--viewport …] [--full-page] [--wait <ms>] -o <file.png>
 *   yard-shot screen -o <file.png>
 *
 * `url` renders the page in headless Chromium (http and https only: never
 * `file://`). `file` and `dir` serve a local file's folder, or a folder, on
 * 127.0.0.1 inside the box for as long as the picture takes, so relative
 * scripts, styles and images load as they would from a server. `screen` grabs the virtual
 * display (start one with `yard-display`). Prints one line of JSON:
 * `{ ok, path, width, height, view?, warnings: [] }`. `view` is a copy at most
 * 720 px wide, outside the task directory, for the agent to look at: a model reads a
 * picture's pixels as tokens, and this copy costs about a quarter of the full one.
 * Warnings name things worth
 * fixing before showing the result to anyone: a blank page, content wider
 * than the viewport, errors in the browser console.
 */
import { existsSync, mkdirSync, readFileSync, statfsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";

const args = process.argv.slice(2);
const mode = args[0];
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i > -1 ? args[i + 1] : undefined;
};
const out = flag("-o") ?? flag("--out");

function fail(message: string): never {
	console.log(JSON.stringify({ ok: false, error: message }));
	process.exit(1);
}

/** Width and height from a PNG's header. */
function pngSize(file: string): { width: number; height: number } {
	const head = readFileSync(file).subarray(0, 24);
	if (head.length < 24 || head.toString("latin1", 1, 4) !== "PNG") return { width: 0, height: 0 };
	return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

if (!["url", "file", "dir", "screen"].includes(mode) || !out)
	fail("usage: yard-shot url <url> | file <file.html> | dir <folder> [--path /index.html]  [--viewport WxH] [--full-page] [--wait ms] -o <file.png> | yard-shot screen -o <file.png>");
const target = resolve(out);
mkdirSync(dirname(target), { recursive: true });
const warnings: string[] = [];

/** Chromium wants a big `/dev/shm`; in a box with less than 512 MB it is told to use /tmp instead. */
function smallShm(): boolean {
	try {
		const fs = statfsSync("/dev/shm");
		return fs.blocks * fs.bsize < 512 * 1024 ** 2;
	} catch {
		return true;
	}
}

/**
 * Serves `root` on 127.0.0.1 (a port the kernel picks) for one picture. Only files under `root` are served; a folder
 * serves its index.html.
 */
function serveFolder(root: string) {
	const base = resolve(root);
	return Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req) {
			const path = decodeURIComponent(new URL(req.url).pathname);
			let file = resolve(base, `.${path}`);
			if (file !== base && !file.startsWith(base + sep)) return new Response("not found", { status: 404 });
			if (existsSync(file) && statSync(file).isDirectory()) file = resolve(file, "index.html");
			// The browser asks for one on its own; a folder without one is not an error in the page.
			if (!existsSync(file) && path === "/favicon.ico") return new Response(null, { status: 204 });
			if (!existsSync(file)) return new Response("not found", { status: 404 });
			return new Response(Bun.file(file));
		},
	});
}

/** Renders `url` in headless Chromium into `target`, with the page's warnings. `ticketed`: ask Yard for a team app's sign-in. */
async function shoot(url: string, ticketed: boolean, label = url) {
	const [w, h] = (flag("--viewport") ?? "1440x900").split("x").map(Number);
	if (!w || !h) fail("--viewport must look like 1440x900");

	// playwright-core is installed globally in the box image; NODE_PATH points at it.
	let chromium: typeof import("playwright-core").chromium;
	try {
		({ chromium } = await import("playwright-core"));
	} catch {
		const roots = [...(process.env.NODE_PATH ?? "").split(":"), "/usr/lib/node_modules", "/usr/local/lib/node_modules"].filter(Boolean);
		const found = roots.map((r) => resolve(r, "playwright-core")).find((p) => existsSync(p));
		if (!found) fail("playwright-core is not installed in this box");
		({ chromium } = createRequire(import.meta.url)(found));
	}
	const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_PATH || undefined;
	const browser = await chromium.launch({ headless: true, executablePath, args: [...(smallShm() ? ["--disable-dev-shm-usage"] : []), "--no-sandbox"] }).catch((err: Error) => fail(`could not start the browser: ${err.message.split("\n")[0]}`));
	try {
		const page = await browser.newPage({ viewport: { width: w!, height: h! } });
		// A `team` app of this project needs a Yard sign-in: in a Yard box, `yard app ticket` gives a short-lived one,
		// sent to that app's host only. Anything else (a public app, a page that is not an app) loads as it is.
		if (ticketed && process.env.YARD_BOX_SESSION) {
			const asked = Bun.spawnSync(["yard", "app", "ticket", url, "--json"], { stdout: "pipe", stderr: "ignore" });
			let ticket: string | null = null;
			try {
				const answer = JSON.parse(new TextDecoder().decode(asked.stdout));
				ticket = answer.ok ? answer.data.ticket : null;
			} catch {}
			if (ticket) {
				const host = new URL(url).host;
				await page.route("**/*", (route) => {
					const req = route.request();
					if (new URL(req.url()).host !== host) return route.continue();
					return route.continue({ headers: { ...req.headers(), "x-yard-ticket": ticket } });
				});
			}
		}
		const consoleErrors: string[] = [];
		page.on("console", (msg) => {
			if (msg.type() === "error") consoleErrors.push(msg.text());
		});
		page.on("pageerror", (err) => consoleErrors.push(err.message));
		await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 }).catch(async (err: Error) => {
			// A page that never goes quiet (polling, websockets) is still worth a picture.
			if (!/Timeout/.test(err.message)) throw err;
			warnings.push("The page was still loading resources after 30 s.");
		});
		const wait = Number(flag("--wait") ?? 0);
		if (wait > 0) await page.waitForTimeout(Math.min(wait, 30_000));
		const signals = await page.evaluate(() => ({
			text: document.body?.innerText.trim().length ?? 0,
			media: document.querySelectorAll("img, canvas, svg, video").length,
			scrollWidth: document.documentElement.scrollWidth,
			clientWidth: document.documentElement.clientWidth,
		}));
		if (signals.text === 0 && signals.media === 0) warnings.push("The page rendered blank: no visible text or images.");
		if (signals.scrollWidth > signals.clientWidth + 1) warnings.push(`Content is ${signals.scrollWidth - signals.clientWidth}px wider than the viewport.`);
		for (const err of consoleErrors.slice(0, 5)) warnings.push(`Console error: ${err.slice(0, 300)}`);
		await page.screenshot({ path: target, type: "png", fullPage: args.includes("--full-page") });
	} catch (err) {
		await browser.close();
		fail(`could not capture ${label}: ${(err as Error).message.split("\n")[0]}`);
	}
	await browser.close();
}

if (mode === "url") {
	const url = args[1] ?? "";
	if (!/^https?:\/\//i.test(url)) fail("the URL must start with http:// or https:// (for a local file: yard-shot file <path> or yard-shot dir <folder>)");
	await shoot(url, true);
} else if (mode === "file" || mode === "dir") {
	const given = args[1];
	if (!given || given.startsWith("-")) fail(`usage: yard-shot ${mode} <${mode === "file" ? "file.html" : "folder"}> -o <file.png>`);
	const path = resolve(given);
	if (!existsSync(path)) fail(`${given} does not exist`);
	const isDir = statSync(path).isDirectory();
	if (mode === "file" && isDir) fail(`${given} is a folder: yard-shot dir ${given}`);
	if (mode === "dir" && !isDir) fail(`${given} is a file: yard-shot file ${given}`);
	const root = mode === "file" ? dirname(path) : path;
	const page = mode === "file" ? `/${encodeURIComponent(basename(path))}` : (flag("--path") ?? "/");
	if (!page.startsWith("/")) fail("--path must start with /, e.g. --path /index.html");
	const server = serveFolder(root);
	try {
		await shoot(`http://127.0.0.1:${server.port}${page}`, false, given);
	} finally {
		server.stop(true);
	}
} else {
	const display = Bun.spawnSync(["sh", `${import.meta.dir}/yard-display.sh`]);
	const name = display.stdout.toString().trim();
	if (display.exitCode !== 0 || !name) fail(display.stderr.toString().trim() || "no display is available in this box");
	const grab = Bun.spawnSync(["import", "-display", name, "-window", "root", target], { env: { ...process.env, DISPLAY: name } });
	if (grab.exitCode !== 0) fail(`could not grab the display: ${grab.stderr.toString().trim().slice(0, 200)}`);
	// A display nothing has drawn on is one flat colour.
	const spread = Bun.spawnSync(["convert", target, "-format", "%[fx:standard_deviation]", "info:"]);
	if (spread.exitCode === 0 && Number(spread.stdout.toString().trim()) === 0) warnings.push("The display is blank: nothing has drawn on it yet.");
}

/** A copy of the picture at most `VIEW_WIDTH` wide for the agent to read, or nothing when it is that small already. */
const VIEW_WIDTH = 720;
function viewCopy(size: { width?: number }): string | undefined {
	if (!size.width || size.width <= VIEW_WIDTH) return undefined;
	const dir = join(tmpdir(), "yard-shot");
	mkdirSync(dir, { recursive: true });
	const view = join(dir, `${Date.now().toString(36)}-${basename(target)}`);
	const made = Bun.spawnSync(["convert", target, "-resize", `${VIEW_WIDTH}x`, view]);
	return made.exitCode === 0 ? view : undefined;
}

const size = pngSize(target);
const view = viewCopy(size);
console.log(JSON.stringify({ ok: true, path: target, ...size, ...(view ? { view } : {}), warnings }));
