import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BrowserContext, Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { CANVAS_READY, journey } from "./helpers.ts";

/**
 * Yard for desktop's downloads, wherever they are offered: the workspace's bottom bar (a "Desktop app" button and its
 * popover, or a row of a phone's "…"), the docs page `/docs/install/desktop#download`, reached signed out from the
 * homepage, and the public footer. Shown only when this Yard publishes the app (`desktop` in `/v1/runner/releases`).
 */
let e2e: E2E;
const pages: Page[] = [];
const T = { timeout: 15_000 };
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const DESKTOP = { macArm: "https://dl.example/yard-arm64.dmg", macIntel: "https://dl.example/yard-x64.dmg", windows: "https://dl.example/yard-setup.exe", linux: "https://dl.example/yard.AppImage" };
const releases = (desktop: typeof DESKTOP | null) => ({ latest: null, installScript: { sh: "", ps1: "" }, composeFile: "", composeVersion: 2, desktop });

/** Releases answered per context, so a test can wait until the page has had its answer. */
const answered = new WeakMap<BrowserContext, Promise<void>>();

/** Answers `/v1/runner/releases` for everything the context opens: with `desktop`, without it, or a failure. */
async function mockReleases(context: BrowserContext, answer: typeof DESKTOP | null | "fail") {
	let done!: () => void;
	answered.set(context, new Promise<void>((resolve) => (done = resolve)));
	await context.route(/\/v1\/runner\/releases$/, async (route) => {
		await (answer === "fail" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"boom"}' }) : route.fulfill({ contentType: "application/json", body: JSON.stringify(releases(answer)) }));
		done();
	});
}

async function openWorkspace(answer: typeof DESKTOP | null | "fail", options: { viewport?: { width: number; height: number }; userAgent?: string } = {}): Promise<Page> {
	const context = await e2e.context("alex", options.viewport);
	await mockReleases(context, answer);
	const page = await context.newPage();
	if (options.userAgent) await page.addInitScript((ua) => Object.defineProperty(navigator, "userAgent", { get: () => ua }), options.userAgent);
	pages.push(page);
	await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/canvases/main")}`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(CANVAS_READY, { state: "attached", timeout: 20_000 });
	return page;
}

/** A signed-out visitor's page, with the releases answered as given. */
async function openPublic(path: string, answer: typeof DESKTOP | null | "fail", userAgent = MAC_UA): Promise<Page> {
	const context = await e2e.context(undefined, undefined, { docs: true });
	await mockReleases(context, answer);
	const page = await context.newPage();
	await page.addInitScript((ua) => Object.defineProperty(navigator, "userAgent", { get: () => ua }), userAgent);
	pages.push(page);
	await page.goto(`${e2e.baseUrl}${path}`, { waitUntil: "domcontentloaded" });
	return page;
}

const downloadLinks = (page: Page, scope: string) =>
	page.locator(`${scope} [data-desktop-download]`).evaluateAll((els) => els.map((el) => ({ kind: el.getAttribute("data-desktop-download"), text: el.textContent!.trim(), href: el.getAttribute("href") })));

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

