import { describe, expect, test } from "bun:test";
import { carriesItems, linkOfItem, setItemCopy } from "./clipboard.ts";
import { ITEM_DRAG_TYPE, readDrop } from "./item.ts";
import { itemOfWorkRef, refsOfDrop, type WorkRef } from "../app/composer/work.ts";
import "../../src/entity/index.ts";

/** The part of DataTransfer a copy and a paste use. */
function clipboard(): DataTransfer {
	const store = new Map<string, string>();
	return {
		get types() {
			return [...store.keys()];
		},
		files: [],
		effectAllowed: "all",
		setData: (type: string, value: string) => void store.set(type, value),
		getData: (type: string) => store.get(type) ?? "",
	} as unknown as DataTransfer;
}

const HREF = "https://yard.test/acme/w/main/docs/d1";
const doc: WorkRef = { kind: "doc", id: "d1", label: "Launch plan", sheetId: null };
const withHref = (ref: WorkRef, href?: string) => {
	const item = itemOfWorkRef(ref);
	return href ? { ...item, data: { ...item.data, href } } : item;
};

describe("copy and paste of things", () => {
	test("a copied doc pastes as that doc, through the drop path", () => {
		const data = clipboard();
		expect(setItemCopy(data, withHref(doc, HREF))).toBe(true);
		expect(carriesItems(data)).toBe(true);
		const refs = refsOfDrop(data);
		expect(refs).toHaveLength(1);
		expect(refs[0]).toMatchObject({ kind: "doc", id: "d1" });
		expect(readDrop(data)[0]?.data?.href).toBe(HREF);
	});

	test("outside the app it pastes as its link", () => {
		const data = clipboard();
		setItemCopy(data, [withHref(doc, HREF), withHref({ kind: "project", id: "p1", label: "Checkout" }, "https://yard.test/acme/w/main/p/checkout")]);
		expect(data.getData("text/plain")).toBe(`${HREF}\nhttps://yard.test/acme/w/main/p/checkout`);
		expect(data.getData("text/uri-list")).toBe(`${HREF}\r\nhttps://yard.test/acme/w/main/p/checkout`);
	});

	test("a thing without an address copies its name as text, and no uri list", () => {
		const data = clipboard();
		setItemCopy(data, withHref(doc));
		expect(data.getData("text/plain")).toBe("Launch plan");
		expect(data.types).not.toContain("text/uri-list");
		expect(refsOfDrop(data)[0]?.id).toBe("d1");
	});

	test("plain text on the clipboard is not taken for a thing", () => {
		const data = clipboard();
		data.setData("text/plain", "hello");
		expect(carriesItems(data)).toBe(false);
		expect(refsOfDrop(data)).toEqual([]);
		expect(data.types).not.toContain(ITEM_DRAG_TYPE);
	});

	test("only web addresses count as links", () => {
		expect(linkOfItem({ type: "doc", id: "d", label: "D", source: {}, data: { href: "/relative" } })).toBeNull();
		expect(linkOfItem({ type: "url", id: "u", label: "U", source: {}, data: { url: "https://example.com" } })).toBe("https://example.com");
	});

	test("nothing to copy writes nothing", () => {
		const data = clipboard();
		expect(setItemCopy(data, [])).toBe(false);
		expect(setItemCopy(null, withHref(doc))).toBe(false);
		expect(data.types).toEqual([]);
	});
});
