// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ITEM_DRAG_TYPE } from "@yard/shared/ui/dnd/item.ts";
import { entityOfItem } from "@yard/shared/ui/dnd/entity.ts";
import { entityKey } from "@yard/shared/entity";
import { dragRow, rowDragItem, rowHref } from "./row-drag.ts";

const row = { id: "feedback:fbe_1", kind: "feedback", components: { Title: { data: { text: "Dark mode" } }, Preview: { data: { href: "/feedback?entry=fbe_1" } } } };

describe("a peek's row on a drag", () => {
	test("an entity row drags as its key, which a ticket reads back", () => {
		const item = rowDragItem(row)!;
		expect(item).toMatchObject({ type: "entity", id: "feedback:fbe_1", label: "Dark mode" });
		const entity = entityOfItem(item)!;
		expect(entityKey(entity)).toBe("feedback:fbe_1");
	});

	test("a task keeps its key too", () => {
		const entity = entityOfItem(rowDragItem({ id: "task:t_1", kind: "task", components: { Title: { data: { text: "Fix" } } } })!)!;
		expect(entityKey(entity)).toBe("task:t_1");
	});

	test("anything else drags nothing", () => {
		expect(rowDragItem({ name: "x" })).toBeNull();
		expect(rowDragItem("text")).toBeNull();
		const set: Record<string, string> = {};
		dragRow({ name: "x" }, { setData: (t: string, v: string) => (set[t] = v) } as unknown as DataTransfer);
		expect(set[ITEM_DRAG_TYPE]).toBeUndefined();
	});

	test("a row opens at its preview", () => {
		expect(rowHref(row)).toBe("/feedback?entry=fbe_1");
		expect(rowHref({ href: "/c/x" })).toBe("/c/x");
		expect(rowHref({ id: "x" })).toBeNull();
	});
});
