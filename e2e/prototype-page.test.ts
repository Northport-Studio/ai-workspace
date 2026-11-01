import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { navSection, dock, journey, keepShot, openDock, openDoc, startFrom } from "./helpers.ts";

/**
 * A prototype as a page of its own: made from the work composer's Prototype mode (⌘J on a doc, with "Add this doc"), it is listed under its
 * board's Prototypes in the sidebar and opens from there with its round, where it is used, Insert into a doc, Start work and Write spec, and per screen its comments and Kept / Not
 * kept. A comment and a reply are saved on their screen; on one screen shown large, zoomed in or not, a drag moves the
 * picture and a click adds a numbered pin at that spot that is still there after a reload, and a field under the
 * picture comments on the whole screen. The page has no composer of its own: "Start work" opens the work composer, whose
 * Refine mode (picked while a round is open) makes the next round from the kept screens' comments and leaves out the screens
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
	await openDoc(alex);
}, 180_000);
afterAll(() => e2e?.stop());

describe("prototype page", () => {
	test(
		"made from the composer, it opens as its own page with its round, Used in, its three actions and, per screen, comments and Kept / Not kept",
		journey("prototype-page-open", () => [alex], async () => {
			const composer = await openDock(alex);
			// The doc is not in the context by itself: "Add this doc" adds it.
			await alex.locator("[data-work-dock-add-doc]").click();
			await composer.locator("[data-composer-chip^='doc:']").waitFor(T);
			await startFrom(composer, "prototype", "Bulk select in the asset library");
			await alex.keyboard.press("Escape");
			// Listed under the board's Prototypes in the sidebar; its row opens its page.
			const tree = await navSection(alex, "prototypes");
			const row = tree.locator("[data-nav-doc][data-nav-kind='prototype']").first();
			await row.waitFor({ timeout: 60_000 });
			// Opened once its first round is in: a prototype page opened while the round is being made does not show it until
			// a reload (as on main; a follow-up).
			await until("the first round is made", () => row.locator("a[data-running]").count(), (n) => n === 0, 60_000);
			const id = (await row.getAttribute("data-nav-doc"))!;
			await row.locator("a").first().click();
			await alex.locator(`${PAGE}[data-prototype-page='${id}']`).waitFor(T);
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor({ timeout: 90_000 });
			protoUrl = alex.url();
			// The sidebar shows where the page is: this prototype is the open row, and no doc is.
			await until("the prototype is the open row", () => tree.locator(`[data-nav-doc='${id}']`).getAttribute("data-current"), (open) => open === "");
			expect(await alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc'][data-current]").count()).toBe(0);
			// No composer docked on the page: "Start work" opens the work composer, with Refine while the round is open.
			expect(await alex.locator(`${PAGE} [data-composer='start']`).count()).toBe(0);
			await alex.locator(`${PAGE} [data-start-work]`).waitFor(T);
			expect(await alex.locator("[data-round-switcher]").innerText()).toMatch(/Round \d+\s+of \d+/);
			// Where it stands, beside its name: nothing made from it yet (while the agent's turn ends, the round after is in the making).
			expect(await alex.locator(`${PAGE} [data-prototype-stage]`).first().getAttribute("data-prototype-stage")).toMatch(/^(In review|Making round \d+)$/);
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
		"your own open comment can be edited in place and deleted",
		journey("prototype-page-comment-edit", () => [alex], async () => {
			const popover = alex.locator("[data-screen-comments]");
			if (!(await popover.count())) await alex.locator(`${PAGE} [data-screen-comments-button]`).nth(1).click();
			await popover.waitFor(T);
			await popover.locator("[data-screen-comment-field]").fill("Sent by acident.");
			await alex.keyboard.press("Enter");
			const comment = popover.locator("[data-screen-comment]", { hasText: "Sent by acident." });
			await comment.waitFor(T);
			await comment.locator("[data-comment-edit]").click();
			await comment.locator("[data-comment-editing] textarea").fill("Sent by accident.");
			await alex.keyboard.press("Enter");
			const fixed = popover.locator("[data-screen-comment]", { hasText: "Sent by accident." });
			await fixed.waitFor(T);
			await until("the field is gone", () => fixed.locator("[data-comment-editing]").count(), (n) => n === 0);
			await fixed.locator("[data-comment-delete]").click();
			await until("the comment is gone", () => popover.locator("[data-screen-comment]", { hasText: "Sent by accident." }).count(), (n) => n === 0);
			await alex.reload();
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor(T);
			await alex.locator(`${PAGE} [data-screen-comments-button]`).nth(1).click();
			await alex.locator("[data-screen-comments] [data-screen-comment]", { hasText: "Make the bar sticky." }).waitFor(T);
			expect(await alex.locator("[data-screen-comments] [data-screen-comment]", { hasText: "Sent by accident." }).count()).toBe(0);
		}),
	);

	test(
		"on one screen shown large, zoomed in, a drag moves the picture and a click adds a numbered pin at that spot that is still there after a reload; the field under it comments on the whole screen",
		journey("prototype-page-pin", () => [alex], async () => {
			const screen = await alex.locator(`${PAGE} [data-screen-card]`).nth(1).getAttribute("data-screen-card");
			await alex.goto(`${protoUrl.split("?")[0]}?screen=${screen}`);
			const frame = alex.locator(`${PAGE} [data-zoom-frame]`);
			const picture = alex.locator("[data-screen-picture]");
			await picture.waitFor(T);
			await until("the picture is in", () => picture.boundingBox(), (b) => !!b && b.width > 0 && b.height > 0);
			// Over the picture the hint, under it the zoom controls and the field for the whole screen.
			expect(await alex.locator(`${PAGE} [data-screen-pin-hint]`).innerText()).toContain("Click anywhere on the screen");
			const bar = alex.locator(`${PAGE} [data-zoom-controls]`);
			expect(await bar.locator("[data-zoom-in]").count()).toBe(1);
			expect(await alex.locator(`${PAGE} [data-screen-comment-box] textarea`).count()).toBe(1);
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
			// On a phone the field is under the picture too.
			await alex.setViewportSize({ width: 390, height: 844 });
			try {
				await alex.locator("[data-board-phone-head]").waitFor(T);
				await alex.locator(`${PAGE} [data-screen-comment-box]`).waitFor(T);
				await keepShot(alex, "prototype-viewer-phone");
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
			await alex.locator(`${PAGE} [data-start-work]`).click();
			const composer = dock(alex);
			await composer.waitFor(T);
			// Refine is a mode here, and the one picked while the round is open and nothing is written.
			await composer.locator("[data-composer-mode='refine'][aria-checked='true']").waitFor(T);
			await composer.locator("[data-composer-text]").fill("Calmer overall.");
			expect(await composer.locator("[data-composer-submit]").innerText()).toMatch(/^Refine/);
			await composer.locator("[data-composer-submit]").click();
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
			await alex.locator("[data-sidebar='left'] [data-nav-doc]").filter({ hasText: "Main" }).first().locator("a").click();
			await alex.waitForSelector(DOC_READY, T);
			const embed = alex.locator(`${DOC_READY} [data-doc-embed='prototype']`);
			await embed.waitFor(T);
			expect(await embed.innerText()).toContain("follows the latest");
			expect(await embed.locator("[data-embed-note]").innerText()).toMatch(/Used whole: \d+ kept screens?/);
		}),
	);
	test(
		"Write spec opens the new-project dialog and makes a project that writes the spec",
		journey("prototype-page-write-spec", () => [alex], async () => {
			await alex.goto(protoUrl.split("?")[0]!);
			await alex.locator(`${PAGE} [data-screen-card]`).first().waitFor(T);
			await alex.locator(`${PAGE} button:has-text('Write spec')`).click();
			const create = alex.locator("[role='dialog'][aria-label='Write spec']");
			await create.waitFor(T);
			await create.getByRole("button", { name: "Write spec", exact: true }).click();
			await alex.waitForURL(/\/c\/[^/?]+$/, { timeout: 30_000 });
			const slug = new URL(alex.url()).pathname.split("/c/")[1]!;
			// Back on the prototype, the strip over its head says a project was made from it, and the breadcrumb goes through it.
			await alex.goto(protoUrl.split("?")[0]!);
			const strip = alex.locator(`${PAGE} [data-project-strip='in']`);
			await strip.waitFor({ timeout: 30_000 });
			expect(await alex.locator(`${PAGE} [data-prototype-stage]`).count()).toBe(0);
			expect(await alex.locator(`${PAGE} [data-prototype-bar] [data-crumb-project='${slug}']`).count()).toBe(1);
			await strip.getByRole("button", { name: "Open project" }).click();
			await alex.waitForURL(new RegExp(`/c/${slug}$`), { timeout: 30_000 });
		}),
	);
});
