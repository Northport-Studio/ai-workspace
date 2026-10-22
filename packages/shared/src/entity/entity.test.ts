import { beforeAll, describe, expect, test } from "bun:test";
import { readReference, writeReference } from "../doc/markdown.ts";
import { parseCodeTarget } from "../doc/schema.ts";
import { entityOfFlat, flatOfEntity, referenceOfEntity } from "./adapters.ts";
import { bundleFiles, collect, type ContextLeaf } from "./bundle.ts";
import { registerBuiltinEntityKinds } from "./builtin.ts";
import { BlockType, type Block } from "../canvas/model.ts";
import { contextual, linkable, titleOfBlock } from "./blocks.ts";
import { entityKindOf, kindOf, refusalOf, registerEntityKind, type KindHost } from "./index.ts";
import { entityKey, type EntityRef } from "./ref.ts";

beforeAll(registerBuiltinEntityKinds);

const doc = (id: string): EntityRef => ({ kind: "doc", id, label: id });

describe("entity refs", () => {
	test("a branch is a repo with a ref, both ways", () => {
		const flat = { kind: "repo", id: "r1", repoId: "r1", label: "api", ref: { type: "branch" as const, name: "feature/x" } };
		const entity = entityOfFlat(flat)!;
		expect(entity.kind).toBe("repo-branch");
		expect(entity.repo).toEqual({ repoId: "r1", ref: { type: "branch", name: "feature/x" } });
		expect(flatOfEntity(entity)).toEqual({ kind: "repo", id: "r1", label: "api", repoId: "r1", ref: { type: "branch", name: "feature/x" } });
	});

	test("an old pin without a ref still loads as a repo", () => {
		const entity = entityOfFlat({ kind: "repo", id: "r1", label: "api" })!;
		expect(entity).toMatchObject({ kind: "repo", id: "r1", repo: { repoId: "r1" } });
		expect(entityKey(entity)).not.toBe(entityKey(entityOfFlat({ kind: "repo", id: "r1", ref: { type: "branch", name: "main" } })!));
	});

	test("a workspace file keeps its path and has no repo", () => {
		const entity = entityOfFlat({ kind: "file", id: "uploads/a.png", path: "uploads/a.png" })!;
		expect(entity.repo).toBeUndefined();
		expect(referenceOfEntity(entity)).toEqual({ kind: "image", target: "uploads/a.png", title: "uploads/a.png" });
	});

	test("a repo file names repo, ref and path in the doc reference and reads back", () => {
		const entity: EntityRef = { kind: "file", id: "r1:src/a.ts", label: "a.ts", repo: { repoId: "r1", ref: { type: "branch", name: "feature/x" }, path: "src/a.ts", lines: { from: 3, to: 9 } } };
		const ref = referenceOfEntity(entity, () => "api")!;
		expect(ref).toEqual({ kind: "code", target: "api/src/a.ts::feature/x#L3-9", title: "a.ts" });
		expect(parseCodeTarget(ref.target)).toEqual({ repo: "api", path: "src/a.ts", ref: "feature/x", from: 3, to: 9 });
		const written = writeReference(ref)!;
		expect(readReference(written)?.ref).toEqual(ref);
	});

	test("branch, pr, project and canvas references round-trip through markdown", () => {
		for (const ref of [
			{ kind: "branch", target: "api::feature/x", title: "api@feature/x" },
			{ kind: "pr", target: "api::42", title: "api#42" },
			{ kind: "project", target: "bulk-select", title: "Bulk select" },
			{ kind: "canvas", target: "cnv_1", title: "Canvas" },
		] as const) {
			const written = writeReference(ref);
			expect(written).not.toBeNull();
			expect(readReference(written!)?.ref).toEqual(ref);
		}
		expect(writeReference({ kind: "branch", target: "api::a..b", title: "x" })).toBeNull();
		expect(writeReference({ kind: "pr", target: "api::0", title: "x" })).toBeNull();
	});
});

describe("kind registry", () => {
	test("a thing is refused with a reason, and never holds itself", () => {
		expect(refusalOf(doc("a"), doc("a"))).toMatch(/itself/);
		expect(refusalOf(doc("a"), doc("b"))).toBeNull();
		expect(refusalOf(doc("a"), { kind: "project", id: "p" })).toBeNull();
		expect(refusalOf({ kind: "file", id: "f" }, doc("a"))).toMatch(/does not take/);
		expect(refusalOf({ kind: "project", id: "p" }, { kind: "project", id: "q" })).toMatch(/does not take/);
	});

	test("every built-in kind has a label, an icon and an accepts list", () => {
		for (const kind of ["doc", "prototype", "project", "research", "canvas", "file", "repo", "repo-branch", "repo-pr"]) {
			const d = entityKindOf(kind)!;
			expect(d.label).toBeTruthy();
			expect(d.icon).toBeTruthy();
			expect(Array.isArray(d.accepts)).toBe(true);
		}
	});
});

