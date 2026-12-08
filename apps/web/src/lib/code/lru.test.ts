// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { Lru } from "./lru.ts";

describe("Lru", () => {
	test("drops the least recently used key over the entry limit", () => {
		const lru = new Lru({ entries: 2, bytes: Infinity });
		expect(lru.set("a", 1)).toEqual([]);
		expect(lru.set("b", 1)).toEqual([]);
		lru.touch("a");
		expect(lru.set("c", 1)).toEqual(["b"]);
		expect(lru.set("d", 1)).toEqual(["a"]);
		expect(lru.size).toBe(2);
	});

	test("drops as many old keys as the byte limit needs, and counts a key stored again once", () => {
		const lru = new Lru({ entries: 10, bytes: 100 });
		lru.set("a", 40);
		lru.set("b", 40);
		lru.set("a", 50);
		expect(lru.bytes).toBe(90);
		expect(lru.set("c", 60)).toEqual(["b", "a"]);
		expect(lru.bytes).toBe(60);
	});

	test("never drops the key just stored, nor one held on to", () => {
		const lru = new Lru({ entries: 1, bytes: 10 });
		lru.set("loading", 0);
		expect(lru.set("huge", 50, (key) => key === "loading")).toEqual([]);
		expect(lru.size).toBe(2);
		expect(lru.set("next", 1)).toEqual(["loading", "huge"]);
	});

	test("forgets a deleted key", () => {
		const lru = new Lru({ entries: 1, bytes: 100 });
		lru.set("a", 30);
		lru.delete("a");
		expect(lru.bytes).toBe(0);
		expect(lru.set("b", 30)).toEqual([]);
	});
});
