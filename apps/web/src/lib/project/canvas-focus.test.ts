// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { CanvasFocus, type FocusTarget } from "./canvas-focus.svelte.ts";

function canvas(ready: boolean, blocks: string[]) {
	const focused: string[] = [];
	const target: FocusTarget & { ready: boolean; blocks: string[] } = {
		ready,
		blocks,
		canFocus(id) {
			return this.ready && this.blocks.includes(id);
		},
		focus: (id) => focused.push(id),
	};
	return { target, focused };
}

describe("Show on canvas", () => {
	test("a canvas on screen with the block shows it at once and forgets the request", () => {
		const focus = new CanvasFocus();
		const c = canvas(true, ["b1"]);
		expect(focus.ask("atlas", "b1", c.target)).toBe(true);
		expect(c.focused).toEqual(["b1"]);
		expect(focus.request).toBeNull();
	});

	test("asked from another page, the block is shown once the canvas is bound and synced, and only once", () => {
		const focus = new CanvasFocus();
		expect(focus.ask("atlas", "b1", null)).toBe(false);
		expect(focus.request).toEqual({ project: "atlas", blockId: "b1" });
		const c = canvas(false, []);
		// Bound, not synced yet.
		expect(focus.apply("atlas", c.target)).toBe(false);
		c.target.ready = true;
		// Synced, the block not arrived yet.
		expect(focus.apply("atlas", c.target)).toBe(false);
		c.target.blocks = ["b1"];
		expect(focus.apply("atlas", c.target)).toBe(true);
		expect(c.focused).toEqual(["b1"]);
		expect(focus.request).toBeNull();
		expect(focus.apply("atlas", c.target)).toBe(false);
		expect(c.focused).toEqual(["b1"]);
	});

	test("another project's canvas does not take the request", () => {
		const focus = new CanvasFocus();
		focus.ask("atlas", "b1");
		const other = canvas(true, ["b1"]);
		expect(focus.apply("north", other.target)).toBe(false);
		expect(other.focused).toEqual([]);
		expect(focus.request?.blockId).toBe("b1");
	});

	test("a later request replaces the waiting one; clear drops it", () => {
		const focus = new CanvasFocus();
		focus.ask("atlas", "b1");
		focus.ask("atlas", "b2");
		expect(focus.request?.blockId).toBe("b2");
		focus.clear();
		expect(focus.apply("atlas", canvas(true, ["b2"]).target)).toBe(false);
	});
});
