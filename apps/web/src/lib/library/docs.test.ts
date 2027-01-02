// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { docRow, DocsState, docsIn, findDoc, isDocId, nextUntitled, type DocObject } from "./docs.svelte.ts";

const object = (over: Partial<DocObject>): DocObject =>
	({ id: "obj_1", refId: "doc_abc1", title: "Plan", name: "plan.ydoc", path: ".yard/docs/plan.ydoc", projectId: "ws_1", updatedAt: "2026-12-01T00:00:00Z", madeBy: null, broken: false, ...over }) as DocObject;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("docs", () => {
	test("a doc object as a row", () => {
		expect(docRow(object({ path: ".yard/docs/specs/plan.ydoc" }))).toMatchObject({ docId: "doc_abc1", slug: "plan", folder: "specs", title: "Plan" });
		expect(docRow(object({ refId: "not a doc", title: "" }))).toMatchObject({ docId: "", title: "Untitled", folder: "" });
		expect(isDocId("doc_abc1")).toBe(true);
		expect(isDocId("plan")).toBe(false);
	});

	test("places, search and lookup", () => {
		const rows = [
			docRow(object({ id: "a", refId: "doc_a", title: "Beta", name: "beta.ydoc", updatedAt: "2026-12-03T00:00:00Z" })),
			docRow(object({ id: "b", refId: "doc_b", title: "Alpha", name: "alpha.ydoc", updatedAt: "2026-12-01T00:00:00Z", madeBy: "agent" })),
		];
		expect(docsIn(rows, "all", "").map((r) => r.title)).toEqual(["Alpha", "Beta"]);
		expect(docsIn(rows, "recent", "").map((r) => r.title)).toEqual(["Beta", "Alpha"]);
		expect(docsIn(rows, "agents", "").map((r) => r.title)).toEqual(["Alpha"]);
		expect(docsIn(rows, "all", "bet").map((r) => r.title)).toEqual(["Beta"]);
		expect(findDoc(rows, "doc_b")?.title).toBe("Alpha");
		expect(findDoc(rows, "beta")?.title).toBe("Beta");
		expect(findDoc(rows, "nope")).toBeNull();
	});

	test("an archived doc is in no place and no count, but its link still finds it", () => {
		const rows = [
			docRow(object({ id: "a", refId: "doc_a", title: "Kept", name: "kept.ydoc", archived: false, movedTo: null })),
			docRow(object({ id: "b", refId: "doc_b", title: "Moved", name: "moved.ydoc", madeBy: "agent", archived: true, movedTo: { id: "doc_new", projectId: "ws_lib" } })),
		];
		for (const place of ["all", "recent", "agents"] as const) expect(docsIn(rows, place, "").map((r) => r.title)).toEqual(place === "agents" ? [] : ["Kept"]);
		expect(docsIn(rows, "all", "moved")).toEqual([]);
		expect(findDoc(rows, "doc_b")).toMatchObject({ archived: true, movedTo: { docId: "doc_new", projectId: "ws_lib" } });
		expect(findDoc(rows, "doc_a")).toMatchObject({ archived: false, movedTo: null });
	});

	test("a project still being set up is asked again, and a new doc waits for it", async () => {
		let asked = 0;
		const list = async () => {
			if (++asked === 1) throw Object.assign(new Error("This workspace is not ready yet."), { code: "workspace_not_ready" });
			return [object({})];
		};
		const docs = new DocsState(() => [{ id: "ws_1" } as never], { list, library: () => Promise.reject(new Error("not ready")) });
		await docs.load();
		expect([docs.loaded, docs.error]).toEqual([false, null]);
		await docs.ready();
		await sleep(0);
		expect([asked, docs.loaded, docs.rows.length]).toEqual([2, true, 1]);
		docs.dispose();
	});

	test("a doc an agent made is listed at once; another file's change reads nothing", async () => {
		let asked = 0;
		const docs = new DocsState(() => [{ id: "ws_1" } as never], { list: async () => (asked++, [object({})]), library: async () => [] });
		let hear = (_: { name: string; payload: unknown }) => {};
		let left = 0;
		const stop = docs.follow(["ws_1"], (_topic, on) => ((hear = on), () => void left++));
		hear({ name: "fs.changed", payload: { paths: ["notes/a.md"] } });
		await sleep(900);
		expect(asked).toBe(0);
		hear({ name: "fs.changed", payload: { paths: [".yard/docs/plan.ydoc/index.md"] } });
		await sleep(900);
		expect([asked, docs.rows.length]).toEqual([1, 1]);
		stop();
		expect(left).toBe(1);
	});

	test("a doc made here and renamed before the list has it is listed once, by its new name", async () => {
		const docs = new DocsState(() => [{ id: "ws_1" } as never], { list: async () => [object({})], library: async () => [] });
		await docs.load();
		docs.add("ws_1", "doc_abc1", "Plan", null);
		docs.add("ws_1", "doc_new", "Untitled", null);
		docs.retitle("doc_new", "Opening hours");
		const loading = docs.load();
		expect(docs.rows.map((r) => r.title)).toEqual(["Plan", "Opening hours"]);
		await loading;
		expect(docs.rows.map((r) => r.title)).toEqual(["Plan", "Opening hours"]);
		docs.dispose();
	});

	test("a new doc takes the first free Untitled name", () => {
		expect(nextUntitled([])).toBe("Untitled");
		expect(nextUntitled(["Plan", "Untitled"])).toBe("Untitled 2");
		expect(nextUntitled(["untitled", "Untitled 2", "Untitled 4"])).toBe("Untitled 3");
	});
});
