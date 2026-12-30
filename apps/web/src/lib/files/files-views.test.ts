import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
import type { FileMoveResult, FileVersion, FileVersions, FolderListing } from "@yard/shared/contract";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { FilesClient } from "./client.ts";
import type { FolderState as FolderStateType } from "./folder.svelte.ts";
import type { FileInspectorState as FileInspectorStateType } from "./inspector.svelte.ts";
import type { FolderRow } from "./listing.ts";
import type { FilesViewState as FilesViewStateType } from "./view-mode.svelte.ts";

/*
 * The Files views (A7, A8, A9): the view picked is kept per project; rename and move refuse a taken name before and
 * after asking the API, and keep the rename open with the reason; the inspector reads the last versions and puts
 * one back. The client is faked: it answers every call, with an empty answer for those a test does not set.
 */

// Nothing here should reach the API: anything that tries is left unanswered rather than thrown.
const silent = () => new Promise(() => {});
mock.module("#lib/api.ts", () => ({ api: { GET: silent, POST: silent, PUT: silent, PATCH: silent, DELETE: silent }, ApiRequestError, settle, unwrap }));

let FolderState: typeof FolderStateType;
let FilesViewState: typeof FilesViewStateType;
let FileInspectorState: typeof FileInspectorStateType;
beforeAll(async () => {
	({ FolderState } = await import("./folder.svelte.ts"));
	({ FilesViewState } = await import("./view-mode.svelte.ts"));
	({ FileInspectorState } = await import("./inspector.svelte.ts"));
});

const entry = (path: string, dir = false) => ({ path, name: path.split("/").pop()!, dir, size: dir ? 0 : 10, mtimeMs: 1 });
const listing = (path: string, entries: ReturnType<typeof entry>[]): FolderListing => ({ path, entries, truncated: false, hidden: false, hiddenCount: 0 }) as FolderListing;

function fakeClient(over: Partial<FilesClient> = {}): FilesClient & { calls: { method: string; args: unknown[] }[] } {
	const calls: { method: string; args: unknown[] }[] = [];
	const answers: Record<string, unknown> = {
		folder: listing("", []),
		move: { moved: [], failed: [] },
		mkdir: { path: "" },
		copies: { path: "", copies: [] },
		versions: { path: "", file: "", versions: [], truncated: false },
		version: { id: "", file: "", exists: false, text: null, size: 0, truncated: false },
		restoreVersion: { ok: true, file: "" },
		trash: { entries: [], keptDays: 30 },
		putInTrash: { trashed: [], failed: [] },
		restore: { restored: [], failed: [] },
	};
	return new Proxy({ calls } as never, {
		get(_target, method: string) {
			if (method === "calls") return calls;
			return async (...args: unknown[]) => {
				calls.push({ method, args });
				const own = (over as Record<string, (...a: unknown[]) => unknown>)[method];
				return own ? own(...args) : answers[method];
			};
		},
	});
}

describe("the view switch", () => {
	test("is kept per project, and ⌘1 to ⌘4 pick it", () => {
		const kept = new Map<string, string>();
		const memory = { get: (p: string) => kept.get(p) ?? null, set: (p: string, m: string) => void kept.set(p, m) };
		let project = "p1";
		const view = new FilesViewState(() => project, { memory });
		expect(view.mode).toBe("list");
		view.set("grid");
		expect(view.mode).toBe("grid");
		expect(kept.get("p1")).toBe("grid");
		project = "p2";
		expect(view.mode).toBe("list");
		expect(view.key({ key: "3", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false })).toBe(true);
		expect(view.mode).toBe("columns");
		expect(view.key({ key: "3", metaKey: true, ctrlKey: false, shiftKey: true, altKey: false })).toBe(false);
		view.set("nonsense");
		expect(view.mode).toBe("columns");
		// A new page reads what was kept.
		const again = new FilesViewState(() => "p1", { memory });
		expect(again.mode).toBe("grid");
	});
});

