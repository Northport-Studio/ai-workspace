// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` runs this file.
import { expect, test } from "bun:test";
import { leftAs, pickUpRows } from "./home-rows.ts";

const project = { kind: "project", id: "uploads", label: "Uploads" } as const;
const doc = { kind: "doc", id: "limits", label: "Limits" } as const;

test("what waits comes first, then tabs, then what was opened; each thing once", () => {
	const rows = pickUpRows({
		waiting: [{ key: "w", ref: project, label: "Uploads", note: "Waits for your answer", href: "/c/uploads" }],
		tabs: [
			{ key: "t1", ref: { kind: "project", id: "uploads" }, label: "Uploads", href: "/c/uploads" },
			{ key: "t2", ref: doc, label: "Limits", href: "/docs/limits", selected: "What we know" },
			{ key: "t3", label: "Settings", href: "/settings" },
		],
		recent: [{ key: "r", ref: doc, label: "Limits", note: "Opened today", href: "/docs/limits" }],
	});
	expect(rows.map((row) => [row.label, row.note])).toEqual([
		["Uploads", "Waits for your answer"],
		["Limits", "You selected “What we know”"],
	]);
});

test("a tab says how it was left, and the list has a limit", () => {
	expect(leftAs({ draft: "  half a thought" })).toBe("You wrote something and did not send it");
	expect(leftAs({})).toBe("Open in a tab");
	const tabs = Array.from({ length: 12 }, (_, i) => ({ key: `t${i}`, ref: { kind: "doc" as const, id: `d${i}` }, label: `D${i}`, href: `/docs/d${i}` }));
	expect(pickUpRows({ waiting: [], tabs, recent: [] })).toHaveLength(8);
});

test("a project waiting and open in a tab, under its slug and its id, is one row", () => {
	const rows = pickUpRows({
		waiting: [{ key: "project:fix", ref: { kind: "project", id: "fix" }, label: "Fix", note: "Ready to review", href: "/c/fix" }],
		tabs: [{ key: "project:fix", ref: { kind: "project", id: "ctr_1" }, label: "Fix", href: "/c/fix" }],
		recent: [],
	});
	expect(rows.map((row) => row.key)).toEqual(["project:fix"]);
});