describe("Yard for desktop's downloads", () => {
	test(
		"the bottom bar offers them when the app is published: this system first, the others below, the guide and Connect",
		journey("desktop-footer", () => pages, async () => {
			const page = await openWorkspace(DESKTOP, { userAgent: WINDOWS_UA });
			const button = page.locator("[data-footer-desktop]");
			await button.waitFor(T);
			// Left of Send feedback, on the right of the bar.
			const [desktopBox, feedbackBox] = await Promise.all([button.boundingBox(), page.locator("[data-footer-feedback]").boundingBox()]);
			expect(desktopBox!.x).toBeLessThan(feedbackBox!.x);
			expect(await page.getByRole("button", { name: "Desktop app" }).count()).toBe(1);

			// Another popover is open: opening this one closes it.
			await page.locator("[data-footer-status]").click();
			await page.getByRole("dialog", { name: "Workspace health" }).waitFor(T);
			await button.click();
			const panel = page.locator("[data-footer-desktop-panel]");
			await panel.waitFor(T);
			expect(await page.getByRole("dialog", { name: "Workspace health" }).count()).toBe(0);
			expect(await page.getByRole("dialog", { name: "Download Yard for desktop" }).count()).toBe(1);

			expect(await downloadLinks(page, "[data-footer-desktop-panel]")).toEqual([
				{ kind: "primary", text: "Download for Windows", href: DESKTOP.windows },
				{ kind: "other", text: "Mac (Apple silicon)", href: DESKTOP.macArm },
				{ kind: "other", text: "Mac (Intel)", href: DESKTOP.macIntel },
				{ kind: "other", text: "Linux (AppImage)", href: DESKTOP.linux },
			]);
			expect(await panel.locator("[data-footer-desktop-docs]").getAttribute("href")).toBe("/docs/install/desktop");
			// Focus went into the popover, and Escape gives it back to the button.
			expect(await page.evaluate(() => !!document.activeElement?.closest("[role='dialog']"))).toBe(true);
			await page.keyboard.press("Escape");
			await panel.waitFor({ state: "detached", ...T });
			expect(await page.evaluate(() => document.activeElement?.closest("[data-footer-desktop]") !== null)).toBe(true);
			// A click outside closes it too.
			await button.click();
			await panel.waitFor(T);
			await page.mouse.click(700, 300);
			await panel.waitFor({ state: "detached", ...T });

			// Connect a machine opens the existing dialog over the workspace.
			await button.click();
			await panel.locator("[data-footer-desktop-connect]").click();
			await page.waitForURL(/[?&]connect/, T);
			await page.locator("[data-connect-steps]").waitFor(T);
			// The dialog's Desktop app step draws the same buttons.
			expect((await downloadLinks(page, "[data-connect-way='desktop']")).map((d) => d.href)).toEqual([DESKTOP.windows, DESKTOP.macArm, DESKTOP.macIntel, DESKTOP.linux]);
		}),
		90_000,
	);

	test(
		"the bottom bar has no button when the app is not published, or the releases cannot be read",
		journey("desktop-footer-none", () => pages, async () => {
			for (const answer of [null, "fail"] as const) {
				const page = await openWorkspace(answer);
				await page.locator("[data-footer-feedback]").waitFor(T);
				await answered.get(page.context());
				// One more frame for the footer to draw what it was told.
				await page.evaluate(() => new Promise(requestAnimationFrame));
				expect(await page.locator("[data-footer-desktop]").count()).toBe(0);
			}
		}),
		90_000,
	);

	test(
		"on a phone the bar keeps its width and the downloads are a row of the More menu",
		journey("desktop-footer-phone", () => pages, async () => {
			const page = await openWorkspace(DESKTOP, { viewport: { width: 390, height: 844 }, userAgent: MAC_UA });
			await page.locator("[data-footer-more] button").click();
			await page.locator("[data-footer-item='desktop']").click();
			await page.locator("[data-footer-desktop-panel]").waitFor(T);
			expect(await page.locator("[data-footer-desktop]").count()).toBe(0);
			expect((await downloadLinks(page, "[data-footer-desktop-panel]")).slice(0, 2).map((d) => d.kind)).toEqual(["primary", "primary"]);
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		}),
		90_000,
	);

	test(
		"signed out, from the homepage to the docs' Download section: this system's installer first, no sign-in on the way",
		journey("desktop-docs", () => pages, async () => {
			const home = await openPublic("/", DESKTOP, MAC_UA);
			// The hero keeps its two buttons, with a quiet line to the downloads under it; the footer links there too.
			await home.locator("[data-hero-desktop] a").waitFor(T);
			expect(await home.locator("section[aria-labelledby='hero'] a.rounded-control").count()).toBe(2);
			expect(await home.locator("footer a[href='/docs/install/desktop#download']").count()).toBe(1);
			await home.locator("[data-hero-desktop] a").click();
			await home.waitForURL(/\/docs\/install\/desktop#download$/, T);
			const live = home.locator("[data-desktop-downloads-live='ready']");
			await live.waitFor(T);
			expect(await downloadLinks(home, "[data-desktop-downloads-live]")).toEqual([
				{ kind: "primary", text: "Download for Mac (Apple silicon)", href: DESKTOP.macArm },
				{ kind: "primary", text: "Download for Mac (Intel)", href: DESKTOP.macIntel },
				{ kind: "other", text: "Windows", href: DESKTOP.windows },
				{ kind: "other", text: "Linux (AppImage)", href: DESKTOP.linux },
			]);
			// Step 1 points at the section, the docs' footer links there too, and nothing sent the visitor to sign in.
			expect(await home.locator("a[href='#download']").count()).toBeGreaterThan(0);
			expect(await home.locator("footer a[href='/docs/install/desktop#download']").count()).toBe(1);
			expect(home.url()).not.toContain("/signin");
		}),
		60_000,
	);

	test(
		"without scripts the docs' Download section says where the downloads appear, never an empty box",
		journey("desktop-docs-noscript", () => pages, async () => {
			const context = await e2e.browser.newContext({ javaScriptEnabled: false });
			const page = await context.newPage();
			pages.push(page);
			await page.goto(`${e2e.baseUrl}/docs/install/desktop`, { waitUntil: "domcontentloaded" });
			const live = page.locator("[data-desktop-downloads-live='loading']");
			expect(await live.innerText()).toContain("The downloads for your system appear here.");
			await context.close();
		}),
		60_000,
	);

	test(
		"the docs' Download section says the app is not published when there is none, or the releases cannot be read",
		journey("desktop-docs-none", () => pages, async () => {
			for (const answer of [null, "fail"] as const) {
				const page = await openPublic("/docs/install/desktop", answer);
				await page.locator("[data-desktop-downloads-live='none']").waitFor(T);
				expect(await page.locator("[data-desktop-download]").count()).toBe(0);
				expect(await page.locator("[data-desktop-downloads-live]").innerText()).toContain("does not publish Yard for desktop");
			}
		}),
		60_000,
	);
});
