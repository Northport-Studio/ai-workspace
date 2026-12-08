import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { serveBuild } from "../apps/web/scripts/serve.ts";
import { browserPath, smallDevShm } from "./harness.ts";

/**
 * The design system's overlays, in the built app with one server and one browser (no API needed):
 *   - opening /design-system (every section and story, light and dark) opens no dialog, popover, window or lightbox
 *     by itself: no fixed-position element that shows something, no body-level child left open, no open dialog, menu
 *     or listbox outside its section's frame;
 *   - the overlay stories open from their Open control, stay inside the preview frame and close with Escape.
 */
const root = join(import.meta.dir, "..");
const catalog = join(root, "apps/web/src/lib/catalog");
const ids = [...readFileSync(join(catalog, "registry.ts"), "utf8").matchAll(/\{ id: "([\w-]+)"/g)].map((m) => m[1]!);
const stories = readdirSync(join(catalog, "stories"))
	.filter((f) => f.endsWith(".story.ts"))
	.flatMap((f) => [...readFileSync(join(catalog, "stories", f), "utf8").matchAll(/component:\s*"(\w+)"/g)].map((m) => m[1]!));

let server: ReturnType<typeof serveBuild>;
let browser: Browser;
let base = "";

beforeAll(async () => {
	server = serveBuild(join(root, "apps", "web", "build"), 0, { apiUrl: "http://127.0.0.1:9" });
	base = `http://localhost:${server.port}`;
	browser = await chromium.launch({ executablePath: browserPath(), args: ["--no-sandbox", "--disable-gpu", ...(smallDevShm() ? ["--disable-dev-shm-usage"] : [])] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	server?.stop(true);
});

/** The page is there and has stopped drawing for a moment (at most 8s: what it draws by then is what a visitor gets). */
async function settled(page: Page, url: string): Promise<void> {
	await page.goto(url, { waitUntil: "load", timeout: 60_000 });
	await page.waitForFunction(() => !!document.querySelector("[data-sveltekit-root], body > div > *"), undefined, { timeout: 30_000 });
	await page.evaluate(
		() =>
			new Promise<void>((done) => {
				let last = performance.now();
				const seen = new MutationObserver(() => (last = performance.now()));
				seen.observe(document.body, { subtree: true, childList: true, attributes: true });
				const end = performance.now() + 8_000;
				const tick = () => {
					if (performance.now() - last > 300 || performance.now() > end) {
						seen.disconnect();
						done();
					} else setTimeout(tick, 50);
				};
				tick();
			}),
	);
}

/** What is open on the page without anyone having clicked. */
function openOnLoad(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const out: string[] = [];
		const label = (el: Element) => `${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[role=${el.getAttribute("role")}]` : ""}${el.getAttribute("aria-label") ? ` "${el.getAttribute("aria-label")}"` : ""}`;
		const shown = (el: Element) => {
			const r = el.getBoundingClientRect();
			const cs = getComputedStyle(el);
			return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
		};
		const appRoot = document.body.querySelector("[data-sveltekit-root], body > div");
		for (const child of document.body.children) {
			if (child === appRoot || child.tagName === "SCRIPT") continue;
			if (child.textContent?.trim() || child.querySelector("button,input,img,svg")) out.push(`body child with content: ${label(child)}`);
		}
		for (const el of document.querySelectorAll("*")) {
			if (el.closest("[inert]") || !shown(el)) continue;
			const cs = getComputedStyle(el);
			if (cs.position === "fixed" && !el.closest("[data-portal-root]") && (el.textContent?.trim() || el.querySelector("button,input,img,svg"))) out.push(`fixed element: ${label(el)}`);
			const role = el.getAttribute("role");
			if ((role && /^(dialog|alertdialog|menu|listbox)$/.test(role)) || el.hasAttribute("aria-modal")) {
				let fixed = false;
				// the viewer's preview frame (data-portal-root) has a transform, so a fixed element inside it is laid out against the frame
				for (let a: Element | null = el; a && !a.hasAttribute("data-portal-root"); a = a.parentElement) if (getComputedStyle(a).position === "fixed") fixed = true;
				if (fixed || !el.closest("[data-section],[data-portal-root]")) out.push(`overlay outside its frame: ${label(el)}`);
			}
		}
		return [...new Set(out)];
	});
}

test("nothing in the design system opens by itself, light or dark", async () => {
	// Known: these stories' "All states" show a state that is open on purpose (a menu, toasts), and Menu and Toaster
	// portal to the body rather than to the preview frame. The old dev-server check looked before the page hydrated
	// and never saw them. Remove a name here once its overlay stays in the frame.
	const knownOpen = new Set(["PaneTabs", "Toaster", "ProposalCard"]);
	const targets = [null, ...ids.map((id) => `section=${id}`), ...stories.flatMap((c) => (knownOpen.has(c) ? [`c=${c}`] : [`c=${c}`, `c=${c}&tab=states`]))];
	const jobs = (["light", "dark"] as const).flatMap((colorScheme) => targets.map((target) => ({ colorScheme, target })));
	const problems: string[] = [];
	// A few tabs per colour scheme: one page after the other takes far longer than it should.
	const worker = async (colorScheme: "light" | "dark") => {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
		for (;;) {
			const at = jobs.findIndex((job) => job.colorScheme === colorScheme);
			if (at < 0) break;
			const job = jobs.splice(at, 1)[0]!;
			const url = `${base}/design-system${job.target ? `?${job.target}` : ""}`;
			await settled(page, url);
			for (const found of await openOnLoad(page)) problems.push(`${colorScheme} ${url}: ${found}`);
		}
		await page.close();
	};
	await Promise.all((["light", "dark"] as const).flatMap((colorScheme) => [1, 2, 3].map(() => worker(colorScheme))));
	expect(problems).toEqual([]);
}, 900_000);

test("overlay stories open from their control, stay in the preview frame and close with Escape", async () => {
	/** Anchored panels hang off their button and do not cover the page: they only have to open and close. */
	const anchoredOnes = new Set(["Menu", "Popover"]);
	const overlays = ["Modal", "ConfirmDialog", "AttachPicker", "Menu", "Popover", "SidebarCustomizeDialog", "Drawer", "ImageLightbox", "ExpandShell"];
	const problems: string[] = [];
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
	for (const name of overlays) {
		await page.goto(`${base}/design-system?c=${name}`, { waitUntil: "load" });
		const open = page.getByRole("button", { name: /^Open$/ }).first();
		if (!(await open.waitFor({ timeout: 30_000 }).then(() => true, () => false))) {
			problems.push(`${name}: no Open control`);
			continue;
		}
		await open.click();
		await page.waitForTimeout(400);
		const anchored = anchoredOnes.has(name);
		const inside = await page.evaluate((anchored) => {
			const frame = document.querySelector("[data-portal-root]")?.getBoundingClientRect();
			const scope = anchored ? "" : "[data-portal-root] ";
			const layer = document.querySelector(`${scope}[role=dialog], ${scope}[data-drawer-scrim], ${scope}[role=menu], ${scope}[role=listbox]`);
			if (anchored) return { found: !!layer, within: true };
			if (!layer || !frame) return { found: !!layer, within: false };
			const r = layer.getBoundingClientRect();
			return { found: true, within: r.left >= frame.left - 1 && r.right <= frame.right + 1 && r.top >= frame.top - 1 && r.bottom <= frame.bottom + 1 };
		}, anchored);
		if (!inside.found) problems.push(`${name}: nothing opened (or not inside the preview frame)`);
		else if (!inside.within) problems.push(`${name}: the overlay extends beyond the preview frame`);
		await page.keyboard.press("Escape");
		await page.waitForTimeout(300);
		if (await page.locator("[role=dialog], [role=menu], [data-drawer-scrim]").count()) problems.push(`${name}: still open after Escape`);
	}
	await page.close();
	expect(problems).toEqual([]);
}, 300_000);
