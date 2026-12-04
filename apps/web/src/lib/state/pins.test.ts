// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NavPin } from "@yard/shared/contract";
import { addPin, blockHome, canPin, movePin, pinKey, refOfPin, refPinKey, removePin, resolvePins, type PinTarget } from "./pins.ts";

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
		// Down: the gap after the next pin, and the end.
		expect(movePin(list, doc, 2).map(pinKey)).toEqual(["prototype:p1", "doc:d1", "file:uploads/a.png"]);
		expect(movePin(list, doc, 3).map(pinKey)).toEqual(["prototype:p1", "file:uploads/a.png", "doc:d1"]);
		expect(movePin(list, doc, 1).map(pinKey)).toEqual(["doc:d1", "prototype:p1", "file:uploads/a.png"]);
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

describe("resolvePins", () => {
	const docPin: NavPin = { kind: "doc", id: "d1", label: "Doc", sheetId: "old-tab" };
	const blockPin: NavPin = { kind: "block", id: "b1", label: "Note", sheetId: "old-tab", blockType: "note" };
	const archived: NavPin = { kind: "prototype", id: "p1", label: "Proto", sheetId: null };
	const gone: NavPin = { kind: "doc", id: "d-gone", label: "Gone" };
	const filePin: NavPin = { kind: "file", id: "a.png", path: "a.png", label: "a.png" };
	const library: Record<string, { sheetId: string | null; archived?: boolean }> = { d1: { sheetId: null }, p1: { sheetId: null, archived: true } };
	const find = (pin: NavPin): PinTarget<string> => {
		if (pin.kind === "block") {
			const home = blockHome(pin, false, true);
			return home === "pending" || "missing" in home ? home : { row: `block:${pin.id}`, sheetId: home.sheetId };
		}
		if (pin.kind === "file") return { row: `file:${pin.path}` };
		const row = library[pin.id];
		if (!row) return { missing: "gone" };
		if (row.archived) return { missing: "archived" };
		return { row: `${pin.kind}:${pin.id}`, sheetId: row.sheetId };
	};

	test("a doc pinned on a merged board tab resolves to the doc's home", () => {
		const { live, corrected } = resolvePins([docPin], find);
		expect(live).toEqual([{ pin: { ...docPin, sheetId: null }, row: "doc:d1" }]);
		expect(corrected).toEqual([{ ...docPin, sheetId: null }]);
	});
	test("a block pinned on a merged board tab resolves to the workspace's document", () => {
		const { live, corrected } = resolvePins([blockPin], find);
		expect(live[0]!.pin.sheetId).toBeNull();
		expect(corrected?.[0]?.sheetId).toBeNull();
	});
	test("archived and deleted targets are missing, not live", () => {
		const { live, missing } = resolvePins([archived, gone, filePin], find);
		expect(live.map((entry) => entry.row)).toEqual(["file:a.png"]);
		expect(missing).toEqual([
			{ pin: archived, reason: "archived" },
			{ pin: gone, reason: "gone" },
		]);
	});
	test("order is kept, and nothing is corrected when every pin names its document", () => {
		const right: NavPin = { ...docPin, sheetId: null };
		const { live, corrected } = resolvePins([filePin, right], find);
		expect(live.map((entry) => entry.row)).toEqual(["file:a.png", "doc:d1"]);
		expect(corrected).toBeNull();
	});
	test("a pin whose list is not read yet is neither live nor missing", () => {
		const { live, missing, corrected } = resolvePins([docPin], () => "pending");
		expect([live, missing, corrected]).toEqual([[], [], null]);
	});
});

describe("blockHome", () => {
	test("the document the pin names, while it is there", () => {
		expect(blockHome({ sheetId: "s1" }, true, false)).toEqual({ sheetId: "s1" });
	});
	test("the workspace's document when the named one is gone and it has the block", () => {
		expect(blockHome({ sheetId: "s1" }, false, true)).toEqual({ sheetId: null });
	});
	test("gone when neither has it, pending while the sheets are not read", () => {
		expect(blockHome({ sheetId: "s1" }, false, false)).toEqual({ missing: "gone" });
		expect(blockHome({ sheetId: "s1" }, false, undefined)).toEqual({ missing: "gone" });
		expect(blockHome({ sheetId: "s1" }, undefined, true)).toBe("pending");
	});
});
