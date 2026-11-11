import { describe, expect, test } from "bun:test";
import { applySuggestion, filterRefs, suggestionsFor, type ComposerRef } from "./composer-assist.ts";

const refs: ComposerRef[] = [
	{ id: "doc:1", label: "Product roadmap", group: "Docs" },
	{ id: "doc:2", label: "Roadmap 2027", group: "Docs" },
	{ id: "doc:3", label: "Broadcast plan", group: "Docs" },
	{ id: "repo:4", label: "ai-workspace", group: "Repos" },
];

describe("filterRefs", () => {
	test("a label that starts with the query comes first, then one with a word that does, then one that holds it", () => {
		expect(filterRefs(refs, "road").map((ref) => ref.id)).toEqual(["doc:2", "doc:1", "doc:3"]);
	});

	test("a word after a hyphen counts as a word", () => {
		expect(filterRefs(refs, "work").map((ref) => ref.id)).toEqual(["repo:4"]);
	});

	test("matching ignores case, and nothing that does not hold the query is listed", () => {
		expect(filterRefs(refs, "ROAD").length).toBe(3);
		expect(filterRefs(refs, "zzz")).toEqual([]);
	});

	test("with no query the refs are listed as given, up to the limit", () => {
		expect(filterRefs(refs, "", 2).map((ref) => ref.id)).toEqual(["doc:1", "doc:2"]);
	});
});

describe("@ suggestions", () => {
	test("refs come before files, eight rows at most", () => {
		const items = suggestionsFor("see @road", 9, [], ["road.md", "notes/road-trip.txt"], refs);
		expect(items.map((item) => item.kind)).toEqual(["ref", "ref", "ref", "file", "file"]);
		const many = Array.from({ length: 12 }, (_, i): ComposerRef => ({ id: `doc:${i}`, label: `Doc ${i}` }));
		expect(suggestionsFor("@", 1, [], ["a.md"], many)).toHaveLength(8);
	});

	test("refs alone are offered when there are no files", () => {
		expect(suggestionsFor("@ai", 3, [], [], refs).map((item) => (item.kind === "ref" ? item.ref.id : ""))).toEqual(["repo:4"]);
	});

	test("picking a ref takes the typed @query out of the text", () => {
		const picked = applySuggestion("look at @road please", 13, { kind: "ref", ref: refs[0]! });
		expect(picked).toEqual({ value: "look at please", caret: 8 });
	});
});
