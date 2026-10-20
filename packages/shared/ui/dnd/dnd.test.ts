import { describe, expect, test } from "bun:test";
import { baseType, dragKinds, ITEM_DRAG_TYPE, readDrop, setItemDrag, type DragItem } from "./item.ts";
import { acceptedBy, itemTypeOf, registerDropTarget, registerItemType } from "./registry.ts";
import { docReferenceOfItem, entityOfItem, itemOfEntity } from "./entity.ts";
import { BUILTIN_TYPES, registerBuiltinItemTypes } from "./types.ts";

/** The part of DataTransfer the helpers use. */
function transfer(init: Record<string, string> = {}, files: File[] = []): DataTransfer {
	const store = new Map(Object.entries(init));
	return {
		get types() {
			return [...store.keys(), ...(files.length ? ["Files"] : [])];
		},
		files,
		effectAllowed: "all",
		setData: (type: string, value: string) => void store.set(type, value),
		getData: (type: string) => store.get(type) ?? "",
	} as unknown as DataTransfer;
}

const sample = (type: string): DragItem => {
	switch (type) {
		case "repo-branch":
			return { type, id: "feature/x", label: "api@feature/x", source: { repoId: "r1" }, data: { ref: { type: "branch", name: "feature/x" }, slug: "api" } };
		case "repo-pr":
			return { type, id: "7", label: "api#7", source: { repoId: "r1" }, data: { ref: { type: "pr", name: "7", number: 7 }, slug: "api" } };
		case "repo-commit":
			return { type, id: "abc1234", label: "abc1234", source: { repoId: "r1" }, data: { ref: { type: "commit", name: "abc1234" }, slug: "api" } };
		case "file":
			return { type, id: "uploads/a.png", label: "a.png", source: { path: "uploads/a.png" } };
		case "doc":
			return { type, id: "doc_abc123", label: "Spec", source: { sheetId: "b1" } };
		case "block":
			return { type, id: "blk_1", label: "Block", source: { sheetId: "b1" } };
		case "url":
			return { type, id: "https://example.com", label: "x", source: {}, data: { url: "https://example.com" } };
		case "repo":
			return { type, id: "r1", label: "api", source: { repoId: "r1" }, data: { slug: "api" } };
		default:
			return { type, id: `${type}-1`, label: type, source: {} };
	}
};

const doc: DragItem = { type: "doc", id: "d1", label: "Spec", source: { sheetId: "b1" }, data: { href: "https://app.test/doc" } };

describe("setItemDrag / readDrop", () => {
	test("items survive a round trip, with plain text for other targets", () => {
		const data = transfer();
		setItemDrag(data, [doc, { type: "block:note", id: "n1", label: "Note", source: {} }]);
		expect(data.getData("text/plain")).toBe("Spec\nNote");
		expect(readDrop(data).map((item) => item.id)).toEqual(["d1", "n1"]);
		expect(dragKinds(data.types)).toMatchObject({ items: true, files: false });
	});
	test("a runtime file is not serialised", () => {
		const data = transfer();
		setItemDrag(data, { ...doc, file: new File(["x"], "x.txt") });
		expect(data.getData(ITEM_DRAG_TYPE)).not.toContain("file\":");
	});
	test("legacy yard/ref becomes an item; a block keeps its block type", () => {
		const data = transfer({ "yard/ref": JSON.stringify({ kind: "block", id: "b9", label: "Img", sheetId: "bx", blockType: "image" }) });
		expect(readDrop(data)).toEqual([{ type: "block:image", id: "b9", label: "Img", source: { sheetId: "bx" } }]);
	});
	test("legacy block ids and file rows", () => {
		expect(readDrop(transfer({ "application/x-yard-block": "a b" })).map((item) => item.id)).toEqual(["a", "b"]);
		const row = readDrop(transfer({ "application/x-yard-file": JSON.stringify({ root: { scope: "workspace" }, path: "uploads/a.png" }) }));
		expect(row[0]).toMatchObject({ type: "file", source: { path: "uploads/a.png" }, label: "a.png" });
	});
	test("OS files, addresses and text", () => {
		const image = new File(["x"], "a.png", { type: "image/png" });
		expect(readDrop(transfer({}, [image]))[0]).toMatchObject({ type: "image", label: "a.png", file: image });
		expect(readDrop(transfer({ "text/uri-list": "# c\nhttps://example.com/a" }))[0]).toMatchObject({ type: "url", data: { url: "https://example.com/a" } });
		expect(readDrop(transfer({ "text/plain": "hello" }))[0]).toMatchObject({ type: "text", data: { text: "hello" } });
		expect(readDrop(transfer({ "text/plain": "https://example.com" }))[0]?.type).toBe("url");
		expect(readDrop(transfer())).toEqual([]);
	});
	test("base types", () => {
		expect(baseType("block:note")).toBe("block");
		expect(baseType("doc")).toBe("doc");
	});
});

