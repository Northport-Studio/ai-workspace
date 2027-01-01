#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image (Node + playwright-core), not in any workspace tsconfig; the runner embeds it as a file.
/**
 * Screenshots from inside a box.
 *
 *   yard-shot url <url> [--viewport 1440x900] [--full-page] [--wait <ms>] -o <file.png>
 *   yard-shot file <file.html> [--viewport …] [--full-page] [--wait <ms>] -o <file.png>
 *   yard-shot dir <folder> [--path /index.html] [--viewport …] [--full-page] [--wait <ms>] -o <file.png>
 *   yard-shot screen [--window <title>] [--monitor <n>] -o <file.png>
 *   yard-shot url|file|dir|screen … --record <seconds> -o <file.webm>
 *
 * `--record <seconds>` (1–120) makes a video instead of a picture: the page as it
 * loads and runs for that long (Chromium's own recorder, WebM), or the virtual
 * display (`ffmpeg` x11grab, when the box has it). `--wait` still waits before
 * the recording ends. The JSON line adds `seconds` and `video: true`.
 *
 * `url` renders the page in headless Chromium (http and https only: never
 * `file://`). `file` and `dir` serve a local file's folder, or a folder, on
 * 127.0.0.1 inside the box for as long as the picture takes, so relative
 * scripts, styles and images load as they would from a server. `screen` grabs the virtual
 * display (start one with `yard-display`); on a Windows runner (direct mode) it
 * grabs the PC's own desktop, one monitor (`--monitor 2`) or one window by part
 * of its title (`--window "My Game"`). Prints one line of JSON:
 * `{ ok, path, width, height, view?, warnings: [], copy? }`. `view` is a copy at most
 * 720 px wide, outside the task directory, for the agent to look at: a model reads a
 * picture's pixels as tokens, and this copy costs about a quarter of the full one.
 * Warnings name things worth
 * fixing before showing the result to anyone: a blank page, content wider
 * than the viewport, errors in the browser console.
 *
 * In a project's box (`YARD_CONTAINER`), a picture saved outside the project's
 * directory (`-o /tmp/x.png`) is also copied to its `.yard/screenshots/`, where
 * the project's page and Files tab show it: `copy` is that path, relative to the
 * project's directory. An existing picture there is never overwritten.
 */
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statfsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

const WINDOWS = process.platform === "win32";
/** Start the browser here and connect over CDP: always on Windows; `YARD_SHOT_CDP=1` tries that path anywhere. */
const CDP = WINDOWS || process.env.YARD_SHOT_CDP === "1";

const args = process.argv.slice(2);
const mode = args[0];
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i > -1 ? args[i + 1] : undefined;
};
const out = flag("-o") ?? flag("--out");
/** `--record <seconds>`: a video of that many seconds instead of a picture. */
const recordFlag = flag("--record");
const record = recordFlag === undefined ? null : Math.round(Number(recordFlag));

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
	fail("usage: yard-shot url <url> | file <file.html> | dir <folder> [--path /index.html]  [--viewport WxH] [--full-page] [--wait ms] -o <file.png> | yard-shot screen [--window <title>] [--monitor <n>] -o <file.png>");
if (record !== null && (!Number.isFinite(record) || record < 1 || record > 120)) fail("--record takes the seconds to record, 1 to 120");
if (record !== null && extname(out).toLowerCase() !== ".webm") fail("a recording is saved as WebM: -o <file.webm>");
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

/** Chrome or Edge as installed on a Windows PC (Edge comes with Windows 10 and 11). */
function windowsBrowser(): string | undefined {
	const bases = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramW6432].filter(Boolean) as string[];
	const candidates = bases.flatMap((base) => [join(base, "Google", "Chrome", "Application", "chrome.exe"), join(base, "Microsoft", "Edge", "Application", "msedge.exe")]);
	return candidates.find((file) => existsSync(file));
}

/**
 * Windows: Bun cannot drive Playwright's pipe to the browser there (`chromium.launch` times out), so the browser is
 * started here with a debugging port and Playwright connects to it over CDP. Closing the returned browser ends it.
 */