describe("block sub-kinds", () => {
	const host: KindHost = { block: () => null };
	const ref = (blockType: string) => ({ kind: "block" as const, id: "b1", blockType, scope: { sheetId: "s1" } });

	test("every block type but the legacy project frame has a sub-kind of its own", () => {
		for (const type of BlockType.options) {
			const kind = kindOf(ref(type))!;
			expect(kind.kind, type).toBe(`block:${type}`);
			expect(kind.parent, type).toBe("block");
			expect(kind.label, type).not.toBe("Block");
			expect(kind.icon, type).toBeTruthy();
			expect(kind.contextual, type).toBe(type !== "container" && type !== "chatlog" && type !== "setup");
		}
	});

	test("a sub-kind inherits every part it leaves out: files, children, generate and becomes", async () => {
		const off = registerEntityKind({ kind: "block:gadget", parent: "block", label: "Gadget" });
		const gadget = kindOf(ref("gadget"))!;
		const block = kindOf({ kind: "block" })!;
		expect(gadget.label).toBe("Gadget");
		expect(gadget.files).toBe(block.files!);
		expect(gadget.children).toBe(block.children!);
		expect(gadget.generate).toBe(block.generate);
		expect(gadget.becomes).toEqual(block.becomes!);
		expect(await gadget.files!(ref("gadget"), host)).toEqual([{ path: "sheets/s1/.yard/canvas/b1.json", root: "home", entity: ref("gadget"), mode: "copy" }]);
		off();
		// An unknown block type is a plain block.
		expect(kindOf(ref("gadget"))!.kind).toBe("block");
	});

	test("an override replaces only its own part", () => {
		const files = () => [];
		const off = registerEntityKind({ kind: "block:gadget", parent: "block", label: "Gadget", files, becomes: { chip: () => null } });
		const gadget = kindOf(ref("gadget"))!;
		expect(gadget.files).toBe(files);
		expect(gadget.children).toBe(kindOf({ kind: "block" })!.children!);
		expect(gadget.becomes!.chip!(ref("gadget"))).toBeNull();
		expect(gadget.becomes!.docNode).toBe(kindOf({ kind: "block" })!.becomes!.docNode!);
		off();
	});

	test("contextual and linkable answer from the kind and the block's own state", () => {
		const block = (type: string, extra: object = {}) => ({ id: "x", type, title: "T", x: 0, y: 0, w: 1, ...extra }) as unknown as Block;
		expect(contextual(block("note"))).toBe(true);
		expect(contextual(block("note", { archived: true }))).toBe(false);
		expect(contextual(block("chatlog"))).toBe(false);
		expect(contextual(block("mirror"))).toBe(true);
		expect(contextual(block("mirror", { hidden: true }))).toBe(false);
		expect(linkable(block("mirror"))).toBe(false);
		expect(linkable(block("note"))).toBe(true);
		expect(titleOfBlock(block("note"), "# Plan\n\nText")).toBe("Plan");
		expect(titleOfBlock(block("note"))).toBe("T");
	});
});

describe("collect", () => {
	const graph: Record<string, string[]> = { a: ["b", "c"], b: ["a"], c: ["file"] };
	beforeAll(() => {
		registerEntityKind({
			kind: "doc",
			label: "Doc",
			icon: "file-text",
			accepts: [],
			evaluate: (ref): ContextLeaf => ({
				title: ref.id,
				summary: "",
				text: `text of ${ref.id}`,
				files: [{ path: `${ref.id}.md`, root: "" }],
				refs: (graph[ref.id] ?? []).map((id) => (id === "file" ? { kind: "file", id: "uploads/x.png" } : doc(id))),
			}),
		});
	});

	test("a cycle is cut where it closes and each entity appears once", async () => {
		const bundle = await collect(doc("a"), { host: null });
		expect(bundle.children.map((c) => c.ref.id)).toEqual(["b", "c"]);
		expect(bundle.children[0]!.children).toEqual([]);
		expect(bundleFiles(bundle).map((f) => f.path)).toEqual(["a.md", "b.md", "c.md"]);
		// A file kind with no evaluator is `missing`, not a crash.
		expect(bundle.children[1]!.children[0]!.truncated).toBe("missing");
	});

	test("the budget shortens text and leaves later entities truncated", async () => {
		const bundle = await collect(doc("a"), { host: null }, { budget: 12 });
		expect(bundle.text.length).toBeLessThanOrEqual(12);
		expect(bundle.children.every((c) => c.truncated === "budget")).toBe(true);
	});
});
