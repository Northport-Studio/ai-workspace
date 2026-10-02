/**
 * End-to-end harness: the whole product in this process (see
 * `apps/web/scripts/stack.ts`) plus a real browser. Tests are plain
 * `bun test` files; there is no database, Docker, GitHub or bucket to set up.
 *
 *   bun run build:web && bun run e2e
 *
 * `CHROMIUM_PATH` picks the browser binary when Playwright's own is not
 * installed. Screenshots of failures go to `test-results/e2e-failures/` (not tracked).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, type BrowserContext, chromium, type Page } from "@playwright/test";
import type { Seeded } from "../apps/web/scripts/seed.ts";
import { serveBuild } from "../apps/web/scripts/serve.ts";
import { bootDemoStack, type DemoStack } from "../apps/web/scripts/stack.ts";

const root = join(import.meta.dir, "..");
const failures = join(root, "test-results", "e2e-failures");

export type Who = "alex" | "hannah" | "sam";

export interface E2E {
	baseUrl: string;
	apiUrl: string;
	seeded: Seeded;
	stack: DemoStack;
	browser: Browser;
	/** Console errors and uncaught exceptions seen on any page, most recent last. */
	errors: string[];
	/** A fresh browser context, signed in as a seeded person (or signed out). */
	context(who?: Who, viewport?: { width: number; height: number }): Promise<BrowserContext>;
	/** A page signed in as `who`, already at `path`. `:org`, `:workspace` and `:container` are filled from the seed. */
	open(who: Who | null, path: string, viewport?: { width: number; height: number }): Promise<Page>;
	/** Resolves `:org` etc. in a path. */
	path(path: string): string;
	/** Calls the API as a seeded person. */
	api<T = unknown>(who: Who, path: string, init?: { method?: string; json?: unknown }): Promise<T>;
	stop(): Promise<void>;
}

export async function startE2E(): Promise<E2E> {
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

	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars"] });
	const errors: string[] = [];
	const contexts: BrowserContext[] = [];

	const fill = (path: string) =>
		path
			.replace(":org", seeded.org.slug)
			.replace(":workspace", seeded.workspace?.slug ?? "")
			.replace(":container", seeded.container?.slug ?? "");

	const e2e: E2E = {
		baseUrl,
		apiUrl: stack.apiUrl,
		seeded,
		stack,
		browser,
		errors,
		path: fill,
		async context(who, viewport = { width: 1440, height: 900 }) {
			const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
			if (who) {
				const [name, value] = seeded.cookies[who].split("=");
				await context.addCookies([{ name: name!, value: value!, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
			}
			context.on("page", (page) => {
				page.on("console", (msg) => {
					if (msg.type() === "error") errors.push(`${who ?? "anon"}: ${msg.text()}`);
				});
				page.on("pageerror", (err) => errors.push(`${who ?? "anon"}: ${String(err)}`));
			});
			contexts.push(context);
			return context;
		},
		async open(who, path, viewport) {
			const context = await e2e.context(who ?? undefined, viewport);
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
 * Saves what each page looks like when a test fails. Use in `afterEach` or a catch.
 * A page that no longer answers (its script is stuck) cannot be pictured: for those the
 * JavaScript stack it is stuck in is written next to the pictures instead, as `<name>-<n>.hung.txt`.
 */
export async function snapshotFailure(name: string, pages: Page[]): Promise<void> {
	mkdirSync(failures, { recursive: true });
	const base = join(failures, name.replace(/[^a-z0-9]+/gi, "-"));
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