async function launchOverCdp(chromium: typeof import("playwright-core").chromium, executable: string | undefined) {
	if (!executable) throw new Error("no Chrome, Edge or Chromium found: install Chrome or Edge, or set CHROMIUM_PATH");
	const profile = join(process.env.TEMP ?? process.env.TMP ?? dirname(target), `yard-shot-${process.pid}-${Date.now()}`);
	const proc = Bun.spawn([executable, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", ...(WINDOWS ? [] : ["--no-sandbox"]), "about:blank"], { stdout: "ignore", stderr: "pipe" });
	// Chromium prints `DevTools listening on ws://127.0.0.1:<port>/devtools/browser/<id>` once it is ready.
	const endpoint = await new Promise<string>(async (done, failed) => {
		const timer = setTimeout(() => failed(new Error("the browser did not open its debugging port within 30 s")), 30_000);
		let seen = "";
		for await (const chunk of proc.stderr as ReadableStream<Uint8Array>) {
			seen += new TextDecoder().decode(chunk);
			const m = seen.match(/DevTools listening on (ws:\/\/\S+)/);
			if (m) {
				clearTimeout(timer);
				return done(m[1]!);
			}
		}
		clearTimeout(timer);
		failed(new Error(seen.trim().split("\n").at(-1) || "the browser exited"));
	});
	const browser = await chromium.connectOverCDP(endpoint);
	const close = browser.close.bind(browser);
	browser.close = async () => {
		await close().catch(() => {});
		proc.kill();
		await proc.exited;
		try {
			(await import("node:fs")).rmSync(profile, { recursive: true, force: true });
		} catch {}
	};
	return browser;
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
		const roots = [...(process.env.NODE_PATH ?? "").split(delimiter), "/usr/lib/node_modules", "/usr/local/lib/node_modules", ...(WINDOWS && process.env.ProgramFiles ? [join(process.env.ProgramFiles, "nodejs", "node_modules")] : [])].filter(Boolean);
		const found = roots.map((r) => resolve(r, "playwright-core")).find((p) => existsSync(p));
		if (!found) fail(WINDOWS ? "playwright-core is not installed: npm install -g playwright-core, then set NODE_PATH to the folder `npm root -g` prints" : "playwright-core is not installed in this box");
		({ chromium } = createRequire(import.meta.url)(found));
	}
	const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_PATH || (WINDOWS ? windowsBrowser() : undefined);
	const browser = CDP
		? await launchOverCdp(chromium, executablePath).catch((err: Error) => fail(`could not start the browser: ${err.message.split("\n")[0]}`))
		: await chromium.launch({ headless: true, executablePath, args: [...(smallShm() ? ["--disable-dev-shm-usage"] : []), "--no-sandbox"] }).catch((err: Error) => fail(`could not start the browser: ${err.message.split("\n")[0]}`));
	// A recording: the browser writes the video into its own folder while the page runs; it is saved as `target` once the page closes.
	const videoDir = record !== null ? join(tmpdir(), `yard-shot-video-${process.pid}-${Date.now()}`) : null;
	try {
		const context = await browser.newContext({ viewport: { width: w!, height: h! }, ...(videoDir ? { recordVideo: { dir: videoDir, size: { width: w!, height: h! } } } : {}) });
		const page = await context.newPage();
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
		if (record !== null) {
			await page.waitForTimeout(record * 1000);
			for (const err of consoleErrors.slice(0, 5)) warnings.push(`Console error: ${err.slice(0, 300)}`);
			const video = page.video();
			await page.close();
			await context.close();
			if (!video) throw new Error("the browser made no video");
			await video.saveAs(target);
		} else {
			for (const err of consoleErrors.slice(0, 5)) warnings.push(`Console error: ${err.slice(0, 300)}`);
			await page.screenshot({ path: target, type: "png", fullPage: args.includes("--full-page") });
		}
	} catch (err) {
		await browser.close();
		fail(`could not ${record !== null ? "record" : "capture"} ${label}: ${(err as Error).message.split("\n")[0]}`);
	} finally {
		if (videoDir) (await import("node:fs")).rmSync(videoDir, { recursive: true, force: true });
	}
	await browser.close();
	if (record !== null) recorded = { width: w!, height: h! };
}

/** A recording's size (a WebM has no PNG header to read it from). */
let recorded: { width: number; height: number } | null = null;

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
} else if (record !== null) {
	// The virtual display as a video: ffmpeg's x11grab, when the box has ffmpeg (a Windows PC's desktop is not recorded).
	if (WINDOWS) fail("recording the screen is not supported on Windows: record a URL instead");
	const display = Bun.spawnSync(["sh", `${import.meta.dir}/yard-display.sh`]);
	const name = display.stdout.toString().trim();
	if (display.exitCode !== 0 || !name) fail(display.stderr.toString().trim() || "no display is available in this box");
	if (!Bun.which("ffmpeg")) fail("recording the display needs ffmpeg in the box (apt-get install ffmpeg); a URL can be recorded without it");
	const probe = Bun.spawnSync(["xdpyinfo", "-display", name], { env: { ...process.env, DISPLAY: name } });
	const dims = probe.stdout.toString().match(/dimensions:\s+(\d+)x(\d+)/);
	const width = Number(dims?.[1] ?? 1280);
	const height = Number(dims?.[2] ?? 720);
	const grab = Bun.spawnSync(["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-video_size", `${width}x${height}`, "-i", name, "-t", String(record), "-c:v", "libvpx-vp9", "-b:v", "1M", target], { env: { ...process.env, DISPLAY: name } });
	if (grab.exitCode !== 0) fail(`could not record the display: ${grab.stderr.toString().trim().slice(0, 200)}`);
	recorded = { width, height };
} else if (WINDOWS) {
	// The PC's own desktop: PowerShell with System.Drawing (`yard-shot-windows.ps1`), as the person running the runner.
	const script = readFileSync(join(import.meta.dir, "yard-shot-windows.ps1"), "utf8");
	const encoded = Buffer.from(script, "utf16le").toString("base64");
	const grab = Bun.spawnSync(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
		env: { ...process.env, YARD_SHOT_OUT: target, YARD_SHOT_WINDOW: flag("--window") ?? "", YARD_SHOT_MONITOR: flag("--monitor") ?? "" },
		stdout: "pipe",
		stderr: "pipe",
	});
	if (grab.exitCode !== 0) fail(grab.stderr.toString().trim().split("\n").at(-1)?.trim() || `could not capture the screen (exit ${grab.exitCode})`);
	const said = grab.stdout.toString();
	if (/^blank=1/m.test(said)) warnings.push(flag("--window") ? "The window is one flat colour: it may not have drawn yet." : "The screen is one flat colour: nothing has drawn on it yet, or it is locked.");
	if (/^fallback=1/m.test(said)) warnings.push("The window could not be read directly (a GPU window): this is what the screen shows where it is, so anything on top of it is in the picture too.");
	const title = said.match(/^title=(.*)$/m)?.[1]?.trim();
	if (title) console.error(`yard-shot: captured the window "${title}"`);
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
	// Not on Windows: its `convert` is the system's disk converter, not ImageMagick's.
	if (WINDOWS || !size.width || size.width <= VIEW_WIDTH) return undefined;
	const dir = join(tmpdir(), "yard-shot");
	mkdirSync(dir, { recursive: true });
	const view = join(dir, `${Date.now().toString(36)}-${basename(target)}`);
	const made = Bun.spawnSync(["convert", target, "-resize", `${VIEW_WIDTH}x`, view]);
	return made.exitCode === 0 ? view : undefined;
}

