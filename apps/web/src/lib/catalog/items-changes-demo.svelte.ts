/**
 * The item's Changes tab in the catalog (W15): a worktree with two changed files, a comment thread on a line (one sent
 * to the agent), a new comment being written, and a file two writers changed, open in the conflict view. Nothing
 * reaches the API: git, the comments and the conflict are stand-ins.
 */
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { WorktreeGit } from "#lib/code/git.svelte.ts";
import type { CommentThread } from "#lib/comments/comments.svelte.ts";
import type { FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
import { ConflictReview, type FileConflictDetail } from "#lib/conflicts/review.svelte.ts";
import { ItemChanges, type ChangesRepo } from "#lib/items/changes.svelte.ts";
import { DiffReview } from "#lib/project/diff-review.svelte.ts";

const NOW = Date.parse("2026-12-30T10:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

const REPO: ChangesRepo = { linkId: "l-web", slug: "web", mode: "worktree", additions: 14, deletions: 4, dirty: 2, commits: 3 };

const RAW: Record<string, string> = {
	"src/lib/items/bulk.ts": [
		"diff --git a/src/lib/items/bulk.ts b/src/lib/items/bulk.ts",
		"--- a/src/lib/items/bulk.ts",
		"+++ b/src/lib/items/bulk.ts",
		"@@ -8,9 +8,14 @@ export class BulkSelect {",
		" \treadonly keys = new SvelteSet<string>();",
		" ",
		"-\ttoggle(key: string) {",
		"-\t\tthis.keys.has(key) ? this.keys.delete(key) : this.keys.add(key);",
		"+\t/** X toggles one; ⇧X selects the range from the last one ticked. */",
		"+\ttoggle(key: string, range = false) {",
		"+\t\tif (range && this.#last) return this.#range(this.#last, key);",
		"+\t\tif (!this.keys.delete(key)) this.keys.add(key);",
		"+\t\tthis.#last = key;",
		" \t}",
		" ",
		" \tclear() {",
		" \t\tthis.keys.clear();",
		"+\t\tthis.#last = null;",
		" \t}",
		" }",
	].join("\n"),
	"src/lib/items/ItemsList.svelte": [
		"diff --git a/src/lib/items/ItemsList.svelte b/src/lib/items/ItemsList.svelte",
		"--- a/src/lib/items/ItemsList.svelte",
		"+++ b/src/lib/items/ItemsList.svelte",
		"@@ -40,4 +40,6 @@",
		" \tfunction keydown(event: KeyboardEvent) {",
		"-\t\tif (event.key === \"x\") list.toggle(focused);",
		"+\t\tif (event.key === \"x\" || event.key === \"X\") {",
		"+\t\t\tlist.toggle(focused, event.shiftKey);",
		"+\t\t}",
		" \t}",
	].join("\n"),
};

function demoGit(): WorktreeGit {
	const files = [
		{ path: "src/lib/items/bulk.ts", status: "M", additions: 7, deletions: 2, binary: false },
		{ path: "src/lib/items/ItemsList.svelte", status: "M", additions: 3, deletions: 1, binary: false },
		{ path: "src/lib/items/tabs.ts", status: "U", additions: 4, deletions: 1, binary: false },
	];
	const open = new SvelteSet<string>(["src/lib/items/bulk.ts"]);
	const diffs = new SvelteMap<string, { lines: never[]; raw: string; truncated: boolean; loading: boolean; error: string | null }>();
	for (const [path, raw] of Object.entries(RAW)) diffs.set(path, { lines: [], raw, truncated: false, loading: false, error: null });
	const git = {
		files,
		open,
		diffs,
		selected: "uncommitted",
		commits: [{ sha: "a1b2c3d", short: "a1b2c3d", subject: "Bulk select with ⇧X" }],
		commitItems: [],
		dirty: 2,
		loaded: true,
		error: null,
		conflicted: [],
		canResolveByHand: false,
		start: () => () => {},
		select: () => {},
		toggleFile: (path: string) => (open.has(path) ? open.delete(path) : open.add(path)),
	};
	return git as unknown as WorktreeGit;
}

function thread(id: string, line: number, side: "old" | "new", quote: string, body: string, sent: boolean): CommentThread {
	return {
		id,
		workspaceId: "ws-demo",
		containerId: "c-demo",
		anchor: { kind: "diff", repo: "web", path: "src/lib/items/bulk.ts", line, side, quote },
		resolved: false,
		resolvedBy: null,
		createdAt: ago(sent ? 40 : 12),
		comments: [{ id: `${id}-1`, author: { id: "u-mira", name: "Mira Holt" }, body, createdAt: ago(sent ? 40 : 12), editedAt: null, deleted: false, attachments: [] }],
		sent: sent ? { at: ago(30), agent: "Claude Code", by: { id: "u-mira", name: "Mira Holt" } } : null,
	} as unknown as CommentThread;
}

function demoReview(composing: boolean): DiffReview {
	const review = new DiffReview({ workspaceId: "ws-demo", container: { id: "c-demo", slug: "bulk-select" }, agent: () => "Claude Code", ask: async () => true, toast: () => {}, me: () => "u-mira" });
	review.comments.threads = [
		thread("t-range", 11, "new", "\t\tif (range && this.#last) return this.#range(this.#last, key);", "The range should include both ends, and keep the order of the list, not of the clicks.", false),
		thread("t-last", 19, "new", "\t\tthis.#last = null;", "Also clear the last one when the filter changes.", true),
	];
	if (composing) review.composing = { kind: "diff", repo: "web", path: "src/lib/items/bulk.ts", line: 13, side: "new", quote: "\t\tthis.#last = key;" };
	review.start = () => () => {};
	return review;
}

const CONFLICT: FileConflict = {
	id: "fc-tabs",
	workspaceId: "ws-demo",
	container: "bulk-select",
	path: "src/lib/items/tabs.ts",
	title: "tabs.ts",
	kind: "text",
	status: "open",
	createdAt: ago(8),
} as unknown as FileConflict;

const BASE = ["export const ITEM_TABS = [", '\t"conversation",', '\t"plan",', '\t"changes",', "] as const;", ""].join("\n");
const OURS = ["export const ITEM_TABS = [", '\t"conversation",', '\t"plan",', '\t"changes",', '\t"outputs",', "] as const;", ""].join("\n");
const THEIRS = ["export const ITEM_TABS = [", '\t"conversation",', '\t"plan",', '\t"changes",', '\t"preview",', "] as const;", ""].join("\n");

function demoConflict(): ConflictReview {
	const review = new ConflictReview("ws-demo", CONFLICT.id);
	review.detail = {
		...CONFLICT,
		source: "save",
		blockId: null,
		ours: { kind: "person", name: "Mira Holt" },
		theirs: { kind: "agent", name: "Claude Code" },
		hasBase: true,
		resolution: null,
		resolvedBy: null,
		resolvedAt: null,
		text: { base: BASE, ours: OURS, theirs: THEIRS },
		proposal: null,
	} as unknown as FileConflictDetail;
	review.loading = false;
	review.load = async () => {};
	return review;
}

/** The Changes tab as `view` asks: comments on the diff, or a conflict listed or open. */
export function demoItemChanges(view: "comments" | "conflicts" | "conflict"): ItemChanges {
	const changes = new ItemChanges({
		repos: () => [REPO],
		git: () => demoGit(),
		storage: null,
		review: demoReview(view === "comments"),
		conflicts: view === "comments" ? null : { list: () => [CONFLICT], open: () => demoConflict() },
	});
	if (view === "conflict") changes.conflict = demoConflict();
	return changes;
}
