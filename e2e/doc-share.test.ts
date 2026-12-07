import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, libraryOf, openDoc, recentRows, setRole } from "./helpers.ts";

/**
 * Sharing a doc with people outside the organization (docs/public/features/sharing-and-roles.md → Share a doc outside
 * the organization): an editor turns on "Anyone with the link can view" from the doc's ⋯ menu and copies the link; a
 * browser with no Yard account (and no JavaScript) reads the doc there; a workspace viewer gets no Share…; and once
 * the editor stops sharing, the link says it is not valid any more.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const dialog = (page: Page) => page.locator("[data-dialog='doc-share']");
const openShare = async (page: Page) => {
	await page.locator("[data-doc-share] button").click();
	await dialog(page).waitFor(T);
};
const shareSwitch = (page: Page) => dialog(page).locator("[data-doc-share-switch] button[role='switch']");
const closeShare = async (page: Page) => {
	await dialog(page).getByRole("button", { name: "Done" }).click();
	await dialog(page).waitFor({ state: "detached", ...T });
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await openDoc(alex, "Main");
	// In Recents, so the doc has a row in the sidebar (which lists recents and projects, not every doc).
	const main = (await libraryOf(e2e)).docs.find((doc) => doc.title === "Main")!;
	await recentRows(e2e, alex, [{ kind: "doc", id: main.id, label: main.title }]);
	await alex.waitForSelector("[data-doc-page] [data-doc-body] .paper-doc", T);
}, 180_000);
afterAll(() => e2e?.stop());

describe("sharing a doc outside the organization", () => {
	test(
		"an editor shares a doc, someone without an account reads it, and the link ends when sharing stops",
		journey("doc-share", () => [alex], async () => {
			await openShare(alex);
			expect(await shareSwitch(alex).getAttribute("aria-checked")).toBe("false");
			await keepShot(alex, "doc-share-off");
			await shareSwitch(alex).click();
			const field = dialog(alex).locator("[data-doc-share-url]");
			await field.waitFor(T);
			const url = (await field.innerText()).trim();
			expect(url).toMatch(/\/d\/[A-Za-z0-9_-]{43}$/);
			// Turning it on copies the link; Copy link copies it again.
			expect(await alex.evaluate(() => navigator.clipboard.readText())).toBe(url);
			await dialog(alex).getByRole("button", { name: "Copy link" }).click();
			expect(await alex.evaluate(() => navigator.clipboard.readText())).toBe(url);
			await keepShot(alex, "doc-share-on");
			await closeShare(alex);

			// The doc says it is shared, in its header and on its row.
			await alex.locator("[data-doc-public-chip]").waitFor(T);
			await alex.locator("[data-sidebar='left'] [data-nav-kind-section='recent'] [data-nav-mark='globe']").first().waitFor(T);
			await keepShot(alex, "doc-share-chip");
			// Opening the dialog again shows the same link.
			await openShare(alex);
			expect((await dialog(alex).locator("[data-doc-share-url]").innerText()).trim()).toBe(url);
			await closeShare(alex);

			// A browser with no session and no JavaScript reads the doc.
			const outside = await e2e.browser.newContext({ javaScriptEnabled: false });
			const reader = await outside.newPage();
			const res = await reader.goto(url);
			expect(res?.status()).toBe(200);
			expect(await reader.locator("h1.title").innerText()).toBe("Main");
			expect(await reader.locator("article.doc").count()).toBe(1);
			expect(await reader.locator("text=View only").count()).toBeGreaterThan(0);
			expect(await reader.locator("form, input, textarea, [contenteditable]").count()).toBe(0);

			// A workspace viewer has no Share….
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", alex.url().replace(/^https?:\/\/[^/]+/, ""), { width: 1440, height: 900 }, { docs: true });
			await hannah.waitForSelector("[data-doc-page] [data-doc-body] .paper-doc", T);
			await hannah.locator("[data-doc-bar] button[aria-label='More doc actions']").click();
			await hannah.getByRole("menuitem", { name: "Export as Markdown" }).waitFor(T);
			expect(await hannah.locator("[data-doc-share]").count()).toBe(0);
			await hannah.context().close();

			// Stopping the link: the page says it is not valid any more.
			await openShare(alex);
			await shareSwitch(alex).click();
			await dialog(alex).locator("[data-doc-share-url]").waitFor({ state: "detached", ...T });
			await closeShare(alex);
			await alex.locator("[data-doc-public-chip]").waitFor({ state: "detached", ...T });
			const gone = await reader.goto(url);
			expect(gone?.status()).toBe(404);
			expect(await reader.locator("h1").innerText()).toBe("This link isn't valid any more");
			await outside.close();
		}),
		120_000,
	);

	test(
		"an admin turns public links off for the organization: live links end, and Share… says links are off",
		journey("doc-share-org-switch", () => [alex], async () => {
			await openShare(alex);
			await shareSwitch(alex).click();
			const url = (await dialog(alex).locator("[data-doc-share-url]").innerText()).trim();
			await closeShare(alex);
			const docUrl = alex.url();

			const settings = await e2e.open("alex", "/:org/settings/members", { width: 1440, height: 900 });
			const panel = settings.locator("[data-public-doc-links]");
			await panel.waitFor(T);
			await panel.scrollIntoViewIfNeeded();
			await keepShot(settings, "doc-share-org-setting");
			await panel.getByRole("switch").click();
			const confirm = settings.getByRole("dialog", { name: "Turn off public links to docs?" });
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("The doc shared with a public link stops being readable outside");
			await confirm.getByRole("button", { name: "Turn off" }).click();
			await confirm.waitFor({ state: "detached", ...T });
			expect(await panel.getByRole("switch").getAttribute("aria-checked")).toBe("false");
			const res = await fetch(url);
			expect(res.status).toBe(404);

			await alex.goto(docUrl);
			await alex.waitForSelector("[data-doc-page] [data-doc-body] .paper-doc", T);
			await openShare(alex);
			await dialog(alex).locator("[data-doc-share-off]").waitFor(T);
			expect(await shareSwitch(alex).isDisabled()).toBe(true);
			await closeShare(alex);

			// On again for whoever runs next; the old link stays ended.
			await panel.getByRole("switch").click();
			await settings.waitForFunction(() => document.querySelector("[data-public-doc-links] [role='switch']")?.getAttribute("aria-checked") === "true", null, T);
			expect((await fetch(url)).status).toBe(404);
			await settings.context().close();
		}),
		120_000,
	);
});
