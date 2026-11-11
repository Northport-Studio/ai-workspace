// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NavDoc } from "@yard/shared/ui";
import { dragSet } from "./drag-set.ts";

const row = (id: string, kind?: NavDoc["kind"]): NavDoc => ({ id, title: id, href: `/${id}`, icon: "file", ...(kind ? { kind } : {}) }) as NavDoc;
const all = () => true;
const ids = (rows: readonly NavDoc[]) => rows.map((r) => r.id);

describe("dragSet", () => {
	const a = row("a");
	const b = row("b");
	const c = row("c");

	test("a row outside the selection drags alone", () => {
		expect(ids(dragSet(row("x"), [a, b], all))).toEqual(["x"]);
	});

	test("one row selected drags alone", () => {
		expect(ids(dragSet(a, [a], all))).toEqual(["a"]);
	});

	test("a selected row drags the whole selection, itself first, the rest in order", () => {
		expect(ids(dragSet(b, [a, b, c], all))).toEqual(["b", "a", "c"]);
	});

	test("rows of another kind stay out", () => {
		const proto = row("p", "prototype");
		expect(ids(dragSet(a, [a, proto, c], all))).toEqual(["a", "c"]);
		expect(ids(dragSet(proto, [a, proto, c], all))).toEqual(["p"]);
	});

	test("rows that cannot be dragged stay out", () => {
		expect(ids(dragSet(a, [a, b, c], (r) => r.id !== "b"))).toEqual(["a", "c"]);
	});
});
