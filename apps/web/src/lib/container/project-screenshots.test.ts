// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { comparePair, projectScreenshots, screenshotSets, setShots } from "./project-screenshots.ts";

describe("projectScreenshots", () => {
	test("the pictures of .yard/screenshots/ come first, then those of uploads/, newest name first", () => {
		const paths = ["spec.md", "uploads/notes.pdf", "uploads/before.png", ".yard/screenshots/screenshot-20261018-101500.png", ".yard/report.md", ".yard/screenshots/screenshot-20261018-120000.png", "uploads/after.webp", "atlas/docs/logo.png", ".yard/attachments/x.png"];
		expect(projectScreenshots(paths)).toEqual([".yard/screenshots/screenshot-20261018-120000.png", ".yard/screenshots/screenshot-20261018-101500.png", "uploads/before.png", "uploads/after.webp"]);
	});

	test("none without pictures", () => {
		expect(projectScreenshots(["spec.md", ".yard/report.md"])).toEqual([]);
	});
});

describe("screenshotSets", () => {
	const sets = (paths: string[]) => screenshotSets(projectScreenshots(paths));
	const summary = (paths: string[]) => sets(paths).map((set) => ({ title: set.title, before: set.before.map((s) => s.path), after: set.after.map((s) => s.path) }));

	test("a before and an after of one subject are one set; today counts as before", () => {
		expect(summary([".yard/screenshots/bulk-bar-after.png", ".yard/screenshots/bulk-bar-before.png", ".yard/screenshots/today.png", ".yard/screenshots/after.png"])).toEqual([
			{ title: "Bulk bar", before: [".yard/screenshots/bulk-bar-before.png"], after: [".yard/screenshots/bulk-bar-after.png"] },
			{ title: "Page", before: [".yard/screenshots/today.png"], after: [".yard/screenshots/after.png"] },
		]);
	});

	test("versions of one subject stack newest first, from v2, round-3, a round folder or a date", () => {
		const [set] = sets([".yard/screenshots/billing.png", ".yard/screenshots/billing-v2.png", ".yard/screenshots/round-3/billing.png", ".yard/screenshots/billing-20261018-101500.png"]);
		expect(set!.title).toBe("Billing");
		expect(set!.after.map((s) => s.path)).toEqual([".yard/screenshots/billing-20261018-101500.png", ".yard/screenshots/round-3/billing.png", ".yard/screenshots/billing-v2.png", ".yard/screenshots/billing.png"]);
		expect(set!.after.map((s) => s.label)).toEqual(["18 Oct, 10:15", "v3", "v2", "v1"]);
		expect(comparePair(set!)!.map((s) => s.path)).toEqual([".yard/screenshots/round-3/billing.png", ".yard/screenshots/billing-20261018-101500.png"]);
	});

	test("before and after keep their versions, and the pair compares the latest of each", () => {
		const [set] = sets([".yard/screenshots/nav-before.png", ".yard/screenshots/nav-after.png", ".yard/screenshots/nav-after-v2.png"]);
		expect(set!.after.map((s) => s.label)).toEqual(["After · v2", "After · v1"]);
		expect(set!.before.map((s) => s.label)).toEqual(["Before"]);
		expect(comparePair(set!)!.map((s) => s.path)).toEqual([".yard/screenshots/nav-before.png", ".yard/screenshots/nav-after-v2.png"]);
		expect(setShots(set!).map((s) => s.path)).toEqual([".yard/screenshots/nav-after-v2.png", ".yard/screenshots/nav-after.png", ".yard/screenshots/nav-before.png"]);
	});

	test("a phone picture is a subject of its own, and a folder groups by its name", () => {
		expect(sets([".yard/screenshots/billing/invoices-before.png", ".yard/screenshots/billing/invoices-after.png", ".yard/screenshots/bulk-bar-phone.png", ".yard/screenshots/bulk-bar.png"]).map((s) => s.title)).toEqual(["Billing / Invoices", "Bulk bar", "Bulk bar phone"]);
	});

	test("quick screenshots with only a time stay apart, newest first, after the named ones", () => {
		const titles = sets([".yard/screenshots/screenshot-20261018-101500.png", ".yard/screenshots/screenshot-20261019-090000.png", ".yard/screenshots/home.png"]).map((s) => [s.title, s.after.length]);
		expect(titles).toEqual([["Home", 1], ["Screenshot 19 Oct, 09:00", 1], ["Screenshot 18 Oct, 10:15", 1]]);
	});

	test("attached pictures come after the agent's, and a single one has nothing to compare", () => {
		const out = sets(["uploads/mock-before.png", "uploads/mock-after.png", ".yard/screenshots/x.png"]);
		expect(out.map((s) => [s.title, s.attached])).toEqual([["X", false], ["Mock", true]]);
		expect(comparePair(out[0]!)).toBeNull();
		expect(out[0]!.after[0]!.label).toBe("X");
	});
});
