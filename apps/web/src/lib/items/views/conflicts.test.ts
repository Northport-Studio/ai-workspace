// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
import { conflictFilesHref, conflictsLead, itemConflicts, type ConflictsProject } from "./conflicts.ts";

const conflict = (over: Partial<FileConflict>): FileConflict =>
	({
		id: "cf1",
		workspaceId: "p1",
		container: "fix-login",
		path: "src/login.ts",
		title: "",
		kind: "text",
		source: "save",
		blockId: null,
		ours: { kind: "person", name: "Ana" },
		theirs: { kind: "agent", name: "fix-login" },
		hasBase: true,
		status: "open",
		resolution: null,
		resolvedBy: null,
		resolvedAt: null,
		createdAt: "2026-12-01T10:00:00Z",
		...over,
	}) as FileConflict;

const projects: ConflictsProject[] = [
	{ id: "p1", key: "WEB", name: "Web" },
	{ id: "p2", key: "API", name: "Api" },
];

describe("Items › Conflicts", () => {
	const rows = itemConflicts({
		org: "acme",
		projects,
		conflicts: {
			p1: [
				conflict({}),
				conflict({ id: "cf2", container: null, path: "README.md", source: "sync", createdAt: "2026-12-03T10:00:00Z" }),
				conflict({ id: "cf3", status: "resolved" as FileConflict["status"], createdAt: "2026-12-09T10:00:00Z" }),
			],
			p2: [conflict({ id: "cf4", workspaceId: "p2", container: "gone", path: "a/b/c.png", kind: "image", createdAt: "2026-12-02T10:00:00Z" })],
		},
		containers: { p1: [{ id: "ctr_1", slug: "fix-login", title: "Fix the login" }], p2: [] },
	});

	test("lists the open conflicts of every project, newest first", () => {
		expect(rows.map((r) => r.id)).toEqual(["cf2", "cf4", "cf1"]);
		expect(rows.map((r) => r.projectName)).toEqual(["Web", "Api", "Web"]);
	});

	test("names the item by its container's title, and the file as Files › Conflicts does", () => {
		const first = rows.find((r) => r.id === "cf1")!;
		expect(first.item).toEqual({ title: "Fix the login", ref: "ctr_1" });
		expect(first).toMatchObject({ name: "login.ts", folder: "src", sides: "Ana and agent fix-login", source: "Two saves" });
		// A container the view has not read (closed since) is named by its slug, which the item page resolves too.
		expect(rows.find((r) => r.id === "cf4")!.item).toEqual({ title: "gone", ref: "gone" });
		expect(rows.find((r) => r.id === "cf2")!.item).toBeNull();
	});

	test("an item's conflict opens its Changes tab; the project's own files' opens in Files", () => {
		const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
		expect(byId.cf1!.href).toBe("/acme/WEB/items/ctr_1?tab=changes&conflict=cf1");
		expect(byId.cf4!.href).toBe("/acme/API/items/gone?tab=changes&conflict=cf4");
		expect(byId.cf2!.href).toBe("/acme/WEB/files?conflict=cf2");
		expect(byId.cf1!.filesHref).toBe(conflictFilesHref("acme", "WEB", "cf1"));
		expect(conflictFilesHref("acme", "WEB", "a b")).toBe("/acme/WEB/files?conflict=a%20b");
	});

	test("the lead counts files and places", () => {
		expect(conflictsLead(rows)).toBe("3 files in 3 places wait for someone to pick what stays.");
		expect(conflictsLead(rows.filter((r) => r.id === "cf1"))).toBe("1 file in 1 item waits for someone to pick what stays.");
		expect(conflictsLead(rows.filter((r) => r.id === "cf2"))).toBe("1 file in the project's files waits for someone to pick what stays.");
	});

	test("nothing open, nothing listed", () => {
		expect(itemConflicts({ org: "acme", projects, conflicts: {}, containers: {} })).toEqual([]);
	});
});

describe("ScopeConflicts", () => {
	test("follows one list per project; loaded once all are, the first error shown, the teardown stops them all", async () => {
		const { ScopeConflicts } = await import("./conflicts.svelte.ts");
		const stopped: string[] = [];
		const lists: Record<string, { list: FileConflict[]; loaded: boolean; error: string | null; start: () => () => void }> = {};
		const scope = new ScopeConflicts(
			() => projects,
			(id) => (lists[id] = { list: id === "p1" ? [conflict({})] : [], loaded: id === "p1", error: id === "p2" ? "offline" : null, start: () => () => void stopped.push(id) }),
		);
		expect(scope.loaded).toBe(false);
		const stop = scope.follow();
		expect(Object.keys(lists)).toEqual(["p1", "p2"]);
		expect(scope.byProject.p1!.map((c) => c.id)).toEqual(["cf1"]);
		expect(scope.loaded).toBe(false);
		expect(scope.error).toBe("offline");
		stop();
		expect(stopped).toEqual(["p1", "p2"]);
	});
});
