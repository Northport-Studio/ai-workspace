import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, WIDE } from "./helpers.ts";

/**
 * The Mods page: it lists the mods built into Yard (Calendar among them; Docs and Prototypes are apps now). "Make a mod with AI" takes what the mod should do
 * and opens Make a mod with it filled in, where the agent can work in the mod editor or as a project. A mod's panel
 * offers "Change it with AI" and "Copy as a new mod": the copy is made from the mod's files under a name of its own,
 * waits as a draft under "Being made", and its editor opens.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const mods = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/mods`;
const dialog = () => alex.locator("[data-make-mod]");
const submit = () => alex.locator("[data-make-mod-submit]");

/** Picks a mod's row on the Mods page, showing every built-in mod first if it is under "more built in". */
async function pick(id: string) {
	const more = alex.locator("[data-mods-more]");
	if (await more.count()) await more.click();
	await alex.locator(`[data-mod-select='${id}']`).click();
	await alex.locator("[data-mods-panel]").waitFor(T);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace/mods", WIDE);
	await alex.locator("[data-view='mods'] [data-mods-builtin]").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

describe("Mods", () => {
	test(
		"the page lists the mods built into Yard; Make a mod with AI fills in Make a mod, which can work as a project",
		journey("mods-make", () => [alex], async () => {
			const more = alex.locator("[data-mods-more]");
			if (await more.count()) await more.click();
			// Docs and Prototypes folded into apps of their own (A36, A46): they are under "Part of Yard now", not listed here.
			for (const id of ["calendar", "composer", "sidebar"]) await alex.locator(`[data-mod-row='${id}']`).waitFor(T);

			const ask = alex.locator("[data-view='mods'] [data-ask-mod-ai]").first();
			await ask.locator("textarea").fill("A checklist before every release");
			await keepShot(alex, "mods-ask");
			await ask.locator("[data-ask-mod-chat]").click();
			await dialog().waitFor(T);
			expect(await dialog().locator("textarea").inputValue()).toBe("A checklist before every release");
			await dialog().getByLabel("Name").fill("Release checklist");
			await until("the button says Make the mod", () => submit().innerText(), (t) => t.trim() === "Make the mod");
			await dialog().locator("[data-make-mod-how]").getByText("As a project").click();
			await until("the button says Start the project", () => submit().innerText(), (t) => t.trim() === "Start the project");
			await keepShot(alex, "mods-make-how");
			await alex.getByRole("button", { name: "Cancel" }).click();
			await dialog().waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"a mod's panel changes it with AI, or copies it as a new mod of its own that opens in the editor",
		journey("mods-copy", () => [alex], async () => {
			await pick("calendar");
			const panel = alex.locator("[data-mods-panel]");
			await panel.locator("[data-ask-mod-ai]").waitFor(T);
			await keepShot(alex, "mods-panel");

			await panel.locator("[data-mod-panel-copy]").click();
			await dialog().waitFor(T);
			const name = dialog().getByLabel("Name");
			await name.fill("Calendar");
			await until("a copy needs a name of its own", () => submit().isDisabled(), (off) => off);
			await name.fill("Team calendar");
			await until("the button says Make the copy", () => submit().innerText(), (t) => t.trim() === "Make the copy");
			await submit().click();
			await alex.waitForURL(/\/mods\/team-calendar\/edit/, T);

			await alex.goto(mods(), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-mod-pending='team-calendar']").waitFor(T);
		}),
		60_000,
	);

	test(
		"the Prototypes mod's page opens, not a missing mod nor an error (the Docs page is e2e/docs.test.ts)",
		journey("mods-prototypes-page", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/prototypes`, { waitUntil: "domcontentloaded" });
			// The old address leads to the Prototypes app of the project (A46).
			await alex.waitForURL((url) => !url.pathname.includes("/w/"), T);
			await alex.getByRole("heading", { name: "Prototypes" }).first().waitFor(T);
			expect(await alex.getByText('No mod "prototypes"').count()).toBe(0);
			expect(await alex.locator("[data-error-page]").count()).toBe(0);
			expect(await alex.getByRole("heading", { name: /not found|404/i }).count()).toBe(0);
			await keepShot(alex, "mods-prototypes-page");
		}),
		60_000,
	);
});
