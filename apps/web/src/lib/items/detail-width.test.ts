// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { DetailWidth } from "./detail-width.svelte.ts";

function memory(seed: Record<string, string> = {}) {
	const data = new Map(Object.entries(seed));
	return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

describe("the open item's width beside the list", () => {
	test("is kept in this browser until it is reset", () => {
		const store = memory();
		const first = new DetailWidth(store);
		expect(first.at(1200)).toBe(460);
		first.set(700);
		expect(new DetailWidth(store).at(1200)).toBe(700);
		first.reset();
		expect(new DetailWidth(store).at(1200)).toBe(460);
	});

	test("leaves the list its room in a narrower page, and comes back in a wide one", () => {
		const width = new DetailWidth(memory({ "yard:items-detail": "900" }));
		expect(width.at(1000)).toBe(640);
		expect(width.at(1400)).toBe(900);
		expect(width.at(600)).toBe(300);
	});

	test("something else in storage is the default", () => {
		expect(new DetailWidth(memory({ "yard:items-detail": "wide" })).at(1200)).toBe(460);
	});
});
