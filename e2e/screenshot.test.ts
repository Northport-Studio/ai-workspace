import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { browserPath, type E2E, startE2E, until } from "./harness.ts";
import { journey, projectForm, projectPage, specTab, toast } from "./helpers.ts";

/**
 * Screenshot in a container: the runner opens a browser inside the box,
 * captures a page and the picture is listed on the project's page, as a row of kind "Image" under Context (a project
 * has no board of its own for it to land on).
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
	page = await e2e.open("alex", "/:org/w/:workspace/c/:container");
	// The project's page, where the picture is listed: a row under Context, once what the project links has been read.
	// The seeded project's spec is still a draft: its page is the spec, and Context is the tab beside its chat (drawn
	// only while that tab is on, so it stays on for this journey).
	await projectPage(page);
	if ((await projectForm(page)) === "spec") await specTab(page, "context");
	await page.waitForSelector("[data-project-section='context'] [data-context-block]", { timeout: 20_000 });
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const IMAGES = "[data-project-section='context'] [data-context-block]";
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
/** Every picture the project's page lists: the Context rows of kind "Image", with the row's text (its title and the file it is). */
async function pictures(): Promise<{ id: string; text: string }[]> {
	await closePopover();
	const rows = await page.locator(IMAGES).evaluateAll((els) => els.map((el) => ({ id: el.getAttribute("data-context-block") ?? "", kind: el.querySelector("[data-project-row-kind]")?.textContent?.trim() ?? "", text: (el as HTMLElement).innerText })));
	return rows.filter((row) => row.kind === "Image").map(({ id, text }) => ({ id, text }));
}

test(
	"an address that is not http(s) is refused with the reason, and nothing is added",
	journey("screenshot-invalid", () => [page], async () => {
		const before = (await pictures()).length;
		await openPopover();
		await popover().locator("input[name='screenshot-url']").fill("file:///etc/passwd");
		await popover().getByRole("button", { name: "Capture page" }).click();
		await popover().getByText("Enter an http(s) URL to capture.").waitFor(T);
		// The form is ready for another go, and the project lists what it did before.
		await until("the button is ready again", () => popover().getByRole("button", { name: "Capture page" }).isEnabled(), Boolean);
		expect(await toast(page, "Screenshot added").count()).toBe(0);
		expect((await pictures()).length).toBe(before);
	}),
	60_000,
);

test.skipIf(!canCapture)(
	"Screenshot → Capture page adds a picture of that page to the project: a row of kind Image under Context, which opens the picture",
	journey("screenshot-capture", () => [page], async () => {
		const before = (await pictures()).length;
		await openPopover();
		await popover().locator("input[name='screenshot-url']").fill(e2e.baseUrl);
		await popover().getByRole("button", { name: "Capture page" }).click();
		await toast(page, "Screenshot added to the project's context").waitFor({ timeout: 90_000 });
		expect(await popover().getByText("Enter an http(s) URL to capture.").count()).toBe(0);

		// One more picture, named as a screenshot and made in this project.
		const after = await until("the picture under Context", pictures, (all) => all.length === before + 1, 30_000);
		const shot = after.find((p) => /screenshot-\d{8}-\d{6}\.png/.test(p.text));
		expect(shot).toBeDefined();
		const name = shot!.text.match(/screenshot-\d{8}-\d{6}\.png/)![0];
		const row = page.locator(`${IMAGES}[data-context-block="${shot!.id}"]`);
		expect(await row.locator("[data-project-row-kind]").innerText()).toBe("Image");
		expect(await row.locator("[data-project-row-sub]").innerText()).toContain("Made in this project");
		// Opened from its row, it is loaded at the size that was asked for.
		await row.locator("[data-project-row-open]").click();
		const picture = page.locator("[data-expand-pane] img").first();
		await picture.waitFor(T);
		expect(await until("the picture is loaded", () => picture.evaluate((el) => (el as HTMLImageElement).naturalWidth), (width) => width > 0, 30_000)).toBe(1440);
		await page.keyboard.press("Escape");
		await page.locator("[data-expand-pane]").waitFor({ state: "detached", ...T });
		// It is a file in the container on the runner.
		const container = await e2e.api<{ slug: string }>("alex", `/v1/containers/${e2e.seeded.container!.id}`);
		const { Glob } = await import("bun");
		const files = [...new Glob(`**/${container.slug}/uploads/${name}`).scanSync({ cwd: e2e.stack.dataDir, dot: true })];
		expect(files.length).toBe(1);
	}),
	120_000,
);

test("the screenshot journey logged no errors", () => {
	// The refused capture is answered 400 on purpose; the browser logs it as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
