// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { addPin, canPin, movePin, pinKey, refOfPin, refPinKey, removePin } from "./pins.ts";

const doc = { kind: "doc", id: "d1", label: "Doc" } as const;
const proto = { kind: "prototype", id: "p1", label: "Proto", boardId: "b" } as const;
const file = { kind: "file", id: "uploads/a.png", path: "uploads/a.png", label: "a.png" } as const;

describe("pins", () => {
	test("add dedupes and keeps the first place", () => {
		const one = addPin([], doc);
		expect(addPin(addPin(one, proto), doc).map(pinKey)).toEqual(["doc:d1", "prototype:p1"]);
	});
	test("add at an index", () => {
		expect(addPin(addPin([], doc), proto, 0).map(pinKey)).toEqual(["prototype:p1", "doc:d1"]);
	});
	test("a file is keyed by its path", () => {
		expect(refPinKey(file)).toBe("file:uploads/a.png");
		expect(addPin([], file).map(pinKey)).toEqual(["file:uploads/a.png"]);
	});
	test("remove and move", () => {
		const list = addPin(addPin(addPin([], doc), proto), file);
		expect(removePin(list, proto).map(pinKey)).toEqual(["doc:d1", "file:uploads/a.png"]);
		expect(movePin(list, file, 0).map(pinKey)).toEqual(["file:uploads/a.png", "doc:d1", "prototype:p1"]);
		expect(movePin(list, { kind: "doc", id: "gone" }, 0)).toHaveLength(3);
	});
	test("a repository is pinned by its id and keeps it as repoId", () => {
		const repo = { kind: "repo", id: "r1", repoId: "r1", label: "web" } as const;
		const [pin] = addPin([], repo);
		expect(pinKey(pin!)).toBe("repo:r1");
		expect(refOfPin(pin!).repoId).toBe("r1");
	});
	test("unpinnable kinds", () => {
		expect(canPin({ kind: "chat" })).toBe(false);
		expect(addPin([], { kind: "chat", id: "c", label: "c" })).toEqual([]);
	});
});