/** A project's directory (`~/workspace/<slug>`), when this runs in a project's box; null in the workspace's own. */
function projectDir(): string | null {
	const slug = process.env.YARD_CONTAINER;
	if (!slug || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug)) return null;
	try {
		return realpathSync(join(homedir(), "workspace", slug));
	} catch {
		return null;
	}
}

/** The picture saved outside the project, copied into its `.yard/screenshots/` under a name not taken yet; null when not needed or not possible. */
function keepCopy(file: string): string | null {
	const project = projectDir();
	if (!project) return null;
	const real = realpathSync(file);
	const rel = relative(project, real);
	// Inside the project already (symlinks resolved): the page shows it where it is.
	if (!rel.startsWith("..") && !isAbsolute(rel)) return null;
	const dir = join(project, ".yard", "screenshots");
	try {
		mkdirSync(dir, { recursive: true });
		const ext = extname(real) || ".png";
		const stem = basename(real, extname(real)).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "") || "screenshot";
		for (let n = 1; n < 1000; n++) {
			const name = `${stem}${n === 1 ? "" : `-${n}`}${ext}`;
			try {
				// EXCL: a picture already there is never replaced, even by one written at the same moment.
				copyFileSync(real, join(dir, name), constants.COPYFILE_EXCL);
				return `.yard/screenshots/${name}`;
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
			}
		}
	} catch (err) {
		warnings.push(`The picture could not be copied to the project's .yard/screenshots/: ${err instanceof Error ? err.message : String(err)}`);
	}
	return null;
}

const size = recorded ?? pngSize(target);
const view = recorded ? undefined : viewCopy(size);
const copy = keepCopy(target);
console.log(JSON.stringify({ ok: true, path: target, ...size, ...(view ? { view } : {}), ...(recorded ? { video: true, seconds: record } : {}), warnings, ...(copy ? { copy } : {}) }));
