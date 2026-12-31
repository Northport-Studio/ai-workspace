// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { capabilityOf, madeByText, slugOf, testCounts, testsLabel } from "./built.ts";

const tests = (state: "passing" | "failing" | "flaky" | "writing" | "untested", total: number, passed: number, flaky = 0) => ({ state, total, passed, flaky, testedAt: null });

describe("built integrations", () => {
	test("slugOf", () => {
		expect(slugOf("Shop orders!")).toBe("shop-orders");
	});

	test("the Tests column", () => {
		expect(testsLabel({ buildState: "idle", tests: tests("passing", 8, 8) } as never)).toEqual({ text: "8 of 8", tone: "ok" });
		expect(testsLabel({ buildState: "building", tests: tests("passing", 8, 8) } as never)).toEqual({ text: "writing", tone: "muted" });
	});

	test("the capability line names the login and the secrets", () => {
		expect(capabilityOf({ loginId: "lgn_a", secrets: ["A", "B", "C"] }, () => "admin.shopify.com")).toBe("signs in to admin.shopify.com · A, B +1");
		expect(capabilityOf({ loginId: null, secrets: [] }, () => null)).toBe("no login or secrets");
	});

	test("made by, and the test bar's counts", () => {
		expect(madeByText({ createdBy: null, createdAt: "2026-11-12T10:00:00Z" }, () => null)).toMatch(/^An agent · /);
		expect(madeByText({ createdBy: "u1", createdAt: "2026-11-12T10:00:00Z" }, () => "Mia")).toMatch(/^Mia · /);
		expect(testCounts({ tests: tests("flaky", 6, 3, 2) })).toEqual({ passed: 3, failed: 1, skipped: 2 });
	});
});
