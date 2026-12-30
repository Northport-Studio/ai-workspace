import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, WIDE } from "./helpers.ts";

/**
 * The org's repositories (Settings → Repos): the two the seed connects are listed, the old Repositories addresses
 * land there, and adding one is offered.
 */
let e2e: E2E;
let alex: Page | undefined;

const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);
afterAll(() => e2e?.stop());

const repos = (page: Page) => page.locator("[data-page='settings'] [data-org-section='repos']");

describe("repos", () => {
	test(
		"the connected repositories are listed, with a way to add one",
		journey("repos", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/settings/repos", WIDE);
			const list = repos(alex).locator("[data-repo-list]");
			await list.waitFor(T);
			const slugs = () => list.locator("[data-repo]").evaluateAll((els) => els.map((el) => el.getAttribute("data-repo")));
			await until("the seeded repositories", slugs, (s) => s.includes("atlas") && s.includes("design-system"));
			expect(await repos(alex).getByRole("heading", { name: "Add a repository" }).count()).toBe(1);
		}),
		90_000,
	);

	test("Repos logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
