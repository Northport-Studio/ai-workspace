// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test as it } from "bun:test";
import "#lib/testing/runes.ts";
import type { CatalogItem } from "./context-dialog.svelte.ts";

const { categoryOf, countsOf, filterItems, withChosen } = await import("./context-dialog.svelte.ts");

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
	});
	it("lists an investigation's sheet dropped in as research, given whole, apart from its blocks", async () => {
		const { ContextChoice } = await import("./context-dialog.svelte.ts");
		expect(categoryOf({ kind: "canvas", id: "sht_1", label: "Competitors" })).toBe("research");
		expect(countsOf(withChosen(items, [{ kind: "canvas", id: "sht_1", label: "Competitors" }])).research).toBe(1);
		const choice = new ContextChoice([{ kind: "block", id: "blk_1", label: "Map", sheetId: "sht_1" }]);
		choice.toggle({ kind: "canvas", id: "sht_1", label: "Competitors" });
		expect(choice.has({ kind: "canvas", id: "sht_1" })).toBe(true);
		expect(choice.chosen).toHaveLength(2);
	});
});

describe("what the context dialog holds", () => {
	it("a block picked as a block and as a prototype is one choice", async () => {
		const { ContextChoice } = await import("./context-dialog.svelte.ts");
		const choice = new ContextChoice([{ kind: "prototype", id: "blk_1", label: "Login", blockType: "prototype" }]);
		expect(choice.has("blk_1")).toBe(true);
		choice.add([{ kind: "block", id: "blk_1", label: "Login" }, { kind: "doc", id: "doc_1", label: "Plan" }]);
		expect(choice.chosen.map((ref) => ref.id)).toEqual(["blk_1", "doc_1"]);
		choice.remove(["doc:doc_1"]);
		expect(choice.chosen.map((ref) => ref.id)).toEqual(["blk_1"]);
	});
	it("names and draws its categories as the kind registry does", async () => {
		const { CATEGORIES } = await import("./context-dialog.svelte.ts");
		const { kindOf } = await import("@yard/shared/entity");
		expect(CATEGORIES.find((c) => c.id === "docs")!.icon).toBe(kindOf("doc")!.icon);
		expect(CATEGORIES.find((c) => c.id === "projects")!.icon).toBe(kindOf("project")!.icon);
	});
});

describe("feedback and links (a ticket's picker)", () => {
	it("a pasted address is a link row; other text is none", async () => {
		const { linkItem } = await import("./context-dialog.svelte.ts");
		expect(linkItem(" https://example.com/a/b ")).toEqual({ category: "links", ref: { kind: "entity", id: "url:https://example.com/a/b", label: "example.com/a/b" } });
		expect(linkItem("example.com")).toBeNull();
		expect(linkItem("https://a b")).toBeNull();
	});
	it("feedback and links picked elsewhere land in their own categories", () => {
		expect(categoryOf({ kind: "entity", id: "feedback:fbe_1", label: "Dark mode" })).toBe("feedback");
		expect(categoryOf({ kind: "entity", id: "url:https://example.com/", label: "example.com" })).toBe("links");
	});
});
