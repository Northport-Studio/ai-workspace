import { describe, expect, test } from "bun:test";
import { baseType, dragKinds, ITEM_DRAG_TYPE, readDrop, setItemDrag, type DragItem } from "./item.ts";
import { acceptedBy, itemTypeOf, registerDropTarget, registerItemType } from "./registry.ts";
import { registerBuiltinItemTypes } from "./types.ts";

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

const doc: DragItem = { type: "doc", id: "d1", label: "Spec", source: { boardId: "b1" }, data: { href: "https://app.test/doc" } };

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
		const data = transfer({ "yard/ref": JSON.stringify({ kind: "block", id: "b9", label: "Img", boardId: "bx", blockType: "image" }) });
		expect(readDrop(data)).toEqual([{ type: "block:image", id: "b9", label: "Img", source: { boardId: "bx" } }]);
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
		expect(type.asDocNode!(doc, { boardId: "b1" })).toEqual({ node: "reference", attrs: { kind: "doc", target: "d1", title: "Spec" } });
		expect(type.asDocNode!(doc, { boardId: "other" })).toEqual({ node: "reference", attrs: { kind: "link", target: "https://app.test/doc", title: "Spec" } });
	});
});
