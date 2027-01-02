import { describe, expect, test } from "bun:test";
import type { Block } from "../canvas/model.ts";
import { entityOfPath, filesOf, type PathLookup } from "./paths.ts";
import type { KindHost } from "./plan.ts";
import { entityKey, refOfEntityKey, type EntityRef } from "./ref.ts";
import { resolveContext } from "./resolve.ts";

const SHEET = "sht_aaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("paths and things", () => {
	const lookup: PathLookup = {
		docOfFile: (sheetId, file) => (file === "docs/abc-plan.md" ? (sheetId ? "doc_sheet01" : "doc_home01") : file === ".yard/docs/plan.ydoc/index.md" ? "doc_v2" : undefined),
		fileOfDoc: (_sheetId, id) => (id === "doc_v2" ? ".yard/docs/plan.ydoc/index.md" : id === "doc_home01" || id === "doc_sheet01" ? "docs/abc-plan.md" : undefined),
		prototypeOfDir: (dir) => (dir === "prototypes/login" ? { id: "p1", sheetId: null } : undefined),
		dirOfPrototype: (id) => (id === "p1" ? "prototypes/login" : undefined),
		repoIdOfSlug: (slug) => (slug === "atlas" ? "rep_atlas" : undefined),
		repoSlug: (id) => (id === "rep_atlas" ? "atlas" : undefined),
	};
	const cases: [string, EntityRef][] = [
		["canvas/n1.md", { kind: "block", blockType: "note", id: "n1", scope: { sheetId: null } }],
		["docs/abc-plan.md", { kind: "doc", id: "doc_home01", scope: { sheetId: null } }],
		[".yard/docs/plan.ydoc/index.md", { kind: "doc", id: "doc_v2", scope: { sheetId: null } }],
		["prototypes/login/prototype.json", { kind: "block", blockType: "prototype", id: "p1", scope: { sheetId: null } }],
		["uploads/sketch.png", { kind: "file", id: "uploads/sketch.png" }],
		["repos/atlas/src/a.ts", { kind: "file", id: "rep_atlas:src/a.ts", repo: { repoId: "rep_atlas", path: "src/a.ts" } }],
		[`sheets/${SHEET}/canvas/n2.md`, { kind: "block", blockType: "note", id: "n2", scope: { sheetId: SHEET } }],
		[`sheets/${SHEET}/docs/abc-plan.md`, { kind: "doc", id: "doc_sheet01", scope: { sheetId: SHEET } }],
	];
	for (const [path, entity] of cases) {
		test(`${path} is ${entity.kind} and back`, () => {
			expect(entityOfPath(path, lookup)).toEqual(entity);
			expect(filesOf(entity, lookup)).toEqual([path]);
		});
	}
	test("a page or a picture of a prototype is the prototype", () => {
		expect(entityOfPath("prototypes/login/round-2/shots/form.png", lookup)).toMatchObject({ kind: "block", id: "p1" });
	});
	test("a file nothing knows is the file", () => {
		expect(entityOfPath("notes/todo.txt")).toEqual({ kind: "file", id: "notes/todo.txt" });
	});
});

/** A host over a map of blocks per sheet, a doc and what its text references. */
function host(blocks: Block[], extra: Partial<KindHost> = {}): KindHost {
	const byId = new Map(blocks.map((b) => [b.id, b]));
	return {
		block: (ref) => byId.get(ref.id) ?? null,
		canOpen: (sheetId) => sheetId !== "sht_closed0000000000000000000",
		repoSlug: (id) => (id === "rep_atlas" ? "atlas" : undefined),
		members: (ref) => blocks.filter((b) => b.parent === ref.id).map((b) => ({ kind: "block", id: b.id, blockType: b.type, scope: ref.scope })),
		...extra,
	};
}

const base = { x: 0, y: 0, w: 240 };
const prototype = {
	...base,
	id: "p1",
	type: "prototype",
	title: "Login",
	dir: "prototypes/login",
	round: 2,
	screens: [
		{ id: "form", name: "Form", page: "prototypes/login/round-2/form.html", image: "prototypes/login/round-2/shots/form.png" },
		{ id: "old", name: "Old", page: "prototypes/login/round-2/old.html", image: "prototypes/login/round-2/shots/old.png", kept: false },
	],
	rounds: [],
	changes: { changed: [], untouched: [] },
	comments: [
		{ id: "c1", screen: "form", text: "Bigger button", author: "Ana", at: "2026-10-01", x: 0.5, y: 0.5, attachments: [{ kind: "file", path: "uploads/ref.png", name: "ref.png" }, { kind: "doc", id: "doc_brand01", name: "Brand" }] },
	],
	sources: [],
} as unknown as Block;

