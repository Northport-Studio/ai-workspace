// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { Block } from "@yard/shared/canvas";
import { authorsOf, blockAuthor, needsMembers } from "./ownership.ts";

const members = [
	{ id: "u-noor", name: "Noor Haddad" },
	{ id: "u-alex", name: "Alex Kim" },
	{ id: "u-sam1", name: "Sam Ortiz" },
	{ id: "u-sam2", name: "Sam Lee" },
];

describe("who made a block", () => {
	test("a block's own user id wins", () => {
		expect(blockAuthor({ by: "Noor", byId: "u-other" }, members)).toBe("u-other");
	});

	test("an older block is matched by first name only when exactly one member has it", () => {
		expect(blockAuthor({ by: "Noor" }, members)).toBe("u-noor");
		expect(blockAuthor({ by: "alex" }, members)).toBe("u-alex");
		expect(blockAuthor({ by: "Sam" }, members)).toBeNull();
		expect(blockAuthor({ by: "Priya" }, members)).toBeNull();
		expect(blockAuthor({ by: "Noor" }, null)).toBeNull();
	});

	test("the agent's blocks have no author", () => {
		expect(blockAuthor({ by: "Agent" }, members)).toBeNull();
		expect(blockAuthor({}, members)).toBeNull();
		expect(needsMembers([{ by: "Agent" }, { by: "Noor", byId: "u-noor" }])).toBe(false);
		expect(needsMembers([{ by: "Noor" }])).toBe(true);
	});
});

describe("the authors of a canvas", () => {
	test("one person plus the agent is one author: no markers", () => {
		const blocks = [{ by: "Noor", byId: "u-noor" }, { by: "Agent" }, { by: "Noor" }];
		expect([...authorsOf(blocks, members)]).toEqual(["u-noor"]);
	});

	test("two people, one of them only on older blocks, are two", () => {
		const blocks = [{ by: "Noor", byId: "u-noor" }, { by: "Alex" }, { by: "Sam" }];
		expect(authorsOf(blocks, members)).toEqual(new Set(["u-noor", "u-alex"]));
	});
});

describe("stored blocks", () => {
	test("a new block keeps byId, and an older one without it still validates", () => {
		const base = { id: "blk_aaaaaaaaaaaaaaaaaaaaaaaaaa", type: "note", x: 0, y: 0, w: 280, title: "Hi", by: "Noor" };
		expect(Block.parse({ ...base, byId: "u-noor" }).byId).toBe("u-noor");
		expect(Block.parse(base).byId).toBeUndefined();
		// A malformed value is dropped rather than refusing the whole block.
		expect(Block.parse({ ...base, byId: 42 }).byId).toBeUndefined();
	});
});
