// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` runs this file.
import { expect, test } from "bun:test";
import { kindNote, leftAs, pickUpRows, unfinished } from "./home-rows.ts";

const doc = { kind: "doc", id: "limits", label: "Limits" } as const;
const row = (tab: { key: string; ref: { kind: string; id: string }; label: string; href: string }) => ({ key: `tab:${tab.key}`, ref: tab.ref as never, label: tab.label, href: tab.href });

test("unfinished tabs come first, saying how they were left; then what was opened; each thing once", () => {
	const rows = pickUpRows(
		[
			{ key: "project:uploads", ref: { kind: "project", id: "uploads" }, label: "Uploads", href: "/c/uploads" },
			{ key: "doc:limits", ref: doc, label: "Limits", href: "/docs/limits", selected: "What we know" },
			{ key: "settings", label: "Settings", href: "/settings", draft: "half" },
		],
		[
			{ key: "doc:limits", ref: doc, label: "Limits", href: "/docs/limits", when: "2h ago" },
			{ key: "project:uploads", ref: { kind: "project", id: "uploads" }, label: "Uploads", href: "/c/uploads", when: "1h ago" },
		],
		row,
	);
	expect(rows.map((one) => [one.label, one.note ?? one.when])).toEqual([
		["Limits", "You selected “What we know”"],
		["Uploads", "1h ago"],
	]);
});

test("a tab says how it was left, and each part of the list has a limit", () => {
	expect(leftAs({ draft: "  half a thought" })).toBe("You wrote something and did not send it");
	expect(leftAs({ selected: "x".repeat(60) })).toBe(`You selected “${"x".repeat(39)}…”`);
	expect(leftAs({})).toBe("Open in a tab");
	expect(unfinished({ draft: "  " })).toBe(false);
	const tabs = Array.from({ length: 6 }, (_, i) => ({ key: `doc:d${i}`, ref: { kind: "doc" as const, id: `d${i}` }, label: `D${i}`, href: `/docs/d${i}`, draft: "x" }));
	const recent = Array.from({ length: 9 }, (_, i) => ({ key: `doc:r${i}`, ref: { kind: "doc" as const, id: `r${i}` }, label: `R${i}`, when: "" }));
	expect(pickUpRows(tabs, recent, row)).toHaveLength(8);
	expect(pickUpRows([], recent, row)).toHaveLength(5);
});

test("what is opened often says so beside its kind", () => {
	expect(kindNote("Doc", true)).toBe("Doc · opened often");
	expect(kindNote("Doc", false)).toBe("Doc");
});