describe("rename and move", () => {
	const remember = { get: () => false, set: () => {} };
	const rows = () => listing("shed", [entry("shed/plan.ydoc", true), entry("shed/notes.md"), entry("shed/old", true)]);

	test("a taken name keeps the input open with the reason, and the API is not asked", async () => {
		const client = fakeClient({ folder: async () => rows() });
		const folder = new FolderState(() => "p", () => "shed", { client, remember });
		await folder.load();
		folder.startRename("shed/notes.md");
		expect(await folder.commitRename("Plan.ydoc")).toBe(false);
		expect(folder.renaming?.error).toContain("already called");
		expect(client.calls.some((c) => c.method === "move")).toBe(false);
	});

	test("a bundle keeps its suffix; a refusal from the API stays under the input", async () => {
		const moves: unknown[] = [];
		const client = fakeClient({
			folder: async () => rows(),
			move: async (_p: string, m: { from: string; to: string }[]): Promise<FileMoveResult> => {
				moves.push(...m);
				return { moved: [], failed: [{ ...m[0]!, code: "exists", message: "pricing.ydoc is already there." }] };
			},
		});
		const told: string[] = [];
		const folder = new FolderState(() => "p", () => "shed", { client, remember, notify: (t) => void told.push(t) });
		await folder.load();
		folder.startRename("shed/plan.ydoc");
		expect(await folder.commitRename("pricing")).toBe(false);
		expect(moves).toEqual([{ from: "shed/plan.ydoc", to: "shed/pricing.ydoc" }]);
		expect(folder.renaming).toEqual({ path: "shed/plan.ydoc", error: "pricing.ydoc is already there." });
		expect(told).toContain("pricing.ydoc is already there.");
	});

	test("a rename that goes selects the new name", async () => {
		const client = fakeClient({ folder: async () => rows(), move: async (_p: string, m: { from: string; to: string }[]) => ({ moved: m, failed: [] }) });
		const folder = new FolderState(() => "p", () => "shed", { client, remember });
		await folder.load();
		folder.startRename("shed/notes.md");
		expect(await folder.commitRename("draft")).toBe(true);
		expect(folder.renaming).toBeNull();
		expect(folder.selection.ids).toEqual(["shed/draft.md"]);
	});

	test("a move into itself is refused here; only the rest are sent", async () => {
		const sent: unknown[] = [];
		const client = fakeClient({ folder: async () => rows(), move: async (_p: string, m: { from: string; to: string }[]) => (sent.push(...m), { moved: m, failed: [] }) });
		const told: string[] = [];
		const folder = new FolderState(() => "p", () => "shed", { client, remember, notify: (t) => void told.push(t) });
		await folder.load();
		expect(await folder.moveTo("shed/old", ["shed/old", "shed/notes.md"])).toBe(true);
		expect(sent).toEqual([{ from: "shed/notes.md", to: "shed/old/notes.md" }]);
		expect(told[0]).toContain("inside itself");
	});

	test("a new folder takes the next untitled name and starts renaming", async () => {
		const client = fakeClient({ folder: async () => listing("shed", [entry("shed/untitled folder", true)]) });
		const folder = new FolderState(() => "p", () => "shed", { client, remember });
		await folder.load();
		expect(await folder.newFolder()).toBe("shed/untitled folder 2");
		expect(folder.renaming).toEqual({ path: "shed/untitled folder 2", error: null });
	});
});

describe("the inspector's versions", () => {
	const row: FolderRow = { ...entry("shed/plan.ydoc", true), id: "shed/plan.ydoc", kind: "Doc", bundle: true };
	const version = (id: string, date: string, source: FileVersion["source"] = "git"): FileVersion => ({ id, source, path: "shed/plan.ydoc/index.md", message: `v ${id}`, author: "Ada", date, short: id.slice(0, 7), run: null });
	const noText = { load: () => {}, text: () => undefined };

	test("reads the last five, and Restore asks first, then writes and reads again", async () => {
		const asked: unknown[] = [];
		let restored: unknown[] = [];
		const client = fakeClient({
			versions: async (...args: unknown[]): Promise<FileVersions> => (asked.push(args), { path: "shed/plan.ydoc", file: "shed/plan.ydoc/index.md", versions: [version("b".repeat(40), "2026-12-02T00:00:00Z"), version("a".repeat(40), "2026-12-01T00:00:00Z")], truncated: false }),
			restoreVersion: async (...args: unknown[]) => ((restored = args), { ok: true as const, file: "shed/plan.ydoc/index.md" }),
		});
		const told: string[] = [];
		const inspector = new FileInspectorState(() => "p", () => row, { client, text: noText, rawUrl: (_p, path) => `raw:${path}`, notify: (t) => void told.push(t) });
		await inspector.load();
		expect(asked[0]).toEqual(["p", "shed/plan.ydoc", 5]);
		expect(inspector.history.versions.map((v) => v.id[0])).toEqual(["b", "a"]);
		expect(inspector.history.file).toBe("shed/plan.ydoc/index.md");
		expect(inspector.props.map((p) => p.key)).toEqual(["Path", "Kind", "Size", "Modified"]);

		inspector.history.askRestore("a".repeat(40));
		expect(inspector.history.confirm).toBe("a".repeat(40));
		expect(restored).toEqual([]);
		expect(await inspector.history.restore()).toBe(true);
		expect(restored).toEqual(["p", "shed/plan.ydoc", "a".repeat(40)]);
		expect(told[0]).toStartWith("Put back the version from");
		expect(asked.length).toBe(2);
	});

	test("an old runner says it needs an update", async () => {
		const client = fakeClient({
			versions: async () => {
				throw new ApiRequestError(409, "runner_outdated", "update");
			},
		});
		const inspector = new FileInspectorState(() => "p", () => row, { client, text: noText, rawUrl: () => "" });
		await inspector.load();
		expect(inspector.history.outdated).toBe(true);
		expect(inspector.history.error).toContain("update it");
	});
});
