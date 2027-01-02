import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makePrototype, seededProject, WIDE } from "./helpers.ts";

/**
 * A prototype's page in the Prototypes app (A44–A47): the project's list shows the `.yproto` bundle as a card that opens
 * its viewer. An item of the round clicked is the one on the stage and stays it, the arrow keys go through them, and the
 * address brings a reload back to it. In Comment mode a drag marks an area whose comment is saved on the bundle and is
 * at the same place after a reload; Make item makes an item of it, which the comment then names.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string };
let proto: { id: string; name: string };
const TITLE = "Bulk select flow";
const T = { timeout: 20_000 };
const PAGE = () => alex.locator(`[data-prototype-page='${proto.name}']`);
const item = (id: string) => PAGE().locator(`[data-proto-item='${id}']`);
/** The screen `id` is the one drawn on the stage. */
const drawn = (id: string) => PAGE().locator(`[data-proto-stage='${id}'] [data-proto-picture]`);

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	proto = await makePrototype(e2e, project.id, TITLE);
	alex = await e2e.open("alex", `/:org/${project.key}/prototypes`, WIDE);
}, 180_000);
afterAll(() => e2e?.stop());

describe("prototype page", () => {
	test(
		"the list shows the bundle as a card; it opens its viewer with the review and Refine / Implement beside it",
		journey("prototype-page-open", () => [alex], async () => {
			const card = alex.locator(`[data-prototypes-list] [data-prototype-row='${proto.name}']`);
			await card.waitFor(T);
			expect(await card.innerText()).toContain(TITLE);
			await card.click();
			await alex.waitForURL(new RegExp(`/prototypes/${proto.name}$`), T);
			await drawn("home").waitFor(T);
			await PAGE().locator("[data-proto-comments]").waitFor(T);
			await PAGE().locator("[data-proto-agent] [data-proto-refine]").waitFor(T);
			await PAGE().locator("[data-proto-agent] [data-proto-implement]").waitFor(T);
			// The viewer has the room beside the rail; All prototypes goes back to the list, where the sidebar is again.
			await alex.locator(".p-sidebar").waitFor({ state: "detached", ...T });
			await alex.locator("[data-object-back]").click();
			await card.waitFor(T);
			await alex.locator(".p-sidebar").waitFor(T);
			await card.click();
			await drawn("home").waitFor(T);
			await keepShot(alex, "prototype-page");
		}),
		90_000,
	);

	test(
		"an item clicked is shown and stays; the arrows go through them; a reload comes back to it",
		journey("prototype-page-items", () => [alex], async () => {
			await item("settings").click();
			await drawn("settings").waitFor(T);
			await alex.waitForURL(/screen=settings/, T);
			expect(await item("settings").getAttribute("aria-current")).toBe("true");
			await alex.keyboard.press("ArrowLeft");
			await drawn("home").waitFor(T);
			await alex.keyboard.press("ArrowRight");
			await drawn("settings").waitFor(T);
			await alex.waitForURL(/screen=settings/, T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await drawn("settings").waitFor(T);
		}),
		90_000,
	);

	test(
		"an area dragged in Comment mode takes a comment, kept at its place after a reload, and Make item makes one",
		journey("prototype-page-comment", () => [alex], async () => {
			await alex.keyboard.press("c");
			await PAGE().locator("[data-proto-stage][data-commenting]").waitFor(T);
			const box = (await PAGE().locator("[data-proto-picture]").boundingBox())!;
			await alex.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
			await alex.mouse.down();
			await alex.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 6 });
			await alex.mouse.up();
			const composer = PAGE().locator("[data-proto-stage] textarea");
			await composer.fill("The header needs the count");
			await composer.press("Control+Enter");
			const note = PAGE().locator("[data-proto-note]", { hasText: "The header needs the count" });
			await note.waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await note.waitFor(T);
			const area = PAGE().locator("[data-proto-area]");
			await area.waitFor(T);
			const [now, at] = [(await PAGE().locator("[data-proto-picture]").boundingBox())!, (await area.boundingBox())!];
			expect((at.x - now.x) / now.width).toBeCloseTo(0.2, 1);
			expect(at.width / now.width).toBeCloseTo(0.4, 1);

			await note.locator("[data-proto-make-item]").click();
			const made = note.locator(`a[href*='/items/${project.key}-']`);
			await made.waitFor(T);
			const key = (await made.innerText()).trim();
			const got = await until("the item made from the comment", () => e2e.api<{ item: { item: { title: string } } }>("alex", `/v1/orgs/${e2e.seeded.org.id}/items/${key}`), (r) => !!r.item?.item, 20_000);
			expect(got.item.item.title.length).toBeGreaterThan(0);
		}),
		90_000,
	);

	test(
		"a link to a screen opens there",
		journey("prototype-page-link", () => [alex], async () => {
			await gotoScope(e2e, alex, project.key, `/prototypes/${proto.name}?round=1&screen=settings`);
			await drawn("settings").waitFor(T);
		}),
		60_000,
	);

	test("the prototype page journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