describe("every registered type", () => {
	test("round-trips setItemDrag → readDrop and becomes the same entity", () => {
		registerBuiltinItemTypes();
		for (const { type } of BUILTIN_TYPES.filter((t) => t.type !== "text" && t.type !== "image")) {
			const item = sample(type);
			const data = transfer();
			setItemDrag(data, item);
			const [back] = readDrop(data);
			expect(back).toEqual(item);
			expect(entityOfItem(back!)).toEqual(entityOfItem(item));
		}
	});
	test("an entity survives item → entity → item", () => {
		const branch = sample("repo-branch");
		const entity = entityOfItem(branch)!;
		expect(entity).toMatchObject({ kind: "repo-branch", repo: { repoId: "r1", ref: { type: "branch", name: "feature/x" } } });
		expect(itemOfEntity(entity, "api")).toMatchObject({ type: "repo-branch", source: { repoId: "r1" }, data: { ref: { name: "feature/x" }, slug: "api" } });
	});
	test("a doc can hold a reference to a kind it takes: project, canvas, branch, pull request, repo file", () => {
		registerBuiltinItemTypes();
		const ids = { project: "proj_abc", canvas: "cnv_abc", research: "res_abc", prototype: "blk_abc" };
		for (const [type, id] of Object.entries(ids)) {
			const node = itemTypeOf(type)!.asDocNode!({ type, id, label: "X", source: {} }, { sheetId: "b1" });
			expect(node, type).not.toBeNull();
		}
		expect(itemTypeOf("repo-branch")!.asDocNode!(sample("repo-branch"))).toEqual({ node: "reference", attrs: { kind: "branch", target: "api::feature/x", title: "api@feature/x" } });
		expect(itemTypeOf("repo-pr")!.asDocNode!(sample("repo-pr"))).toEqual({ node: "reference", attrs: { kind: "pr", target: "api::7", title: "api#7" } });
		const repoFile: DragItem = { type: "file", id: "r1:src/a.ts", label: "a.ts", source: { repoId: "r1", path: "src/a.ts" }, data: { slug: "api", ref: { type: "branch", name: "feature/x" } } };
		expect(docReferenceOfItem(repoFile)).toEqual({ kind: "code", target: "api/src/a.ts::feature/x", title: "a.ts" });
		expect(itemTypeOf("file")!.asDocNode!(repoFile)).toEqual({ node: "reference", attrs: { kind: "code", target: "api/src/a.ts::feature/x", title: "a.ts" } });
	});
	test("a repository row of the sidebar carries only its id: the doc names its directory, or refuses it", () => {
		const row: DragItem = { type: "repo", id: "r1", label: "lambda-binder", source: {} };
		expect(docReferenceOfItem(row)).toBeNull();
		expect(docReferenceOfItem(row, (repoId) => (repoId === "r1" ? "lambda-binder" : undefined))).toEqual({ kind: "repo", target: "lambda-binder", title: "lambda-binder" });
	});
});

