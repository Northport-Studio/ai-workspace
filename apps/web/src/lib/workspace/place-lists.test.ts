// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NavDoc } from "@yard/shared/ui";
import { cutActive, needsYouRows } from "./place-lists.ts";

const row = (id: string, extra: Partial<NavDoc> = {}): NavDoc => ({ id, title: id, href: `#${id}`, icon: "layers", kind: "project", ...extra });

test("needsYouRows says what each row is and what it waits for, with a warn dot", () => {
	const [first] = needsYouRows([{ row: row("p1", { kind: "prototype", note: { label: "Needs input", tone: "warn" } }), kind: "Prototype", why: "waits for an answer" }]);
	expect(first!.detail).toBe("Prototype · waits for an answer");
	expect(first!.dot).toBe("warn");
	expect(first!.note).toBeUndefined();
});

describe("cutActive", () => {
	const entries = (n: number, current = -1) => Array.from({ length: n }, (_, at) => ({ id: `p${at}`, row: { current: at === current } }));
	const current = (entry: { row: { current: boolean } }) => entry.row.current;
	const ids = (cut: { shown: { id: string }[] }) => cut.shown.map((entry) => entry.id);

	test("lists eight or fewer whole, with no toggle", () => {
		for (const all of [false, true]) {
			const cut = cutActive(entries(8), all, current);
			expect(cut.shown).toHaveLength(8);
			expect(cut.toggle).toBeNull();
		}
		expect(cutActive([], false, current).toggle).toBeNull();
	});

	test.each([
		["folded, lists the first eight and says how many more there are", -1, false, ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"], "Show 3 more"],
		["folded, keeps the project on screen where it stands and counts it as listed", 9, false, ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p9"], "Show 2 more"],
		["unfolded, lists every one in order and offers Show less", 9, true, entries(11).map((entry) => entry.id), "Show less"],
	])("%s", (_: string, on: number, all: boolean, shown: string[], label: string) => {
		const cut = cutActive(entries(11, on), all, current);
		expect(ids(cut)).toEqual(shown);
		expect(cut.toggle).toEqual({ label, expanded: all });
	});
});
