import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { dock, journey, navSection, openDoc, openDock } from "./helpers.ts";

/**
 * Starting a project from anywhere: ⌘J opens Home's start box in a dialog over the page, with what is on screen in its
 * context, and the one draft
 * stays while the person moves around the workspace: what was written is there when they come back, and starting makes
 * a project that opens in a tab of its own.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const chips = () => dock(alex).locator("[data-composer-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-composer-chip")!));

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

describe("starting a project", () => {
	test(
		"⌘J on a doc opens the start box over the doc, with the doc in its context",
		journey("start-from-doc", () => [alex], async () => {
			await openDoc(alex);
			const at = new URL(alex.url()).pathname;
			const composer = await openDock(alex);
			await alex.locator("[data-start-dialog]").waitFor(T);
			expect(new URL(alex.url()).pathname).toBe(at);
			await until("the doc is in the context", chips, (now) => now.some((id) => id.startsWith("doc:")));
			// Home's box says what it starts as.
			expect(await composer.locator("[data-composer-modes]").count()).toBe(1);
		}),
	);

	test(
		"the draft stays while the person moves around",
		journey("draft-stays", () => [alex], async () => {
			await dock(alex).locator("[data-composer-text]").fill("Keep me while I look around");
			// Closing the dialog keeps the draft.
			await alex.keyboard.press("Escape");
			await alex.locator("[data-start-dialog]").waitFor({ state: "detached", ...T });
			await navSection(alex, "docs");
			await openDoc(alex);
			await openDock(alex);
			expect(await dock(alex).locator("[data-composer-text]").inputValue()).toBe("Keep me while I look around");
		}),
	);

	test(
		"starting makes a project, listed in the sidebar and opened in a tab",
		journey("start-project", () => [alex], async () => {
			await dock(alex).locator("[data-composer-text]").fill("Fix the thing");
			await dock(alex).locator("[data-composer-submit]").click();
			await until("its page opens", () => new URL(alex.url()).pathname, (path) => path.includes("/c/"), 30_000);
			const slug = new URL(alex.url()).pathname.split("/c/")[1]!;
			await alex.locator(`[data-tab-strip] [data-tab='project:${slug}'][data-tab-active]`).waitFor(T);
			const list = await navSection(alex, "projects");
			await list.locator("[data-nav-doc][data-current]").first().waitFor(T);
		}),
		90_000,
	);
});

test("starting a project logged no errors", () => {
	expect(e2e.errors).toEqual([]);
});