describe("resolveContext", () => {
	test("a doc brings its file and everything it references, recursively, each with what pulled it in", async () => {
		const docs: Record<string, { title: string; path: string; references: EntityRef[] }> = {
			doc_plan01: { title: "Plan", path: "docs/plan.md", references: [{ kind: "block", id: "p1", blockType: "prototype", scope: { sheetId: null } }] },
			doc_brand01: { title: "Brand", path: "docs/brand.md", references: [] },
		};
		const plan = await resolveContext([{ kind: "doc", id: "doc_plan01", scope: { sheetId: null } }], host([prototype], { doc: (ref) => docs[ref.id] ?? null }));
		const paths = plan.files.map((f) => f.path);
		expect(paths).toEqual([
			"docs/plan.md",
			"prototypes/login/prototype.json",
			"prototypes/login/round-2/form.html",
			"prototypes/login/round-2/shots/form.png",
			"prototypes/login/round-2/assets/",
			".yard/canvas/p1.json",
			"uploads/ref.png",
			"docs/brand.md",
		]);
		const via = (path: string) => plan.files.find((f) => f.path === path)?.via?.id;
		expect(via("docs/plan.md")).toBeUndefined();
		expect(via("prototypes/login/round-2/form.html")).toBe("doc_plan01");
		expect(via("uploads/ref.png")).toBe("p1");
		expect(via("docs/brand.md")).toBe("p1");
		// A screen that is not kept is left out of a whole prototype.
		expect(paths.some((p) => p.includes("old"))).toBe(false);
		expect(plan.items.find((i) => i.ref.id === "p1")?.about).toContain("1 open comment");
	});

	test("asked for single screens, a prototype gives only those", async () => {
		const plan = await resolveContext([{ kind: "block", id: "p1", blockType: "prototype", parts: ["old"] }], host([prototype]));
		expect(plan.files.map((f) => f.path)).toContain("prototypes/login/round-2/old.html");
		expect(plan.files.map((f) => f.path)).not.toContain("prototypes/login/round-2/form.html");
	});

	test("a cycle is cut where it closes; a sheet the person may not open is left out with its reason", async () => {
		const loop: Record<string, EntityRef[]> = { doc_a00001: [{ kind: "doc", id: "doc_b00001" }], doc_b00001: [{ kind: "doc", id: "doc_a00001" }, { kind: "block", id: "n9", scope: { sheetId: "sht_closed0000000000000000000" } }] };
		const plan = await resolveContext([{ kind: "doc", id: "doc_a00001" }], host([], { doc: (ref) => ({ title: ref.id, path: `docs/${ref.id}.md`, references: loop[ref.id] ?? [] }) }));
		expect(plan.items.map((i) => i.ref.id)).toEqual(["doc_a00001", "doc_b00001"]);
		expect(plan.leftOut).toEqual([{ ref: { kind: "block", id: "n9", scope: { sheetId: "sht_closed0000000000000000000" } }, reason: "no access", via: { kind: "doc", id: "doc_b00001" } }]);
	});

	test("a group brings its members; a repository is a checkout; furniture is not followed", async () => {
		const blocks = [
			{ ...base, id: "g1", type: "context", title: "UI rules" },
			{ ...base, id: "r1", type: "repo", title: "atlas", repoId: "rep_atlas", slug: "atlas", parent: "g1", highlights: [] },
			{ ...base, id: "x1", type: "code", repoBlockId: "r1", repoId: "rep_atlas", path: "src/a.ts", from: 3, to: 9, parent: "g1" },
			{ ...base, id: "l1", type: "chatlog", title: "Log", parent: "g1" },
		] as unknown as Block[];
		const plan = await resolveContext([{ kind: "block", id: "g1", blockType: "context" }], host(blocks));
		expect(plan.items.map((i) => i.ref.id)).toEqual(["g1", "r1", "x1"]);
		expect(plan.files.find((f) => f.entity.id === "r1" && f.root === "repo")).toMatchObject({ repo: "atlas", mode: "checkout", path: "" });
		expect(plan.files.find((f) => f.entity.id === "x1" && f.root === "repo")).toMatchObject({ repo: "atlas", path: "src/a.ts", lines: { from: 3, to: 9 } });
	});

	test("sheets in sheets: A in B in A ends with each once, and the default depth cuts a long chain at 10, named", async () => {
		const inside: Record<string, string[]> = { A: ["B"], B: ["A"] };
		const cycle = await resolveContext([{ kind: "canvas", id: "A" }], host([], { sheetBlocks: (ref) => (inside[ref.id] ?? []).map((id) => ({ kind: "canvas", id })) }));
		expect(cycle.items.map((i) => i.ref.id)).toEqual(["A", "B"]);
		expect(cycle.leftOut).toEqual([]);
		const chain = await resolveContext([{ kind: "canvas", id: "s0" }], host([], { sheetBlocks: (ref) => [{ kind: "canvas", id: `s${Number(ref.id.slice(1)) + 1}` }] }));
		expect(chain.items.at(-1)).toMatchObject({ depth: 10, ref: { id: "s10" } });
		expect(chain.leftOut).toEqual([{ ref: { kind: "canvas", id: "s11" }, reason: "depth", via: { kind: "canvas", id: "s10" } }]);
	});

	test("a task is what is attached to it: an upload, a code excerpt, a repository file; never what it mentions", async () => {
		const excerpt = { ...base, id: "x1", type: "code", repoBlockId: "r1", repoId: "rep_atlas", path: "src/a.ts", from: 3, to: 9 } as unknown as Block;
		// What the API's host answers from `entity_link`: only the `attached` rows (a cycle and another task are dropped by the kind).
		const links: Record<string, { attached: EntityRef[]; mentions: EntityRef[] }> = {
			t1: {
				attached: [{ kind: "file", id: "uploads/sketch.png" }, { kind: "block", id: "x1", scope: { sheetId: null } }, refOfEntityKey("file:rep_atlas:src/b.ts@rep_atlas")!, { kind: "cycle", id: "cyc1" }, { kind: "task", id: "t2" }],
				mentions: [{ kind: "doc", id: "doc_brief1" }],
			},
			t2: { attached: [], mentions: [{ kind: "doc", id: "doc_brief1" }] },
		};
		const taskHost = host([excerpt], {
			attached: (ref) => links[ref.id]?.attached ?? [],
			doc: (ref) => ({ title: ref.id, path: `docs/${ref.id}.md`, references: [] }),
		});
		const plan = await resolveContext([{ kind: "task", id: "t1" }], taskHost);
		expect(plan.items.map((i) => i.ref.id)).toEqual(["t1", "uploads/sketch.png", "x1", "rep_atlas:src/b.ts"]);
		expect(plan.files.find((f) => f.path === "uploads/sketch.png")).toMatchObject({ root: "home", via: { kind: "task", id: "t1" } });
		expect(plan.files.find((f) => f.entity.id === "x1" && f.root === "repo")).toMatchObject({ repo: "atlas", path: "src/a.ts", lines: { from: 3, to: 9 } });
		expect(plan.files.find((f) => f.entity.id === "rep_atlas:src/b.ts")).toMatchObject({ root: "repo", repo: "atlas", path: "src/b.ts" });
		expect(plan.files.some((f) => f.path.includes("doc_brief1"))).toBe(false);

		const bare = await resolveContext([{ kind: "task", id: "t2" }], taskHost);
		expect(bare.items.map((i) => i.ref.id)).toEqual(["t2"]);
		expect(bare.files).toEqual([]);
	});

	test("an entity key reads back as the ref it was made from", () => {
		const refs: EntityRef[] = [
			{ kind: "file", id: "uploads/sketch.png" },
			{ kind: "file", id: "rep_atlas:src/a.ts", repo: { repoId: "rep_atlas", path: "src/a.ts" } },
			{ kind: "repo-pr", id: "rep_atlas#12", repo: { repoId: "rep_atlas", ref: { type: "pr", name: "12", number: 12 } } },
			{ kind: "block", id: "x1" },
		];
		for (const ref of refs) expect(refOfEntityKey(entityKey(ref))).toEqual(ref);
		expect(refOfEntityKey("nothing:at-all")).toBeNull();
	});

	test("depth and file budgets leave the rest out, named", async () => {
		const chain = (id: string): EntityRef[] => [{ kind: "doc", id: `${id}x` }];
		const plan = await resolveContext([{ kind: "doc", id: "d" }], host([], { doc: (ref) => ({ title: ref.id, path: `docs/${ref.id}.md`, references: chain(ref.id) }) }), { depth: 2 });
		expect(plan.items.map((i) => i.ref.id)).toEqual(["d", "dx", "dxx"]);
		expect(plan.leftOut).toEqual([{ ref: { kind: "doc", id: "dxxx" }, reason: "depth", via: { kind: "doc", id: "dxx" } }]);
		const few = await resolveContext([{ kind: "doc", id: "d" }], host([], { doc: (ref) => ({ title: ref.id, path: `docs/${ref.id}.md`, references: chain(ref.id) }) }), { files: 2 });
		expect(few.files).toHaveLength(2);
		expect(few.leftOut[0]?.reason).toBe("budget");
	});
});
