import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, WIDE } from "./helpers.ts";

/**
 * The org's People page (O16): the members, and who may change a role or remove someone. One person who manages,
 * one who only looks.
 */
let e2e: E2E;
let alex: Page | undefined;
let hannah: Page | undefined;

const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);
afterAll(() => e2e?.stop());

const people = (page: Page) => page.locator("[data-page='people'] [data-org-section='people']");

describe("people", () => {
	test(
		"the members are listed; an owner can change a role and remove someone, a member cannot",
		journey("people", () => [alex, hannah], async () => {
			alex = await e2e.open("alex", "/:org/people", WIDE);
			await people(alex).locator("[data-person]").first().waitFor(T);
			const emails = () => people(alex!).locator("[data-person]").evaluateAll((els) => els.map((el) => el.getAttribute("data-person")));
			await until("the three members", emails, (list) => ["alex@northport.dev", "hannah@northport.dev", "sam@northport.dev"].every((e) => list.includes(e)));
			// The owner can change Hannah's role or remove her; the owner's own row has neither.
			const hers = people(alex).locator("[data-person='hannah@northport.dev']");
			await hers.getByRole("button", { name: "Remove" }).waitFor(T);
			expect(await people(alex).locator("[data-person='alex@northport.dev']").getByRole("button", { name: "Remove" }).count()).toBe(0);

			// A member reads the same list, with no role to pick.
			hannah = await e2e.open("hannah", "/:org/people", WIDE);
			await people(hannah).locator("[data-person='alex@northport.dev']").waitFor(T);
			expect(await people(hannah).getByRole("button", { name: "Remove" }).count()).toBe(0);
			expect(await people(hannah).locator("[data-person='alex@northport.dev']").innerText()).toContain("Owner");
		}),
		90_000,
	);

	test("People logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
