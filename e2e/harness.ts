/**
 * End-to-end harness: the whole product in this process (see
 * `apps/web/scripts/stack.ts`) plus a real browser. Tests are plain
 * `bun test` files; there is no database, Docker, GitHub or bucket to set up.
 *
 *   bun run build:web && bun run e2e:changed     (or `bun run e2e` for every file)
 *
 * The browser is Playwright's own Chromium (`bunx playwright install chromium`);
 * `CHROMIUM_PATH` picks another binary instead. When a test fails, what each of its
 * pages showed and logged, and what the API and runner logged, go to
 * `test-results/e2e-failures/` (not tracked; CI keeps it as an artifact).
 */
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, type BrowserContext, chromium, type Locator, type Page } from "@playwright/test";
import type { Seeded } from "../apps/web/scripts/seed.ts";
import { serveBuild } from "../apps/web/scripts/serve.ts";
import { bootDemoStack, type DemoStack } from "../apps/web/scripts/stack.ts";

// The stack runs in this process: its times are UTC like the browser's (below), on any machine.
process.env.TZ = "UTC";

const root = join(import.meta.dir, "..");
const failures = join(root, "test-results", "e2e-failures");

/**
 * The browser binary to use: `CHROMIUM_PATH` (or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`) when set, else
 * Playwright's own Chromium when it is installed, else nothing (and `launchBrowser` says how to get one).
 * A runner box that opens a browser itself (the screenshot tool) needs this as a path.
 */
