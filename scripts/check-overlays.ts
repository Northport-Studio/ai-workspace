/**
 * Opening /design-system (every section, light and dark) must never open a dialog, popover, window or lightbox by
 * itself. Starts the web app's dev server, loads each page without clicking anything and fails on
 *   - any fixed-position element that shows something (a window or scrim portalled to the page),
 *   - a body-level child with content other than the app root (a popover or tooltip left open),
 *   - an open dialog, menu or listbox outside the section's own frame, or inside a fixed ancestor.
 *
 *   bun run check:overlays [--base-url http://localhost:5173]
 *
 * Set CHROMIUM_PATH to use a system Chromium instead of Playwright's download.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = join(import.meta.dir, "..");
const args = process.argv.slice(2);
const given = args.includes("--base-url") ? args[args.indexOf("--base-url") + 1] : undefined;

const ids = [...readFileSync(join(root, "apps/web/src/lib/catalog/registry.ts"), "utf8").matchAll(/\{ id: "([\w-]+)"/g)].map((m) => m[1]!);

const stories = readdirSync(join(root, "apps/web/src/lib/catalog/stories"))
	.filter((f) => f.endsWith(".story.ts"))
	.flatMap((f) => [...readFileSync(join(root, "apps/web/src/lib/catalog/stories", f), "utf8").matchAll(/component:\s*"(\w+)"/g)].map((m) => m[1]!));

let server: ReturnType<typeof Bun.spawn> | undefined;
let base = given ?? "";
if (!base) {
	const port = 5300 + Math.floor(Math.random() * 400);
	server = Bun.spawn(["bunx", "vite", "dev", "--port", String(port), "--strictPort"], { cwd: join(root, "apps/web"), stdout: "ignore", stderr: "ignore" });
	base = `http://localhost:${port}`;
	for (let i = 0; i < 120; i++) {
		if (await fetch(base).then((r) => r.ok || r.status < 500, () => false)) break;
		await Bun.sleep(500);
	}
}

const targets = [null, ...ids.map((id) => `section=${id}`), ...stories.flatMap((c) => [`c=${c}`, `c=${c}&tab=states`])];
/** The page is there and has stopped drawing for a moment (at most 8s: what it draws by then is what a visitor gets). */
async function settled(page: Page, url: string): Promise<void> {
	await page.goto(url, { waitUntil: "load", timeout: 120_000 });
	await page.waitForFunction(() => !!document.querySelector("[data-sveltekit-root], body > div > *"), undefined, { timeout: 60_000 });
	await page.waitForLoadState("networkidle", { timeout: 2_000 }).catch(() => {});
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

/**
 * Tabs per colour scheme: five, unless the box cannot start that many (`pids.max - pids.current`, which counts threads
 * and every other run side by side). Past the limit Chromium's tabs crash ("Target crashed"); a tab with its renderer
 * takes about 150 tasks.
 */
function tabsPerScheme(): number {
	try {
		const max = Number(readFileSync("/sys/fs/cgroup/pids.max", "utf8").trim());
		const used = Number(readFileSync("/sys/fs/cgroup/pids.current", "utf8").trim()) || 0;
		if (!Number.isFinite(max)) return 5;
		// The browser itself takes about 1,300 before its first tab.
		const tabs = Math.max(1, Math.min(5, Math.floor((max - used - 1_300) / 150 / 2)));
		if (tabs < 5) console.log(`The box has ${max - used} of its ${max} tasks free: ${tabs} tab(s) per colour scheme instead of 5.`);
		return tabs;
	} catch {
		return 5;
	}
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const problems: string[] = [];
try {
	// Each theme's pages, a few at a time: one after the other this takes far longer than any check should.
	const jobs = (["light", "dark"] as const).flatMap((colorScheme) => targets.map((target) => ({ colorScheme, target })));
	const worker = async (colorScheme: "light" | "dark") => {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
		for (;;) {
			const at = jobs.findIndex((job) => job.colorScheme === colorScheme);
			if (at < 0) break;
			const job = jobs.splice(at, 1)[0]!;
			const url = `${base}/design-system${job.target ? `?${job.target}` : ""}`;
			// A story's own timers and demo requests can keep the network busy for good: wait for the page, not for silence.
			await settled(page, url);
			const found = await page.evaluate(() => {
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
					if (role && /^(dialog|alertdialog|menu|listbox)$/.test(role) || el.hasAttribute("aria-modal")) {
						let fixed = false;
						// the viewer's preview frame (data-portal-root) has a transform, so a fixed element inside it is laid out against the frame
						for (let a: Element | null = el; a && !a.hasAttribute("data-portal-root"); a = a.parentElement) if (getComputedStyle(a).position === "fixed") fixed = true;
						if (fixed || !el.closest("[data-section],[data-portal-root]")) out.push(`overlay outside its frame: ${label(el)}`);
					}
				}
				return [...new Set(out)];
			});
			for (const f of found) problems.push(`${colorScheme} ${url}: ${f}`);
		}
		await page.close();
	};
	const tabs = tabsPerScheme();
	await Promise.all((["light", "dark"] as const).flatMap((colorScheme) => Array.from({ length: tabs }, () => worker(colorScheme))));
} finally {
	await browser.close();
	server?.kill();
}

if (problems.length) {
	console.error(problems.map((p) => `✗ ${p}`).join("\n"));
	process.exit(1);
}
console.log(`overlays ok — nothing opens on load across ${targets.length} pages, light and dark`);
