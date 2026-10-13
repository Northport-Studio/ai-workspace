import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * A prototype as a page of its own: made from the composer's Prototype mode, it opens from the side nav with its
 * round, where it is used, Insert into a doc, Start work and Write spec, and per screen its comments and Kept / Not
 * kept. A comment and a reply are saved on their screen; on one screen shown large, zoomed in or not, a drag moves the
 * picture and a click adds a numbered pin at that spot that is still there after a reload, and Add a comment under the
 * picture opens the field. Refine makes the next round from the kept screens' comments and leaves out the screens
 * that are not kept; placed in a doc, the prototype shows only its kept screens; Write spec opens the spec dialog.
 */
let e2e: E2E;
let alex: Page;
let protoUrl = "";

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
const PAGE = "[data-prototype-page]";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await alex.waitForSelector(DOC_READY, T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("prototype page", () => {
	test(
		"made from the composer, it opens as its own page with its round, Used in, its three actions and, per screen, comments and Kept / Not kept",
		journey("prototype-page-open", () => [alex], async () => {
			await alex.locator("[data-composer-text]").click();
			await alex.locator("[data-composer-mode='prototype']").click();
			await alex.locator("[data-composer-text]").fill("Bulk select in the asset library");
			await alex.locator("[data-composer-send]").click();
			await until("the prototype is in the side nav", () => alex.locator("[data-file-group='prototypes'] [data-file-group-count]").innerText(), (n) => n === "1", 60_000);
			const group = alex.locator("[data-file-group='prototypes']");
			if ((await group.locator("> button").getAttribute("aria-expanded")) === "false") await group.locator("> button").click();
			await until("round 1 is in", () => group.locator("[data-board-file]").innerText(), (t) => t.includes("round 1"), 60_000);
			await group.locator("[data-board-file] button").nth(1).click();
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor(T);
			protoUrl = alex.url();
			expect(await alex.locator("[data-round-switcher]").innerText()).toMatch(/Round \d+\s+of \d+/);
			for (const name of ["Insert into", "Start work", "Write spec"]) expect(await alex.locator(`${PAGE} button:has-text('${name}')`).count()).toBeGreaterThan(0);
			expect(await alex.locator("[data-used-in]").count()).toBe(1);
			const cards = alex.locator(`${PAGE} [data-screen-card]`);
			expect(await cards.count()).toBeGreaterThanOrEqual(2);
			expect(await alex.locator(`${PAGE} [data-screen-kept]`).count()).toBe(await cards.count());
			expect(await alex.locator(`${PAGE} [data-screen-comments-button]`).count()).toBe(await cards.count());
			await keepShot(alex, "prototype-page");
		}),
	);

	test(
		"a screen's comment count opens its comments; a comment and a reply are saved on that screen",
		journey("prototype-page-comments", () => [alex], async () => {
			const button = alex.locator(`${PAGE} [data-screen-comments-button]`).nth(1);
			await button.click();
			const popover = alex.locator("[data-screen-comments]");
			await popover.waitFor(T);
			await popover.locator("[data-screen-comment-field]").fill("Make the bar sticky.");
			await alex.keyboard.press("Enter");
			await popover.locator("[data-screen-comment]", { hasText: "Make the bar sticky." }).waitFor(T);
			await alex.reload();
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor(T);
			await alex.locator(`${PAGE} [data-screen-comments-button]`).nth(1).click();
			await alex.locator("[data-screen-comments] [data-screen-comment]", { hasText: "Make the bar sticky." }).waitFor(T);
		}),
	);

	test(
		"on one screen shown large, zoomed in, a drag moves the picture and a click adds a numbered pin at that spot that is still there after a reload; Add a comment opens the field",
		journey("prototype-page-pin", () => [alex], async () => {
			const screen = await alex.locator(`${PAGE} [data-screen-card]`).nth(1).getAttribute("data-screen-card");
			await alex.goto(`${protoUrl.split("?")[0]}?screen=${screen}`);
			const frame = alex.locator(`${PAGE} [data-zoom-frame]`);
			const picture = alex.locator("[data-screen-picture]");
			await picture.waitFor(T);
			await until("the picture is in", () => picture.boundingBox(), (b) => !!b && b.width > 0 && b.height > 0);
			// Under the picture: the zoom controls, Add a comment and the count with its hint.
			const bar = alex.locator(`${PAGE} [data-zoom-controls]`);
			expect(await bar.locator("[data-zoom-in]").count()).toBe(1);
			expect(await bar.locator("[data-screen-add-comment]").innerText()).toContain("Add a comment");
			expect(await bar.locator("[data-screen-bar-count]").innerText()).toContain("click the picture to pin one");
			await bar.locator("[data-zoom-in]").click();
			await bar.locator("[data-zoom-in]").click();
			await until("the picture is zoomed in", () => alex.locator(`${PAGE} [data-zoom-image]`).getAttribute("data-zoom"), (z) => Number(z) > 200);
			// A drag moves the picture and drops no pin.
			const box = (await frame.boundingBox())!;
			const before = (await picture.boundingBox())!;
			await alex.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
			await alex.mouse.down();
			await alex.mouse.move(box.x + box.width * 0.5 - 60, box.y + box.height * 0.5 - 40, { steps: 6 });
			await alex.mouse.up();
			const moved = (await picture.boundingBox())!;
			expect(Math.abs(moved.x - before.x) + Math.abs(moved.y - before.y)).toBeGreaterThan(20);
			expect(await alex.locator("[data-pin-new]").count()).toBe(0);
			// A click pins the spot under the pointer, as 0–1 of the picture.
			const spot = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.4 };
			const want = { x: (spot.x - moved.x) / moved.width, y: (spot.y - moved.y) / moved.height };
			await alex.mouse.click(spot.x, spot.y);
			await alex.locator("[data-pin-new]").waitFor(T);
			await alex.locator("[data-screen-comment-field]").fill("Pinned here.");
			await alex.keyboard.press("Enter");
			await alex.locator("[data-pin][data-pin-n]").first().waitFor(T);
			await alex.keyboard.press("Escape");
			// Zoomed in, the pin sits on the spot clicked, at its usual size.
			const at = (await alex.locator("[data-pin][data-pin-n]").first().boundingBox())!;
			expect(Math.abs(at.x + at.width / 2 - spot.x)).toBeLessThan(3);
			expect(Math.abs(at.y + at.height / 2 - spot.y)).toBeLessThan(3);
			expect(Math.abs(at.width - 28)).toBeLessThan(2);
			await alex.reload();
			const pin = alex.locator("[data-pin][data-pin-n]").first();
			await pin.waitFor(T);
			const stored = await pin.evaluate((el) => ({ x: parseFloat((el as HTMLElement).style.left) / 100, y: parseFloat((el as HTMLElement).style.top) / 100 }));
			expect(Math.abs(stored.x - want.x)).toBeLessThan(0.01);
			expect(Math.abs(stored.y - want.y)).toBeLessThan(0.01);
			await pin.click();
			await alex.locator("[data-screen-comments] [data-screen-comment]", { hasText: "Pinned here." }).waitFor(T);
			await keepShot(alex, "prototype-viewer-desktop");
			await alex.keyboard.press("Escape");
			await until("the comments are closed", () => alex.locator("[data-screen-comments]").count(), (n) => n === 0);
			// Add a comment opens the screen's comments with the field ready.
			await alex.locator(`${PAGE} [data-screen-add-comment]`).click();
			await alex.locator("[data-screen-comments] [data-screen-comment-field]").waitFor(T);
			await until("the field has the focus", () => alex.evaluate(() => document.activeElement?.hasAttribute("data-screen-comment-field") ?? false), (f) => f);
			await alex.keyboard.press("Escape");
			// On a phone the same bar is under the picture, and Add a comment opens the comments as a sheet.
			await alex.setViewportSize({ width: 390, height: 844 });
			try {
				await alex.locator("[data-board-phone-head]").waitFor(T);
				await alex.locator(`${PAGE} [data-screen-add-comment]`).waitFor(T);
				await keepShot(alex, "prototype-viewer-phone");
				await alex.locator(`${PAGE} [data-screen-add-comment]`).click();
				await alex.locator("[data-screen-comments] [data-screen-comment-field]").waitFor(T);
				await alex.keyboard.press("Escape");
			} finally {
				await alex.setViewportSize({ width: 1440, height: 900 });
			}
		}),
	);

	test(
		"Not kept leaves a screen out; Refine makes round 2 from the kept screens' comments, and the screen not kept is not in it",
		journey("prototype-page-refine", () => [alex], async () => {
			await alex.goto(protoUrl.split("?")[0]!);
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor(T);
			const cards = alex.locator(`${PAGE} [data-screen-card]`);
			const last = cards.last();
			const dropped = await last.getAttribute("data-screen-card");
			const commented = await cards.nth(1).getAttribute("data-screen-card");
			await last.locator("[data-screen-kept]").click();
			await until("the screen is not kept", () => last.getAttribute("data-kept"), (v) => v === "false");
			await alex.locator("[data-composer-text]").click();
			await alex.locator("[data-composer-mode='refine']").click();
			await alex.locator("[data-composer-text]").fill("Calmer overall.");
			await alex.locator("[data-composer-send]").click();
			const before = Number((await alex.locator(PAGE).getAttribute("data-round-shown")) ?? "1");
			await until("the next round is being made", () => alex.locator(PAGE).getAttribute("data-making"), (v) => v === String(before + 1), 20_000);
			await until("the next round is in", () => alex.locator("[data-round-switcher]").innerText(), (t) => t.includes(`Round ${before + 1}`), 90_000);
			expect(await alex.locator(`${PAGE} [data-screen-card='${dropped}']`).count()).toBe(0);
			// The screen with comments was reworked from them, the other kept one carried over.
			await until("the commented screen says Reworked", () => alex.locator(`${PAGE} [data-screen-card='${commented}']`).getAttribute("data-badge"), (b) => b === "Reworked", 20_000);
			const badges = await alex.locator(`${PAGE} [data-screen-card]`).evaluateAll((els) => els.map((el) => el.getAttribute("data-badge")));
			expect(badges.every((b) => b === "Reworked" || b === "Carried over")).toBe(true);
		}),
	);

	test(
		"placed in a doc it follows the latest round and shows only the kept screens; Write spec opens the spec dialog",
		journey("prototype-page-in-doc", () => [alex], async () => {
			await alex.locator(`${PAGE} button:has-text('Insert into')`).click();
			await alex.locator(`${PAGE} button:has-text('Write spec')`).click();
			await alex.locator("[data-write-spec] [data-spec-source]").first().waitFor(T);
			expect(await alex.locator("[data-write-spec] [data-spec-saved]").innerText()).toContain("Saved to Specs as");
			await alex.locator("[data-write-spec] [aria-label='Close']").click();
			await alex.locator("[data-sidebar='left'] [data-board-doc] button").nth(1).click();
			await alex.waitForSelector(DOC_READY, T);
			const embed = alex.locator(`${DOC_READY} [data-doc-embed='prototype']`);
			await embed.waitFor(T);
			expect(await embed.innerText()).toContain("follows the latest");
			expect(await embed.locator("[data-embed-note]").innerText()).toMatch(/Used whole: \d+ kept screens?/);
		}),
	);
	test(
		"Write spec lists what it reads, leaves a single screen out, shows the draft, saves it under Specs, and Create project makes a project from it",
		journey("prototype-page-write-spec", () => [alex], async () => {
			await alex.goto(protoUrl.split("?")[0]!);
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor(T);
			await alex.locator(`${PAGE} button:has-text('Write spec')`).click();
			const dialog = alex.locator("[data-write-spec]");
			await dialog.locator("[data-spec-source]").first().waitFor(T);
			// The prototype comes in unfolded with its kept screens; one is left out and the draft drops it.
			const screen = dialog.locator("[data-spec-screen]").first();
			await screen.waitFor(T);
			const name = (await screen.locator("span.truncate").innerText()).trim();
			await dialog.locator("[data-spec-draft-text] .paper-doc h1").waitFor(T);
			await screen.locator("[role='checkbox']").click();
			expect(await screen.innerText()).toContain("left out");
			await until("the draft drops the screen", () => dialog.locator("[data-spec-draft-text]").innerText(), (t) => !t.includes(`› ${name}`), 20_000);
			const saved = await dialog.locator("[data-spec-saved]").innerText();
			expect(saved).toMatch(/Saved to Specs as [a-z0-9-]+\.md/);
			// It is a spec of the board, filed under Specs.
			await until("the spec is on the board", () => alex.locator("[data-file-group='specs'] [data-file-group-count]").innerText().catch(() => "0"), (n) => Number(n) >= 1);
			await dialog.getByRole("button", { name: "Create project" }).click();
			const create = alex.locator("[role='dialog'][aria-label='Write spec']");
			await create.waitFor(T);
			// The project dialog makes a project from the spec ("Makes a project from the spec …").
			expect(await create.innerText()).toContain("Makes a project from the spec");
			await create.getByRole("button", { name: "Write spec", exact: true }).click();
			await alex.waitForURL(/\/c\/[^/?]+$/, { timeout: 30_000 });
		}),
	);
});