describe("registries", () => {
	test("a throwaway type works on every target without touching them", () => {
		registerBuiltinItemTypes();
		const unregisterType = registerItemType({
			type: "gadget",
			label: "Gadget",
			icon: "square",
			asCanvasBlock: (item) => ({ type: "note", fields: { text: item.label } }),
			asDocNode: (item) => ({ node: "reference", attrs: { kind: "link", target: item.id } }),
			asFile: (item) => ({ name: item.label }),
			asRef: (item) => ({ label: item.label, mention: `@${item.label}` }),
		});
		const log: string[] = [];
		const unregister = ["doc", "canvas", "prototype", "project", "research", "chat"].map((kind) =>
			registerDropTarget({
				kind: `test-${kind}`,
				accepts: (item) => !!itemTypeOf(item),
				quick: (items) => void log.push(`${kind}:${items.map((i) => i.id).join(",")}`),
			}),
		);
		const gadget: DragItem = { type: "gadget", id: "g1", label: "G", source: {} };
		for (const kind of ["doc", "canvas", "prototype", "project", "research", "chat"]) {
			const taken = acceptedBy(`test-${kind}`, "t", [gadget]);
			expect(taken.items).toEqual([gadget]);
		}
		expect(itemTypeOf(gadget)?.asCanvasBlock?.(gadget)).toEqual({ type: "note", fields: { text: "G" } });
		expect(itemTypeOf({ type: "block:note" })?.label).toBe("Block");
		for (const off of unregister) off();
		unregisterType();
		expect(itemTypeOf(gadget)).toBeUndefined();
	});
	test("a refusal carries its reason; an unknown target takes nothing", () => {
		const off = registerDropTarget({ kind: "ro", accepts: () => ({ reason: "Read-only" }), quick: () => {} });
		expect(acceptedBy("ro", "x", [doc])).toEqual({ items: [], refusal: "Read-only" });
		expect(acceptedBy("missing", "x", [doc]).items).toEqual([]);
		off();
	});
	test("built-in types turn an addressed item into a link block and a link card", () => {
		registerBuiltinItemTypes();
		const type = itemTypeOf(doc)!;
		expect(type.asCanvasBlock!(doc)).toEqual({ type: "link", fields: { url: "https://app.test/doc", title: "Spec" } });
		const real = { ...doc, id: "doc_abc123" };
		expect(type.asDocNode!(real, { sheetId: "b1" })).toEqual({ node: "reference", attrs: { kind: "doc", target: "doc_abc123", title: "Spec" } });
		expect(type.asDocNode!(real, { sheetId: "other" })).toEqual({ node: "reference", attrs: { kind: "link", target: "https://app.test/doc", title: "Spec" } });
	});
});

describe("a repository ref as a work ref", () => {
	test("a branch and a pull request make the repository at that ref and go back to an item", async () => {
		const { itemOfWorkRef, workRefOfItem } = await import("../app/composer/work.ts");
		const branch = workRefOfItem({ type: "repo-branch", id: "feat/x", label: "web@feat/x", source: { repoId: "r1" }, data: { ref: { type: "branch", name: "feat/x" } } });
		expect(branch).toMatchObject({ kind: "repo", id: "r1", repoId: "r1", ref: { type: "branch", name: "feat/x" } });
		const item = itemOfWorkRef(branch!);
		expect(item).toMatchObject({ type: "repo-branch", id: "feat/x", source: { repoId: "r1" }, data: { ref: { type: "branch", name: "feat/x" } } });
		const pull = workRefOfItem({ type: "repo-pr", id: "feat/x", label: "web#12", source: { repoId: "r1" }, data: { ref: { type: "pr", name: "feat/x", number: 12 } } });
		expect(pull?.ref).toEqual({ type: "pr", name: "feat/x", number: 12 });
		expect(workRefOfItem({ type: "repo-branch", id: "x", label: "x", source: {} })).toBeNull();
	});
});
