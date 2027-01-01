// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Item, ItemDescription } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { ItemDescriptionState } from "./description.svelte.ts";

const at = "2027-01-01T10:00:00.000Z";
const version = (body: string, v: number): ItemDescription => ({ body, version: v, updatedAt: at, updatedBy: { id: "u1", name: "Ada" }, via: "web" });

function setup(start: ItemDescription | null, opts: { conflictOnce?: boolean; canEdit?: boolean } = {}) {
	let current = start;
	let conflict = !!opts.conflictOnce;
	const calls: string[] = [];
	const state = new ItemDescriptionState(
		{
			async save(id, body, base) {
				calls.push(`save ${id} ${base} ${body}`);
				if (conflict) {
					conflict = false;
					current = version("Theirs", (current?.version ?? 0) + 1);
					throw Object.assign(new Error("changed"), { code: "description_conflict" });
				}
				current = version(body, (current?.version ?? 0) + 1);
				return {} as Item;
			},
			async refresh() {
				calls.push("refresh");
			},
		},
		() => ({ itemId: "itm_1", description: current, canEdit: opts.canEdit ?? true }),
	);
	return { state, calls };
}

describe("item description", () => {
	test("a long description reads folded until Show more", () => {
		const { state } = setup(version(Array.from({ length: 12 }, (_, i) => `Line ${i}`).join("\n"), 2));
		expect(state.long).toBe(true);
		expect(state.folded).toBe(true);
		state.toggle();
		expect(state.folded).toBe(false);
		expect(setup(version("Short", 1)).state.long).toBe(false);
	});

	test("Edit opens a copy in the editor; Save sends the Markdown over the version it started from", async () => {
		const { state, calls } = setup(version("# Plan\n\nSweep first.", 3));
		state.edit();
		expect(state.editing).toBe(true);
		expect(state.markdown()).toContain("Sweep first.");
		applyMarkdownToFragment(state.fragment!, "# Plan\n\nSweep, then sort.");
		expect(await state.save()).toBe(true);
		expect(calls).toEqual(["save itm_1 3 # Plan\n\nSweep, then sort.", "refresh"]);
		expect(state.editing).toBe(false);
	});

	test("a newer version saved meanwhile: the editor keeps the text, and Save again goes over the newer one", async () => {
		const { state, calls } = setup(version("Mine", 1), { conflictOnce: true });
		state.edit();
		applyMarkdownToFragment(state.fragment!, "Mine, changed");
		expect(await state.save()).toBe(false);
		expect(state.conflict).toBe(true);
		expect(state.editing).toBe(true);
		expect(state.markdown()).toBe("Mine, changed");
		expect(await state.save()).toBe(true);
		expect(calls.filter((c) => c.startsWith("save")).map((c) => c.split(" ")[2])).toEqual(["1", "2"]);
	});

	test("no description: Add opens an empty editor; a read-only page cannot edit", () => {
		const { state } = setup(null);
		expect(state.text).toBe("");
		state.edit();
		expect(state.markdown()).toBe("");
		const ro = setup(version("x", 1), { canEdit: false }).state;
		ro.edit();
		expect(ro.editing).toBe(false);
	});
});
