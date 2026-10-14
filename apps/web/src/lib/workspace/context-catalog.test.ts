// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test as it } from "bun:test";
import { categoryOf, countsOf, filterItems, withChosen, type CatalogItem } from "./context-catalog.ts";

const items: CatalogItem[] = [
	{ category: "docs", ref: { kind: "doc", id: "d1", label: "Launch plan" }, where: "Marketing" },
	{ category: "projects", ref: { kind: "project", id: "p1", label: "Fix login" } },
	{ category: "files", ref: { kind: "file", id: "src/a.ts", label: "a.ts", path: "src/a.ts" } },
];

describe("context catalog", () => {
	it("filters by every word, in title, place and path", () => {
		expect(filterItems(items, "launch market").map((item) => item.ref.id)).toEqual(["d1"]);
		expect(filterItems(items, "src/a")).toHaveLength(1);
		expect(filterItems(items, "")).toHaveLength(3);
	});
	it("counts per category", () => {
		expect(countsOf(items).docs).toBe(1);
		expect(countsOf(items).research).toBe(0);
	});
	it("keeps chips the catalog does not list", () => {
		const out = withChosen(items, [{ kind: "block", id: "c1", label: "Map" }, { kind: "doc", id: "d1", label: "Launch plan" }]);
		expect(out).toHaveLength(4);
		expect(categoryOf({ kind: "board", id: "x", label: "x" })).toBe("blocks");
	});
});
