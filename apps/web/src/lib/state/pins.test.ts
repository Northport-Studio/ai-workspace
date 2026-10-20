// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { addPin, canPin, movePin, pinKey, refOfPin, refPinKey, removePin } from "./pins.ts";

const doc = { kind: "doc", id: "d1", label: "Doc" } as const;
const proto = { kind: "prototype", id: "p1", label: "Proto", sheetId: null } as const;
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
	test("a branch and a pull request of one repository are pins of their own, and keep their ref", () => {
		const base = { kind: "repo", id: "r1", repoId: "r1", label: "web" } as const;
		const branch = { ...base, label: "web@feat/x", ref: { type: "branch", name: "feat/x" } } as const;
		const pull = { ...base, label: "web#12", ref: { type: "pr", name: "feat/x", number: 12 } } as const;
		const list = addPin(addPin(addPin([], base), branch), pull);
		expect(list.map(pinKey)).toEqual(["repo:r1", "repo:r1@branch:feat/x", "repo:r1@pr:12"]);
		expect(refOfPin(list[1]!).ref).toEqual({ type: "branch", name: "feat/x" });
		expect(removePin(list, branch).map(pinKey)).toEqual(["repo:r1", "repo:r1@pr:12"]);
	});
	test("a file of a repository is told from a workspace file of the same path", () => {
		const inRepo = { kind: "file", id: "r1:src/a.ts", repoId: "r1", path: "src/a.ts", label: "a.ts", ref: { type: "branch", name: "main" } } as const;
		const own = { kind: "file", id: "src/a.ts", path: "src/a.ts", label: "a.ts" } as const;
		const list = addPin(addPin([], inRepo), own);
		expect(list.map(pinKey)).toEqual(["file:r1:src/a.ts", "file:src/a.ts"]);
		expect(refPinKey(inRepo)).toBe("file:r1:src/a.ts");
		expect(refOfPin(list[0]!)).toMatchObject({ kind: "file", repoId: "r1", path: "src/a.ts", ref: { name: "main" } });
	});
	test("unpinnable kinds", () => {
		expect(canPin({ kind: "chat" })).toBe(false);
		expect(addPin([], { kind: "chat", id: "c", label: "c" })).toEqual([]);
	});
});
