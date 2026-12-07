import { describe, expect, test } from "bun:test";
import { baseType, dragKinds, ITEM_DRAG_TYPE, readDrop, setItemDrag, type DragItem } from "./item.ts";
import { registeredEntityKinds, registerEntityKind } from "../../src/entity/index.ts";
import { acceptedBy, registerDropTarget } from "./registry.ts";
import { canvasBlockOf, chipOf, docNodeOf, fileEntryOf, kindLabelOf } from "./convert.ts";
import { docReferenceOfItem, entityOfItem, itemOfEntity } from "./entity.ts";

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
	test("the payloads older builds wrote are not read any more: nothing writes them", () => {
		expect(readDrop(transfer({ "yard/ref": JSON.stringify({ kind: "block", id: "b9", label: "Img" }) }))).toEqual([]);
		expect(readDrop(transfer({ "application/x-yard-block": "a b" }))).toEqual([]);
		expect(readDrop(transfer({ "application/x-yard-file": JSON.stringify({ path: "uploads/a.png" }) }))).toEqual([]);
		expect(dragKinds(["yard/ref", "application/x-yard-block", "application/x-yard-file"]).items).toBe(false);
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

describe("every registered kind", () => {
	test("round-trips setItemDrag → readDrop and becomes the same entity", () => {
		for (const type of registeredEntityKinds()) {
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
		expect(itemOfEntity(entityOfItem(doc)!)).toMatchObject({ data: { href: "https://app.test/doc" } });
	});
	test("a doc can hold a reference to a kind it takes: project, canvas, branch, pull request, repo file", () => {
		const ids = { project: "proj_abc", canvas: "cnv_abc", research: "res_abc", prototype: "blk_abc" };
		for (const [type, id] of Object.entries(ids)) {
			const node = docNodeOf({ type, id, label: "X", source: {} }, { sheetId: "b1" });
			expect(node, type).not.toBeNull();
		}
		expect(docNodeOf(sample("repo-branch"))).toEqual({ node: "reference", attrs: { kind: "branch", target: "api::feature/x", title: "api@feature/x" } });
		expect(docNodeOf(sample("repo-pr"))).toEqual({ node: "reference", attrs: { kind: "pr", target: "api::7", title: "api#7" } });
		const repoFile: DragItem = { type: "file", id: "r1:src/a.ts", label: "a.ts", source: { repoId: "r1", path: "src/a.ts" }, data: { slug: "api", ref: { type: "branch", name: "feature/x" } } };
		expect(docReferenceOfItem(repoFile)).toEqual({ kind: "code", target: "api/src/a.ts::feature/x", title: "a.ts" });
		expect(docNodeOf(repoFile)).toEqual({ node: "reference", attrs: { kind: "code", target: "api/src/a.ts::feature/x", title: "a.ts" } });
	});
	test("a repository row of the sidebar carries only its id: the doc names its directory, or refuses it", () => {
		const row: DragItem = { type: "repo", id: "r1", label: "lambda-binder", source: {} };
		expect(docReferenceOfItem(row)).toBeNull();
		expect(docReferenceOfItem(row, (repoId) => (repoId === "r1" ? "lambda-binder" : undefined))).toEqual({ kind: "repo", target: "lambda-binder", title: "lambda-binder" });
	});
	test("a block keeps its place in its own document and is a link from another", () => {
		const note: DragItem = { type: "block:note", id: "n1", label: "Note", source: { sheetId: "s1" }, data: { href: "https://app.test/n1" } };
		expect(docNodeOf(note, { sheetId: "s1" })).toEqual({ node: "reference", attrs: { kind: "block", target: "n1", title: "Note" } });
		expect(docNodeOf(note, { sheetId: "s2" })).toEqual({ node: "reference", attrs: { kind: "link", target: "https://app.test/n1", title: "Note" } });
		expect(kindLabelOf(note)).toBe("Note");
	});
	test("files and addresses become blocks and entries; text and uploads are the surface's own", () => {
		expect(canvasBlockOf(sample("file"))).toEqual({ type: "image", fields: { title: "a.png", file: "uploads/a.png" } });
		expect(fileEntryOf(sample("file"))).toEqual({ name: "a.png", path: "uploads/a.png" });
		expect(canvasBlockOf(sample("url"))).toEqual({ type: "link", fields: { url: "https://example.com", title: "" } });
		expect(canvasBlockOf({ type: "text", id: "text", label: "hi", source: {} })).toBeNull();
		// A repository's file is not a workspace file: it has no block of its own on a canvas.
		expect(canvasBlockOf({ type: "file", id: "r1:src/a.ts", label: "a.ts", source: { repoId: "r1", path: "src/a.ts" } })).toBeNull();
		expect(chipOf(doc)).toEqual({ label: "Spec", mention: "@Spec" });
	});
});

describe("registries", () => {
	test("a throwaway block type works on every target without touching them, and inherits what it leaves out", () => {
		const unregisterKind = registerEntityKind({ kind: "block:gadget", parent: "block", label: "Gadget", becomes: { canvasBlock: (ref) => ({ type: "note", fields: { text: ref.label } }) } });
		const unregister = ["doc", "canvas", "prototype", "project", "research", "chat"].map((kind) =>
			registerDropTarget({ kind: `test-${kind}`, accepts: (item) => !!kindLabelOf(item), quick: () => {} }),
		);
		const gadget: DragItem = { type: "block:gadget", id: "g1", label: "G", source: { sheetId: "s1" } };
		for (const kind of ["doc", "canvas", "prototype", "project", "research", "chat"]) expect(acceptedBy(`test-${kind}`, "t", [gadget]).items).toEqual([gadget]);
		expect(canvasBlockOf(gadget)).toEqual({ type: "note", fields: { text: "G" } });
		// What it did not override is a plain block's: placed by id in its own document.
		expect(docNodeOf(gadget, { sheetId: "s1" })).toEqual({ node: "reference", attrs: { kind: "block", target: "g1", title: "G" } });
		for (const off of unregister) off();
		unregisterKind();
		expect(kindLabelOf(gadget)).toBe("Block");
	});
	test("a refusal carries its reason; an unknown target takes nothing", () => {
		const off = registerDropTarget({ kind: "ro", accepts: () => ({ reason: "Read-only" }), quick: () => {} });
		expect(acceptedBy("ro", "x", [doc])).toEqual({ items: [], refusal: "Read-only" });
		expect(acceptedBy("missing", "x", [doc]).items).toEqual([]);
		off();
	});
	test("built-in kinds turn an addressed item into a link block and a link card", () => {
		expect(canvasBlockOf(doc)).toEqual({ type: "link", fields: { url: "https://app.test/doc", title: "Spec" } });
		const real = { ...doc, id: "doc_abc123" };
		expect(docNodeOf(real, { sheetId: "b1" })).toEqual({ node: "reference", attrs: { kind: "doc", target: "doc_abc123", title: "Spec" } });
		expect(docNodeOf(real, { sheetId: "other" })).toEqual({ node: "reference", attrs: { kind: "link", target: "https://app.test/doc", title: "Spec" } });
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

describe("a thing of the entity store dragged as context", () => {
	test("an Everything row of a mod's kind drops into a composer as a chip and is sent as that kind", async () => {
		const { itemOfWorkRef, refsOfDrop } = await import("../app/composer/work.ts");
		const { contextEntityOf, ContextEntity } = await import("../../src/contract/context.ts");
		const { entityOfFlat } = await import("../../src/entity/adapters.ts");
		const data = transfer();
		setItemDrag(data, itemOfWorkRef({ kind: "entity", id: "jira.issue:PAY-12", label: "PAY-12 Refund fails" }));
		const refs = refsOfDrop(data);
		expect(refs).toEqual([expect.objectContaining({ kind: "entity", id: "jira.issue:PAY-12", label: "PAY-12 Refund fails" })]);
		const entity = entityOfFlat(refs[0]!);
		expect(entity).toMatchObject({ kind: "jira.issue", id: "PAY-12", label: "PAY-12 Refund fails" });
		expect(ContextEntity.safeParse(contextEntityOf(entity!)).success).toBe(true);
		expect(ContextEntity.safeParse({ kind: "not a kind", id: "x" }).success).toBe(false);
	});
});
