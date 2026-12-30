import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makePrototype, seededProject, WIDE } from "./helpers.ts";

/**
 * A prototype's page in the Prototypes app (A44–A47): the project's list shows the `.yproto` bundle as a tile that opens
 * its player, with its round, the review's Comments / Rounds / Changes and Refine and Implement beside it. A comment at
 * a moment of the round is saved on the bundle and is still there after a reload; picked, it becomes an item (pins →
 * items) that the comment then names. Present shows the round full screen and Escape leaves it.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string };
let proto: { id: string; name: string };
const TITLE = "Bulk select flow";
const T = { timeout: 20_000 };
const PAGE = () => alex.locator(`[data-prototype-page='${proto.name}']`);

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	proto = await makePrototype(e2e, project.id, TITLE);
	alex = await e2e.open("alex", `/:org/${project.key}/prototypes`, WIDE);
}, 180_000);
afterAll(() => e2e?.stop());

describe("prototype page", () => {
	test(
		"the list shows the bundle as a tile; it opens its player with its round, the review and Refine / Implement",
		journey("prototype-page-open", () => [alex], async () => {
			const tile = alex.locator(`[data-prototypes-list] [data-prototype-row='${proto.name}']`);
			await tile.waitFor(T);
			expect(await tile.getAttribute("data-source")).toBe("bundle");
			expect(await tile.innerText()).toContain(TITLE);
			await tile.click();
			await alex.waitForURL(new RegExp(`/prototypes/${proto.name}$`), T);
			await PAGE().locator("[data-proto-player]").waitFor(T);
			await PAGE().locator("[data-proto-comments]").waitFor(T);
			await PAGE().locator("[data-proto-agent] [data-proto-refine]").waitFor(T);
			await PAGE().locator("[data-proto-agent] [data-proto-implement]").waitFor(T);
			// The Rounds tab lists its one round.
			await PAGE().getByRole("tablist", { name: "Review" }).getByRole("tab", { name: /^Rounds/ }).click();
			await PAGE().locator("[data-proto-rounds] [data-proto-round]").first().waitFor(T);
			await PAGE().getByRole("tablist", { name: "Review" }).getByRole("tab", { name: /^Comments/ }).click();
			await keepShot(alex, "prototype-page");
		}),
		90_000,
	);

	test(
		"a comment at a moment is saved on the bundle, kept after a reload, and picked it becomes an item",
		journey("prototype-page-comment", () => [alex], async () => {
			const composer = PAGE().locator("[data-proto-composer]");
			await composer.waitFor(T);
			await composer.locator("textarea").fill("The header needs the count");
			await composer.locator("[data-proto-comment]").click();
			const note = PAGE().locator("[data-proto-note]", { hasText: "The header needs the count" });
			await note.waitFor(T);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await note.waitFor(T);

			// Pins → items: picked, Make item makes one, and the comment names it.
			await note.getByRole("checkbox").first().click();
			await PAGE().locator("[data-proto-make-items]").click();
			const made = note.locator(`a[href*='/items/${project.key}-']`);
			await made.waitFor(T);
			const key = (await made.innerText()).trim();
			const item = await until("the item made from the comment", () => e2e.api<{ item: { item: { title: string } } }>("alex", `/v1/orgs/${e2e.seeded.org.id}/items/${key}`), (r) => !!r.item?.item, 20_000);
			expect(item.item.item.title.length).toBeGreaterThan(0);
		}),
		90_000,
	);

	test(
		"Present shows the round full screen and Escape leaves it",
		journey("prototype-page-present", () => [alex], async () => {
			await gotoScope(e2e, alex, project.key, `/prototypes/${proto.name}`);
			await PAGE().locator("[data-proto-present-open]").click();
			const present = alex.locator("[data-proto-present]");
			await present.waitFor(T);
			await alex.keyboard.press("Escape");
			await present.waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test("the prototype page journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
