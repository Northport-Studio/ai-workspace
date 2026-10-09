import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { browserPath, type E2E, startE2E, until } from "./harness.ts";
import { journey, toast } from "./helpers.ts";

/**
 * Screenshot in a container: the runner opens a browser inside the box,
 * captures a page and the picture lands on the container's canvas.
 */

// The capture needs a browser the box can start: a Chromium binary (named by the environment, or Playwright's own
// when it is installed), and playwright-core where the box's script can load it.
const browser = browserPath();
const modules = join(import.meta.dir, "..", "node_modules", ".bun");
const playwright = existsSync(modules) ? readdirSync(modules).find((d) => d.startsWith("playwright-core@")) : undefined;
const canCapture = !!browser && !!playwright;

let e2e: E2E;
let page: Page;

beforeAll(async () => {
	if (playwright) process.env.NODE_PATH = join(modules, playwright, "node_modules");
	// The box's script finds the browser by this variable (the process driver passes it through).
	if (browser && !process.env.CHROMIUM_PATH && !process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = browser;
	e2e = await startE2E();
	page = await e2e.open("alex", "/:org/w/:workspace/c/:container?tab=context");
	// The project's own board, where the picture lands: behind "Arrange on a board" on its Context tab.
	await page.locator("[data-project-context]").getByRole("button", { name: "Arrange on a board" }).click();
	await page.waitForSelector("[data-container-canvas] [data-canvas][data-sync='synced'] [data-bid]", { timeout: 20_000 });
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const IMAGES = "[data-container-canvas] [data-canvas-layer] > [data-bid] img";
const popover = () => page.getByRole("dialog", { name: "Take a screenshot" });
async function openPopover() {
	// "More" in the project's header opens the project menu.
	await page.locator("[data-project-header]").getByRole("button", { name: "More", exact: true }).click();
	await page.getByRole("menuitem", { name: "Take a screenshot…" }).click();
	await popover().waitFor(T);
}
async function closePopover() {
	if (!(await popover().count())) return;
	await page.keyboard.press("Escape");
	await popover().waitFor({ state: "detached", ...T });
}
/** Every picture on the container's canvas (Fit first: the canvas only keeps what is near the view in the page). */
async function pictures(): Promise<{ alt: string; width: number }[]> {
	await closePopover();
	await page.locator("[data-container-canvas]").getByRole("button", { name: "Fit" }).click();
	return page.locator(IMAGES).evaluateAll((els) => els.map((el) => ({ alt: el.getAttribute("alt") ?? "", width: (el as HTMLImageElement).naturalWidth })));
}

test(
	"an address that is not http(s) is refused with the reason, and nothing is added",
	journey("screenshot-invalid", () => [page], async () => {
		const before = (await pictures()).length;
		await openPopover();
		await popover().locator("input[name='screenshot-url']").fill("file:///etc/passwd");
		await popover().getByRole("button", { name: "Capture page" }).click();
		await popover().getByText("Enter an http(s) URL to capture.").waitFor(T);
		// The form is ready for another go, and the canvas is as it was.
		await until("the button is ready again", () => popover().getByRole("button", { name: "Capture page" }).isEnabled(), Boolean);
		expect(await toast(page, "Screenshot added").count()).toBe(0);
		expect((await pictures()).length).toBe(before);
	}),
	60_000,
);

test.skipIf(!canCapture)(
	"Screenshot → Capture page puts a picture of that page on the container's canvas",
	journey("screenshot-capture", () => [page], async () => {
		const before = (await pictures()).length;
		await openPopover();
		await popover().locator("input[name='screenshot-url']").fill(e2e.baseUrl);
		await popover().getByRole("button", { name: "Capture page" }).click();
		await toast(page, "Screenshot added to the canvas").waitFor({ timeout: 90_000 });
		expect(await popover().getByText("Enter an http(s) URL to capture.").count()).toBe(0);

		// One more picture, named as a screenshot, loaded at the size that was asked for.
		const after = await until("the picture on the canvas", pictures, (all) => all.length === before + 1 && all.every((p) => p.width > 0), 30_000);
		const shot = after.find((p) => /^screenshot-\d{8}-\d{6}\.png$/.test(p.alt));
		expect(shot).toBeDefined();
		expect(shot!.width).toBe(1440);
		// It is a file in the container on the runner.
		const container = await e2e.api<{ slug: string }>("alex", `/v1/containers/${e2e.seeded.container!.id}`);
		const { Glob } = await import("bun");
		const files = [...new Glob(`**/${container.slug}/uploads/${shot!.alt}`).scanSync({ cwd: e2e.stack.dataDir, dot: true })];
		expect(files.length).toBe(1);
	}),
	120_000,
);

test("the screenshot journey logged no errors", () => {
	// The refused capture is answered 400 on purpose; the browser logs it as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
