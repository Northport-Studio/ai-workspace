// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
import { conflictOf, conflictRows, filesAsk, kindToken, withoutParams } from "./landing.ts";
import { parseFilesPath } from "./listing.ts";

const q = (s: string) => new URLSearchParams(s);

describe("an old address's query, on the Files page it lands on (A77)", () => {
	test("/w/<ws>/search?q= lands on the top with ?q=, which searches the contents", () => {
		expect(filesAsk(q("q=login bug"), "")).toEqual({ filter: null, search: "login bug", used: ["q"] });
	});

	test("/w/<ws>/everything?kind=&q=&dir= fills the folder's filter bar", () => {
		expect(filesAsk(q("kind=doc&q=plan"), "src/app")).toEqual({ filter: "kind:doc plan", search: null, used: ["kind", "q"] });
		expect(filesAsk(q("kind=doc"), "")).toEqual({ filter: "kind:doc", search: null, used: ["kind"] });
		expect(filesAsk(q("q=plan"), "docs")).toEqual({ filter: "plan", search: null, used: ["q"] });
		expect(filesAsk(q("kind=tag:release notes&q=x"), "").filter).toBe("tag:release-notes x");
	});

	test("a kind no folder row has narrows nothing, and the params still leave the address", () => {
		expect(filesAsk(q("kind=chat"), "")).toEqual({ filter: null, search: null, used: ["kind"] });
		expect(filesAsk(q("kind=chat&q=plan"), "").filter).toBe("plan");
		expect(filesAsk(q(""), "")).toEqual({ filter: null, search: null, used: [] });
	});

	test("Everything's kind chips as filter tokens", () => {
		expect(kindToken("files")).toBe("kind:upload");
		expect(kindToken("item")).toBe("kind:task");
		expect(kindToken("folder")).toBe("kind:folder");
		expect(kindToken("tag:")).toBeNull();
		expect(kindToken(null)).toBeNull();
	});

	test("the params used leave the address, the rest stay as written", () => {
		const url = new URL("http://x/north/ACME/files/src?kind=doc&q=plan&terminal#top");
		expect(withoutParams(url, ["kind", "q"])).toBe("/north/ACME/files/src?terminal#top");
		expect(withoutParams(new URL("http://x/a?q=1"), ["q"])).toBe("/a");
	});
});

describe("~conflicts, where /w/<ws>/conflicts?id= lands", () => {
	test("is a side view of Files", () => {
		expect(parseFilesPath("~conflicts")).toEqual({ view: "conflicts" });
	});

	test("?id= opens that conflict on ~conflicts; ?conflict= opens it anywhere", () => {
		expect(conflictOf(q("id=cf1"), true)).toBe("cf1");
		expect(conflictOf(q("id=cf1"), false)).toBeNull();
		expect(conflictOf(q("conflict=cf2"), false)).toBe("cf2");
		expect(conflictOf(q(""), true)).toBeNull();
	});

	const conflict = (over: Partial<FileConflict>): FileConflict =>
		({
			id: "cf1",
			workspaceId: "ws1",
			container: "c",
			path: "docs/plan.md",
			title: "",
			kind: "text",
			source: "save",
			ours: { kind: "person", name: "Ana" },
			theirs: { kind: "agent", name: "fix-login" },
			status: "open",
			createdAt: "2026-01-01T00:00:00Z",
			...over,
		}) as FileConflict;

	test("lists the open ones, newest first, with who wrote each side", () => {
		const rows = conflictRows([
			conflict({}),
			conflict({ id: "cf2", path: "top.png", kind: "image", source: "sync", createdAt: "2026-02-01T00:00:00Z" }),
			conflict({ id: "cf3", status: "resolved" as FileConflict["status"] }),
		]);
		expect(rows.map((r) => r.id)).toEqual(["cf2", "cf1"]);
		expect(rows[1]).toMatchObject({ name: "plan.md", folder: "docs", sides: "Ana and agent fix-login", source: "Two saves" });
		expect(rows[0]).toMatchObject({ name: "top.png", folder: "", source: "Sync between machines" });
	});
});
