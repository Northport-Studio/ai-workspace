// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { docRow, type DocObject, type DocRow } from "./docs.svelte.ts";
import { homeSections } from "./docs-home.ts";

const doc = (title: string, over: Partial<DocObject> = {}): DocRow =>
	docRow({ id: title, refId: `doc_${title}`, title, name: `${title}.ydoc`, path: `.yard/docs/${title}.ydoc`, projectId: "ws_1", updatedAt: "2026-12-01T00:00:00Z", madeBy: null, broken: false, ...over } as DocObject);
const shape = (input: Partial<Parameters<typeof homeSections>[0]>) =>
	homeSections({ rows: [], place: "all", query: "", starred: () => false, research: true, projects: null, ...input }).map((s) => [s.title, s.rows.map((r) => r.title), s.total]);

const rows = [
	doc("a", { updatedAt: "2026-12-05T00:00:00Z" }),
	doc("b", { path: ".yard/docs/specs/b.ydoc" }),
	doc("c", { author: { kind: "agent", id: null, name: "Claude" } }),
	doc("d", { research: true }),
	doc("old", { archived: true }),
];

test("a project's home: its docs by folder, what agents drafted, and research", () => {
	expect(shape({ rows, starred: (r) => r.title === "b" })).toEqual([["Starred", ["b"], 1], ["Docs", ["a"], 1], ["specs", ["b"], 1], ["Drafted by agents", ["c"], 1], ["Research", ["d"], 1]]);
	expect(shape({ rows, research: false }).at(0)).toEqual(["Docs", ["a", "d"], 2]);
	expect(shape({ rows, query: "b" })).toEqual([["1 doc", ["b"], 1]]);
	expect(shape({ rows, place: "agents" })).toEqual([["Drafted by agents", ["c"], 1]]);
	expect(shape({})).toEqual([]);
});

test("many docs start with the ones changed last, and every project's home goes by project", () => {
	const many = Array.from({ length: 9 }, (_, n) => doc(`n${n}`, { updatedAt: `2026-12-0${n + 1}T00:00:00Z`, projectId: n < 8 ? "ws_1" : "ws_2" }));
	const sections = shape({ rows: many, projects: [{ id: "ws_1", name: "Atlas" }, { id: "ws_2", name: "Lantern" }, { id: "ws_3", name: "Empty" }] });
	expect(sections.map(([title]) => title)).toEqual(["Recent", "Atlas", "Lantern"]);
	expect(sections[0]).toEqual(["Recent", ["n8", "n7", "n6", "n5"], 4]);
});
