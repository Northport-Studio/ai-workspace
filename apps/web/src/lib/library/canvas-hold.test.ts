// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { CanvasHost } from "#lib/canvas/host.ts";
import { holdCanvas, KEEP_MS } from "./canvas-hold.ts";

function fake(): { make: () => CanvasState; made: { destroyed: boolean }[] } {
	const made: { destroyed: boolean }[] = [];
	return {
		made,
		make: () => {
			const state = { destroyed: false, destroy: () => void (state.destroyed = true) };
			made.push(state);
			return state as unknown as CanvasState;
		},
	};
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("holdCanvas", () => {
	test("the next page of the library takes over the state the last one let go", async () => {
		const host = { docId: "ws:1" } as CanvasHost;
		const { make, made } = fake();
		const docPage = holdCanvas(host, false, make);
		docPage.release();
		const prototype = holdCanvas(host, false, make);
		expect(prototype.state).toBe(docPage.state);
		expect(made).toHaveLength(1);
		await wait(KEEP_MS + 50);
		expect(made[0]!.destroyed).toBe(false);
		prototype.release();
		await wait(KEEP_MS + 50);
		expect(made[0]!.destroyed).toBe(true);
		expect(holdCanvas(host, false, make).state).not.toBe(docPage.state);
	});

	test("another document or right to edit gets a state of its own", () => {
		const host = { docId: "ws:1" } as CanvasHost;
		const { make, made } = fake();
		const a = holdCanvas(host, false, make);
		const b = holdCanvas(host, true, make);
		const c = holdCanvas({ docId: "sheet:1:2" } as CanvasHost, false, make);
		expect(new Set([a.state, b.state, c.state]).size).toBe(3);
		expect(made).toHaveLength(3);
		for (const held of [a, b, c]) held.release();
	});

	test("releasing twice counts once", async () => {
		const host = { docId: "ws:1" } as CanvasHost;
		const { make, made } = fake();
		const one = holdCanvas(host, false, make);
		const two = holdCanvas(host, false, make);
		one.release();
		one.release();
		await wait(KEEP_MS + 50);
		expect(made[0]!.destroyed).toBe(false);
		two.release();
	});
});
