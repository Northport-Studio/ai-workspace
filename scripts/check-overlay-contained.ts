/**
 * Overlay stories open from a control, stay inside the preview frame and close with Escape.
 *
 *   bun run check:overlay-contained [--base-url http://localhost:5173]
 */
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dir, "..");
const args = process.argv.slice(2);
let base = args.includes("--base-url") ? args[args.indexOf("--base-url") + 1]! : "";
let server: ReturnType<typeof Bun.spawn> | undefined;
if (!base) {
	const port = 5300 + Math.floor(Math.random() * 400);
	server = Bun.spawn(["bunx", "vite", "dev", "--port", String(port), "--strictPort"], { cwd: join(root, "apps/web"), stdout: "ignore", stderr: "ignore" });
	base = `http://localhost:${port}`;
	for (let i = 0; i < 120; i++) {
		if (await fetch(base).then((r) => r.ok || r.status < 500, () => false)) break;
		await Bun.sleep(500);
	}
}
/** Anchored panels hang off their button and do not cover the page: they only have to open and close. */
const ANCHORED = new Set(["Menu", "Popover"]);
const OVERLAYS = ["Modal", "ConfirmDialog", "AttachPicker", "Menu", "Popover", "SidebarCustomizeDialog", "Drawer", "ImageLightbox", "ExpandShell"];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const problems: string[] = [];
const shots = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : undefined;
for (const name of OVERLAYS) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
	await page.goto(`${base}/design-system?c=${name}`, { waitUntil: "load", timeout: 120_000 });
	await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
	const open = page.getByRole("button", { name: /^Open$/ }).first();
	// A dev server compiles the catalog on the first visit: the control comes when it has.
	const opens = await open.waitFor({ timeout: 90_000 }).then(() => true, () => false);
	if (!opens) {
		problems.push(`${name}: no Open control`);
		await page.close();
		continue;
	}
	await open.click();
	await page.waitForTimeout(400);
	const anchored = ANCHORED.has(name);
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
	if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
	await page.keyboard.press("Escape");
	await page.waitForTimeout(300);
	const left = await page.locator("[role=dialog], [role=menu], [data-drawer-scrim]").count();
	if (left) problems.push(`${name}: still open after Escape`);
	await page.close();
}
await browser.close();
server?.kill();
if (problems.length) {
	console.error(problems.map((p) => `  ✗ ${p}`).join("\n"));
	process.exit(1);
}
console.log(`overlays contained — ${OVERLAYS.length} stories open from a control, stay in the frame and close with Escape`);
