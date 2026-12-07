import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { FRAME_SANDBOX, FRAME_SHELL, frameDocument, frameShellMessage } from "../packages/shared/src/view/index.ts";
import { serveBuild } from "../apps/web/scripts/serve.ts";
import { browserPath, smallDevShm } from "./harness.ts";

/**
 * A view's `frame` in the built app, under the app's real content security policy: the shell page (its own policy,
 * not the app's) takes the frame's document, its inline code runs and draws the data it is sent; it has no network
 * unless the mod lists hosts; and the shell opened on its own does nothing. No API needed: the design system draws
 * the frame from fixed data.
 */
let server: ReturnType<typeof serveBuild>;
let browser: Browser;
let page: Page;
let base = "";
const T = { timeout: 15_000 };

beforeAll(async () => {
	server = serveBuild(join(import.meta.dir, "..", "apps", "web", "build"), 0, { apiUrl: "http://127.0.0.1:9" });
	base = `http://localhost:${server.port}`;
	browser = await chromium.launch({ executablePath: browserPath(), args: ["--no-sandbox", "--disable-gpu", ...(smallDevShm() ? ["--disable-dev-shm-usage"] : [])] });
	page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	server?.stop(true);
});

describe("a view's frame", () => {
	test("draws its content in the built app", async () => {
		await page.goto(`${base}/design-system?section=views`);
		await page.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
		// One frame per theme the design system shows.
		const frames = page.locator("[data-view-frame]");
		const count = await frames.count();
		expect(count).toBeGreaterThan(0);
		for (let i = 0; i < count; i++) {
			const el = frames.nth(i);
			expect(await el.getAttribute("sandbox")).toBe(FRAME_SANDBOX);
			expect(await el.getAttribute("srcdoc")).toBeNull();
			await page.frameLocator(`[data-view-frame] >> nth=${i}`).getByText("Mon: 4 · Tue: 6").waitFor(T);
		}
	}, 60_000);

	test("runs in an opaque origin with no network unless listed", async () => {
		// The probe reports its origin, whether it can read storage, and what a fetch does, through `yard.call`.
		const probe = `<script>
			var out = { origin: self.origin };
			try { localStorage.length; out.storage = "readable"; } catch (e) { out.storage = "blocked"; }
			fetch("https://example.com/").then(function () { out.fetch = "ok"; }, function () { out.fetch = "blocked"; }).then(function () { yard.call("probe", out); });
		</script>`;
		const doc = frameDocument({ html: probe, assetOrigin: null, theme: "light" });
		const result = await page.evaluate(
			({ shell, sandbox, message }) =>
				new Promise<Record<string, unknown>>((resolve) => {
					const el = document.createElement("iframe");
					el.setAttribute("sandbox", sandbox);
					el.src = shell;
					addEventListener("message", (e) => {
						if (e.source !== el.contentWindow || !e.data || e.data.yard !== 1) return;
						if (e.data.type === "shell") el.contentWindow!.postMessage(message, "*");
						if (e.data.type === "call") resolve(e.data.with);
					});
					document.body.append(el);
				}),
			{ shell: FRAME_SHELL, sandbox: FRAME_SANDBOX, message: frameShellMessage(doc) },
		);
		expect(result).toEqual({ origin: "null", storage: "blocked", fetch: "blocked" });
	}, 30_000);

	test("the shell opened on its own is sandboxed and does nothing", async () => {
		const res = await page.goto(`${base}${FRAME_SHELL}`);
		const csp = res!.headers()["content-security-policy"] ?? "";
		expect(csp).toContain("sandbox allow-scripts");
		expect(csp).toContain("frame-ancestors 'self'");
		expect(await page.evaluate(() => self.origin)).toBe("null");
		await page.evaluate((message) => postMessage(message, "*"), frameShellMessage("<p id=x>written</p>"));
		await page.waitForTimeout(300);
		expect(await page.locator("#x").count()).toBe(0);
	}, 30_000);
});
