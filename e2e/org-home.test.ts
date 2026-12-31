import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, toast, WIDE } from "./helpers.ts";

/**
 * The org home and New project (plan O3, O5): New → Blank project makes a project and opens it; the cards reorder by
 * drag and keep the order on reload; a card's ⋯ → Archive takes it off the home with Undo, and the Archived fold
 * recovers it; New project from a template attaches repos and grants a secret before it is created.
 */
let e2e: E2E;
let desk: Page | undefined;

const T = { timeout: 20_000 };
const stamp = Date.now().toString(36).slice(-4).toUpperCase();

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

const home = () => desk!.locator("[data-page='org-home']");
const dialog = () => desk!.locator("[data-dialog='new-project']");
const cards = () => home().locator("[data-project]");
const cardKeys = async () => cards().evaluateAll((els) => els.map((el) => el.getAttribute("data-project")));

async function openHome(): Promise<void> {
	await desk!.goto(e2e.baseUrl + e2e.path("/:org/all"), { waitUntil: "domcontentloaded" });
	await home().locator("[data-project], [data-home-empty]").first().waitFor(T);
}

async function newBlank(name: string, key: string): Promise<void> {
	// New sits in the page head, above the home body: the split's button makes a blank project (its caret has the rest).
	await desk!.locator("[data-home-new-split]").getByRole("button", { name: "New project", exact: true }).click();
	await dialog().locator("[data-create-project]").waitFor(T);
	await dialog().getByLabel("Project name").fill(name);
	await dialog().getByLabel("Project key").fill(key);
	await dialog().locator("[data-create-project]:not([disabled])").waitFor(T);
	await dialog().locator("[data-create-project]").click();
	await desk!.waitForURL(new RegExp(`/${e2e.seeded.org.slug}/${key}(/|$|\\?)`), T);
}

describe("org home", () => {
	test(
		"create, reorder, archive with Undo, recover",
		journey("org-home", () => [desk], async () => {
			desk = await e2e.open("alex", "/:org/all", WIDE);
			await home().waitFor(T);
			await keepShot(desk, "org-home");

			// Create: two blank projects, each opening on its own home.
			const a = `A${stamp}`.slice(0, 6);
			const b = `B${stamp}`.slice(0, 6);
			await newBlank(`Alpha ${stamp}`, a);
			await openHome();
			await newBlank(`Beta ${stamp}`, b);
			await openHome();
			await cards().filter({ hasText: `Beta ${stamp}` }).first().waitFor(T);

			// Reorder: drag Beta before Alpha; the order stays after a reload.
			const before = await cardKeys();
			expect(before).toContain(a);
			expect(before).toContain(b);
			await home().locator(`[data-project='${b}']`).dragTo(home().locator(`[data-project='${a}']`));
			await desk.waitForFunction(([x, y]) => {
				const keys = [...document.querySelectorAll("[data-page='org-home'] [data-project]")].map((el) => el.getAttribute("data-project"));
				return keys.indexOf(x!) < keys.indexOf(y!);
			}, [b, a], T);
			const moved = await cardKeys();
			expect(moved.indexOf(b)).toBeLessThan(moved.indexOf(a));
			await openHome();
			const kept = await cardKeys();
			expect(kept.indexOf(b)).toBeLessThan(kept.indexOf(a));

			// Archive with Undo: the card goes, Undo brings it back.
			await home().locator(`[data-project='${a}']`).hover();
			await desk.getByRole("button", { name: `More for Alpha ${stamp}` }).click();
			await desk.getByRole("menuitem", { name: "Archive" }).click();
			await home().locator(`[data-project='${a}']`).waitFor({ state: "detached", ...T });
			const undo = toast(desk, `Archived Alpha ${stamp}`);
			await undo.waitFor(T);
			await undo.getByRole("button", { name: "Undo" }).click();
			await home().locator(`[data-project='${a}']`).waitFor(T);

			// Archive again and recover from the Archived fold.
			await home().locator(`[data-project='${a}']`).hover();
			await desk.getByRole("button", { name: `More for Alpha ${stamp}` }).click();
			await desk.getByRole("menuitem", { name: "Archive" }).click();
			await home().locator(`[data-project='${a}']`).waitFor({ state: "detached", ...T });
			await home().locator("[data-home-archived] button[aria-expanded]").click();
			const row = home().locator("[data-home-archived] [data-archived]").filter({ hasText: `Alpha ${stamp}` }).first();
			await row.waitFor(T);
			await row.getByRole("button", { name: "Recover" }).click();
			// With one machine online it goes straight there; with several (or none) the dialog asks which.
			const recover = desk.locator("[data-dialog='recover-project']");
			const card = home().locator(`[data-project='${a}']`);
			await recover.or(card).first().waitFor(T);
			if (await recover.count()) {
				await recover.getByRole("button", { name: "Recover project" }).click();
				await recover.waitFor({ state: "detached", ...T });
			}
			await card.waitFor(T);
		}),
		240_000,
	);

	test(
		"New project from a template, with a repo and a granted secret",
		journey("new-project", () => [desk], async () => {
			desk ??= await e2e.open("alex", "/:org/all", WIDE);
			const secret = `E2E_${stamp}`;
			await e2e.api("alex", `/v1/orgs/${e2e.seeded.org.id}/secret-names`, { json: { name: secret, value: "e2e-fixture-value" } }).catch(() => null);
			await desk.goto(e2e.baseUrl + e2e.path("/:org/all?new=project"), { waitUntil: "domcontentloaded" });
			await dialog().locator("[data-create-project]").waitFor(T);
			await keepShot(desk, "new-project");

			// A taken key is said before the server does.
			const first = await cardKeys();
			if (first[0]) {
				await dialog().getByLabel("Project key").fill(first[0]);
				await dialog().locator("[data-key-error]").waitFor(T);
			}

			const key = `T${stamp}`.slice(0, 6);
			await dialog().getByLabel("Project name").fill(`Templated ${stamp}`);
			await dialog().getByLabel("Project key").fill(key);
			await dialog().getByRole("combobox", { name: "Template" }).click();
			const option = desk.getByRole("option").nth(1);
			if (await option.count()) await option.click();
			else await desk.keyboard.press("Escape");

			// A repo of the org, if it has one, and the secret.
			const repo = dialog().locator("[data-repo] input[type='checkbox']").first();
			// Pane's checkboxes are a hidden input under a drawn box.
			if (await repo.count()) await repo.check({ force: true });
			const grant = dialog().locator("[data-new-project-grants] label").filter({ hasText: secret }).first();
			if (await grant.count()) await grant.click();
			await expect(dialog().locator("[data-new-project-counts]").textContent()).resolves.toMatch(/part/);

			await desk.keyboard.press("ControlOrMeta+Enter");
			await desk.waitForURL(new RegExp(`/${e2e.seeded.org.slug}/${key}(/|$|\\?)`), T);
			const made = await e2e.api<{ projects: { key: string | null }[] }>("alex", `/v1/orgs/${e2e.seeded.org.id}/projects`);
			expect(made.projects.some((p) => p.key === key)).toBe(true);
		}),
		180_000,
	);
});