export function browserPath(): string | undefined {
	const named = process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
	if (named) return named;
	try {
		const own = chromium.executablePath();
		return own && existsSync(own) ? own : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Whether Chromium should keep its shared memory in /tmp: yes where this browser's share of `/dev/shm` is small
 * (Docker's 64 MB default), where it would crash tabs; no where it is big enough, which is faster. Files that run side
 * by side (`e2e:changed --jobs`, which sets `E2E_JOBS`) each start a browser on the same `/dev/shm`: a Yard box's
 * 1 GB is enough for one or two, and eight of them crash ("Target crashed").
 */
export function smallDevShm(min = 512 * 1024 ** 2): boolean {
	const jobs = Math.max(1, Math.floor(Number(process.env.E2E_JOBS)) || 1);
	try {
		const fs = statfsSync("/dev/shm");
		return (fs.blocks * fs.bsize) / jobs < min;
	} catch {
		return true;
	}
}

/** The next context is made as a new browser would be: the workspace opens on Home, then on the last place. */
let keepPlaces = false;

async function launchBrowser(apiUrl: string): Promise<Browser> {
	const named = process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
	if (named && !existsSync(named)) throw new Error(`CHROMIUM_PATH is ${named}, and there is no such file. Unset it to use Playwright's Chromium.`);
	try {
		// Without a path Playwright starts its own headless Chromium.
		const browser = await chromium.launch({ executablePath: named, args: ["--no-sandbox", "--disable-gpu", ...(smallDevShm() ? ["--disable-dev-shm-usage"] : []), "--hide-scrollbars"] });
		// Pages show dates and numbers in the browser's language and time zone: the same on every machine, whatever it is set to.
		// Every page of every context (also those a test makes itself) has its console kept for a failure.
		const newContext = browser.newContext.bind(browser);
		browser.newContext = async (options = {}) => {
			const context = await newContext({ locale: "en-US", timezoneId: "UTC", ...options });
			// The bare workspace address opens Home for a browser that has not been here; the journeys open it for the board.
			// It also opens the place visited last (kept per browser): forgotten on every page load, so a journey that goes
			// to the bare address gets the board wherever it was before. A journey about the first or the last place asks
			// for a context without this (`e2e.context(who, viewport, { places: true })`).
			const places = keepPlaces;
			keepPlaces = false;
			if (!places)
				await context.addInitScript(() => {
					try {
						localStorage.removeItem("yard:last-place");
					} catch {
						// A document without storage (the blank page a tab starts on): nothing to set.
					}
				});
			context.on("page", (page) => recordPage(page, apiUrl));
			return context;
		};
		return browser;
	} catch (err) {
		const first = String((err as Error).message ?? err).split("\n")[0];
		throw new Error(`The browser did not start (${first}). Install Playwright's Chromium with \`bunx playwright install chromium\` (on Linux add \`--with-deps\` once for its system libraries), or set CHROMIUM_PATH to a Chromium binary.`);
	}
}

// --- what the stack logged ---------------------------------------------------
// The API and the runner run in this process and log JSON lines to the console. The latest lines are kept so a
// failure can be written out with what the server side was doing at the time; they are still printed as before.
const LOG_LINES = 4000;
const stackLog: string[] = [];
let consoleWrapped = false;
function keepStackLog(): void {
	if (consoleWrapped) return;
	consoleWrapped = true;
	for (const level of ["log", "info", "warn", "error", "debug"] as const) {
		const original = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			stackLog.push(`${level === "log" ? "" : `[${level}] `}${args.map((a) => (typeof a === "string" ? a : Bun.inspect(a))).join(" ")}`);
			if (stackLog.length > LOG_LINES) stackLog.splice(0, stackLog.length - LOG_LINES);
			original(...args);
		};
	}
}

/** Every console line, uncaught error, failed request and failed API answer of a page, with its time, oldest first. */
const pageLogs = new WeakMap<Page, string[]>();
function recordPage(page: Page, apiUrl: string): void {
	const lines: string[] = [];
	pageLogs.set(page, lines);
	const keep = (line: string) => {
		lines.push(`${new Date().toISOString()} ${line}`);
		if (lines.length > LOG_LINES) lines.splice(0, lines.length - LOG_LINES);
	};
	page.on("console", (msg) => {
		const where = msg.location();
		keep(`[${msg.type()}] ${msg.text()}${where?.url ? `  (${where.url.split("/").pop()}:${where.lineNumber})` : ""}`);
	});
	page.on("pageerror", (err) => keep(`[pageerror] ${err.stack ?? String(err)}`));
	page.on("requestfailed", (req) => keep(`[requestfailed] ${req.method()} ${req.url()} ${req.failure()?.errorText ?? ""}`));
	// An API call that failed, with the `{ error, code }` it answered: the console only says the status.
	page.on("response", (res) => {
		if (res.status() < 400 || !res.url().startsWith(apiUrl)) return;
		const line = `[response] ${res.status()} ${res.request().method()} ${res.url().slice(apiUrl.length)}`;
		void res
			.text()
			.then((body) => keep(`${line} ${body.slice(0, 500)}`))
			.catch(() => keep(line));
	});
	page.on("crash", () => keep("[crash] the page crashed"));
}

/** The name of the test file that is running, for file names of what a failure leaves behind. */
const testFile = () => (Bun.main.split("/").pop() ?? "e2e").replace(/\.test\.ts$/, "");

export type Who = "alex" | "hannah" | "sam";

export interface E2E {
	baseUrl: string;
	apiUrl: string;
	seeded: Seeded;
	stack: DemoStack;
	browser: Browser;
	/** Console errors and uncaught exceptions seen on any page, most recent last. */
	errors: string[];
	/** A fresh browser context, signed in as a seeded person (or signed out). `touch`: a phone's (a touch screen, `isMobile`). */
	/** `places`: as a new browser, where the bare workspace address opens Home and later the place visited last (not the board). */
	/** `docs`: boards open on their docs, as for everyone. Without it a board shows its old canvas (`?canvas=1`), which the canvas journeys drive. */
	context(who?: Who, viewport?: { width: number; height: number }, options?: { touch?: boolean; places?: boolean; docs?: boolean }): Promise<BrowserContext>;
	/** A page signed in as `who`, already at `path`. `:org`, `:workspace` and `:container` are filled from the seed. */
	open(who: Who | null, path: string, viewport?: { width: number; height: number }, options?: { touch?: boolean; places?: boolean; docs?: boolean }): Promise<Page>;
	/** Resolves `:org` etc. in a path. */
	path(path: string): string;
	/** Calls the API as a seeded person. */
	api<T = unknown>(who: Who, path: string, init?: { method?: string; json?: unknown }): Promise<T>;
	stop(): Promise<void>;
}

export async function startE2E(): Promise<E2E> {
	keepStackLog();
	stackLog.push(`--- ${testFile()}: the stack starts ---`);
	try {
		return await boot();
	} catch (err) {
		// Nothing ran yet, so no test writes this out: the server side's log says why the stack did not come up.
		mkdirSync(failures, { recursive: true });
		const file = join(failures, `${testFile()}-startup.log`);
		await Bun.write(file, `${String((err as Error).stack ?? err)}\n\n--- stack log ---\n${stackLog.join("\n")}\n`);
		throw err;
	}
}

async function boot(): Promise<E2E> {
	const built = join(root, "apps", "web", "build");
	await buildFinished();
	if (!existsSync(join(built, "200.html"))) throw new Error("No web build. Run `bun run build:web` first.");
	// A private copy: a rebuild while the tests run must not swap the app under the browsers.
	const copy = mkdtempSync(join(tmpdir(), "yard-e2e-build-"));
	const build = join(copy, "build");
	cpSync(built, build, { recursive: true });
	const config: { apiUrl?: string } = {};
	const server = serveBuild(build, 0, config);
	const baseUrl = `http://localhost:${server.port}`;
	const stack = await bootDemoStack({ webUrl: baseUrl });
	config.apiUrl = stack.apiUrl;
	const { seeded } = stack;

	const browser = await launchBrowser(stack.apiUrl);
	const errors: string[] = [];
	const contexts: BrowserContext[] = [];

	const fill = (path: string) =>
		path
			.replace(":org", seeded.org.slug)
			.replace(":workspace", seeded.workspace?.slug ?? "")
			.replace(":container", seeded.container?.slug ?? "");

	/** Each seeded person's user id, asked once: the key of the places this browser remembers for them. */
	const userIds = new Map<Who, Promise<string>>();
	const userIdOf = (who: Who) => {
		if (!userIds.has(who)) userIds.set(who, e2e.api<{ user: { id: string } }>(who, "/v1/auth/me").then((me) => me.user.id));
		return userIds.get(who)!;
	};

	const e2e: E2E = {
		baseUrl,
		apiUrl: stack.apiUrl,
		seeded,
		stack,
		browser,
		errors,
		path: fill,
		async context(who, viewport = { width: 1440, height: 900 }, options = {}) {
			keepPlaces = !!options.places;
			const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...(options.touch ? { hasTouch: true, isMobile: true } : {}) });
			if (who) {
				const [name, value] = seeded.cookies[who].split("=");
				await context.addCookies([{ name: name!, value: value!, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
			}
			context.on("page", (page) => {
				page.on("console", (msg) => {
					if (msg.type() === "error") errors.push(`${who ?? "anon"}: ${msg.text()}`);
					if (msg.type() === "error" && process.env.E2E_TRACE) console.log("E2E_TRACE console", page.url(), JSON.stringify(msg.location()), msg.text(), msg.args().length);
				});
				page.on("pageerror", (err) => {
					errors.push(`${who ?? "anon"}: ${String(err)}`);
					if (process.env.E2E_TRACE) console.log("E2E_TRACE pageerror", page.url(), err.stack);
				});
			});
			// The bare workspace address opens the place visited last, and Home for a browser with none (the harness forgets
			// it on every load, above). Journeys that open the bare address are about the workspace's canvas: this browser
			// remembers it for `who`, so the bare address, a reload or a `goto` stays there, as for a person who works there.
			// `places` keeps the new browser's Home; docs journeys go to Home from it all the same (a doc needs `?doc=`).
			if (who && !options.places && seeded.workspace) {
				const key = `${await userIdOf(who)}:${seeded.workspace.id}`;
				await context.addInitScript((key) => {
					try {
						const places = JSON.parse(localStorage.getItem("yard:last-place") ?? "{}") as Record<string, string>;
						localStorage.setItem("yard:last-place", JSON.stringify({ ...places, [key]: "" }));
					} catch {
						// A document without storage (a sandboxed frame): nothing to remember.
					}
				}, key);
			}
			// Every journey but the docs journeys drives a board's old canvas.
			// The script runs in every frame too; a sandboxed one (a preview, a webview) has no storage.
			if (!options.docs)
				await context.addInitScript(() => {
					try {
						localStorage.setItem("yard:library-canvas", "1");
					} catch {}
				});
			contexts.push(context);
			return context;
		},
		async open(who, path, viewport, options) {
			const context = await e2e.context(who ?? undefined, viewport, options);
			const page = await context.newPage();
			await page.goto(`${baseUrl}${fill(path)}`, { waitUntil: "domcontentloaded" });
			return page;
		},
		async api(who, path, init = {}) {
			const res = await fetch(`${stack.apiUrl}${fill(path)}`, {
				method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
				headers: { origin: baseUrl, cookie: seeded.cookies[who], ...(init.json !== undefined ? { "content-type": "application/json" } : {}) },
				body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
			});
			if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${await res.text()}`);
			return (await res.json()) as never;
		},
		async stop() {
			for (const context of contexts) await context.close().catch(() => {});
			await browser.close();
			await stack.stop();
			await server.stop(true);
			rmSync(copy, { recursive: true, force: true });
			// A workspace's reference clones are read-only on disk (the runner makes them so): writable again, or they cannot be removed.
			Bun.spawnSync(["chmod", "-R", "u+w", stack.dataDir]);
			rmSync(stack.dataDir, { recursive: true, force: true });
		},
	};
	return e2e;
}

/** A web build that is running leaves `build/` half written: wait for it to finish rather than serve that. */
async function buildFinished(): Promise<void> {
	for (let i = 0; i < 180; i++) {
		try {
			if (Bun.spawnSync(["pgrep", "-f", "[v]ite build"]).exitCode !== 0) return;
		} catch {
			// No pgrep on this machine: nothing to wait for.
			return;
		}
		await new Promise((r) => setTimeout(r, 1000));
	}
}

/** Polls until `good(value)`; the error says what was last seen. */
export async function until<T>(what: string, read: () => Promise<T> | T, good: (value: T) => boolean, timeoutMs = 10_000): Promise<T> {
	const start = Date.now();
	let last = await read();
	while (!good(last)) {
		if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${what} (last: ${JSON.stringify(last)})`);
		await new Promise((r) => setTimeout(r, 60));
		last = await read();
	}
	return last;
}

/**
 * Confirms the email of an account signed up through the API, with the code from the test outbox, and marks the first
 * steps of a new account (`/onboarding`) as done, as for a person who went through them: the account's first page is
 * the app. A journey about those steps signs up in the browser instead (`e2e/onboarding.test.ts`).
 */
export async function verifyEmail(e2e: E2E, email: string, cookie: string): Promise<void> {
	const outbox = await fetch(`${e2e.apiUrl}/v1/test/outbox?to=${encodeURIComponent(email)}`, { headers: { origin: e2e.baseUrl } });
	const { messages } = (await outbox.json()) as { messages: { text: string }[] };
	const code = messages.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
	const res = await fetch(`${e2e.apiUrl}/v1/auth/verify`, { method: "POST", headers: { origin: e2e.baseUrl, cookie, "content-type": "application/json" }, body: JSON.stringify({ code }) });
	if (!res.ok) throw new Error(`verify ${email}: ${res.status} ${await res.text()}`);
	const done = await fetch(`${e2e.apiUrl}/v1/auth/me/onboarding`, { method: "POST", headers: { origin: e2e.baseUrl, cookie } });
	if (!done.ok) throw new Error(`onboarding ${email}: ${done.status} ${await done.text()}`);
}

/**
 * A person who signed up in the browser is shown the first steps of a new account once, before the page they were
 * going to: waits for them and leaves with "Skip setup", as someone not interested in them would. The page then goes
 * on to where it was going. `e2e/onboarding.test.ts` is the journey that walks through the steps themselves.
 */
export async function skipOnboarding(page: Page): Promise<void> {
	await page.waitForSelector("form[data-page='onboarding']", { timeout: 15_000 });
	await page.getByRole("button", { name: "Skip setup" }).click();
	await page.waitForURL((url) => url.pathname !== "/onboarding", { timeout: 15_000 });
}

/**
 * Saves what each page looks like when a test fails. Use in `afterEach` or a catch.
 * For every page: `<name>-<n>.png` (the picture), `<name>-<n>.console.txt` (its address, console lines,
 * uncaught errors and failed requests); once per failure `<name>.stack.log` (the latest API and runner log lines).
 * A page that no longer answers (its script is stuck) cannot be pictured: for those the
 * JavaScript stack it is stuck in is written next to the pictures instead, as `<name>-<n>.hung.txt`.
 */
export async function snapshotFailure(name: string, pages: Page[]): Promise<void> {
	mkdirSync(failures, { recursive: true });
	const base = join(failures, `${testFile()}-${name}`.replace(/[^a-z0-9]+/gi, "-"));
	await Bun.write(`${base}.stack.log`, `${stackLog.join("\n")}\n`);
	for (const [i, page] of pages.entries()) {
		const lines = pageLogs.get(page) ?? ["(this page was not opened through the harness: no console was recorded)"];
		appendFileSync(`${base}-${i}.console.txt`, `${page.url()}\n\n${lines.join("\n")}\n`);
	}
	console.error(`e2e: what the failure left is in ${base}*`);
	const within = <T>(ms: number, work: Promise<T>): Promise<T | "late"> => Promise.race([work, new Promise<"late">((r) => setTimeout(() => r("late"), ms))]);
	await Promise.all(
		pages.map(async (page, i) => {
			const shot = await within(8000, page.screenshot({ path: `${base}-${i}.png` }).catch(() => null));
			if (shot !== "late") return;
			const lines = [`${page.url()} did not answer within 8 s.`];
			try {
				const cdp = await page.context().newCDPSession(page);
				const paused = new Promise<{ callFrames: { functionName: string; url: string; location: { lineNumber: number; columnNumber?: number } }[] }>((resolve) => cdp.once("Debugger.paused", resolve));
				void cdp.send("Debugger.enable").catch(() => {});
				void cdp.send("Debugger.pause").catch(() => {});
				const stack = await within(5000, paused);
				if (stack === "late") lines.push("Its script could not be paused either: the page is not running JavaScript (renderer or browser stalled).");
				else for (const frame of stack.callFrames.slice(0, 40)) lines.push(`  at ${frame.functionName || "(anonymous)"} ${frame.url.split("/").pop()}:${frame.location.lineNumber + 1}:${(frame.location.columnNumber ?? 0) + 1}`);
				void cdp.send("Debugger.resume").catch(() => {});
			} catch (err) {
				lines.push(`No debugger session: ${String(err)}`);
			}
			await Bun.write(`${base}-${i}.hung.txt`, `${lines.join("\n")}\n`);
		}),
	);
}

/**
 * A block's action by name: an icon button in its action bar (named by its
 * tooltip), or an entry in the bar's "…" menu.
 */
export async function blockAction(bar: Locator, name: string): Promise<void> {
	const direct = bar.getByRole("button", { name, exact: true });
	if (await direct.count()) return direct.click();
	await bar.getByRole("button", { name: "More actions" }).click();
	await bar.page().getByRole("menu", { name: "More block actions" }).getByRole("menuitem", { name, exact: true }).click();
}

/**
 * Everything a block's action bar offers: its "…" menu, which lists them all (the bar's buttons first), or, for a bar
 * without one, its buttons (by name).
 */
export async function blockActionNames(bar: Locator): Promise<string[]> {
	const more = bar.getByRole("button", { name: "More actions" });
	if (await more.count()) {
		await more.click();
		const menu = bar.page().getByRole("menu", { name: "More block actions" });
		const names = (await menu.getByRole("menuitem").allInnerTexts()).map((t) => t.trim());
		await bar.page().keyboard.press("Escape");
		await menu.waitFor({ state: "detached", timeout: 5000 });
		return names;
	}
	const buttons = bar.getByRole("button");
	const names: string[] = [];
	for (let i = 0; i < (await buttons.count()); i++) names.push((await buttons.nth(i).getAttribute("aria-label")) ?? (await buttons.nth(i).innerText()).trim());
	return names;
}

/** "Add ▾" in a canvas toolbar, then what to add from its tiles: Note, Upload (the file chooser), Link, Repository, Spec, Frame or Tree. */
export async function addOnCanvas(tools: Locator, what: "Note" | "Upload" | "Link" | "Repository" | "Spec" | "Frame" | "Tree"): Promise<void> {
	const kind = { Note: "note", Upload: "upload", Link: "link", Repository: "repo", Spec: "spec", Frame: "group", Tree: "tree" }[what];
	await tools.locator("[data-tool='add']").click();
	await tools.page().locator(`[data-add-menu] [data-add='${kind}']`).click();
}
