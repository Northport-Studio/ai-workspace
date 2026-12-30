/**
 * The item's Changes tab (sub-plan W 2.4, step W14; what `#lib/project/changes.svelte.ts` was for a project): the
 * files each repository's worktree changed, in a scope (Uncommitted, Last commit, the Branch since its base, or a
 * commit picked), each file's diff as Pane's `DiffView` hunks, Viewed ticks, and the keys J/K (next and previous file)
 * and V (viewed, then on to the next). One `WorktreeGit` per repository, so going back to one keeps its scope.
 */
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import type { DiffMode } from "@yard/shared/ui";
import { parseUnified, type DiffHunk } from "@yard/shared/ui/diff/hunks.ts";
import type { WorktreeGit } from "#lib/code/git.svelte.ts";

/** A repository of the item, as the container lists it. */
export interface ChangesRepo {
	linkId: string;
	slug: string;
	mode: string;
	worktreeRemoved?: boolean;
	checkedOut?: boolean;
	additions: number;
	deletions: number;
	dirty: number;
	commits: number;
}

/** What the diff shows. */
export type ChangesScope = "uncommitted" | "last" | "branch" | `sha:${string}`;

export const SCOPES: readonly { value: Exclude<ChangesScope, `sha:${string}`>; label: string }[] = [
	{ value: "uncommitted", label: "Uncommitted" },
	{ value: "last", label: "Last commit" },
	{ value: "branch", label: "Branch" },
];

/** The scope as `WorktreeGit.selected` says it: `uncommitted`, `all` (the branch) or a commit's sha. */
export function gitTarget(scope: ChangesScope, newest: string | null): string {
	if (scope === "uncommitted") return "uncommitted";
	if (scope === "branch") return "all";
	if (scope === "last") return newest ?? "all";
	return scope.slice(4);
}

/** The scope a `WorktreeGit.selected` value reads as. */
export function scopeOf(selected: string, newest: string | null): ChangesScope {
	if (selected === "uncommitted") return "uncommitted";
	if (selected === "all") return "branch";
	if (newest && selected === newest) return "last";
	return `sha:${selected}`;
}

/** The file after (or before) `at` among `paths`, wrapping round; the first when none is current. */
export function stepFile(paths: readonly string[], at: string | null, by: 1 | -1): string | null {
	if (!paths.length) return null;
	const i = at ? paths.indexOf(at) : -1;
	if (i < 0) return by > 0 ? paths[0]! : paths[paths.length - 1]!;
	return paths[(i + by + paths.length) % paths.length]!;
}

export interface ItemChangesDeps {
	/** The repositories of the item (the container's `repos`). */
	repos: () => readonly ChangesRepo[];
	/** One repository's git; the state keeps it once made. */
	git: (repo: ChangesRepo) => WorktreeGit;
	storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

const MODE_KEY = "yard.items.diff-mode";

export class ItemChanges {
	picked = $state<string | null>(null);
	/** The file the keyboard is on. */
	cursor = $state<string | null>(null);
	mode = $state<DiffMode>("unified");
	readonly #viewed = new SvelteSet<string>();
	readonly #gits = new Map<string, WorktreeGit>();
	readonly deps: ItemChangesDeps;

	constructor(deps: ItemChangesDeps) {
		this.deps = deps;
		const saved = deps.storage?.getItem(MODE_KEY);
		if (saved === "split" || saved === "unified") this.mode = saved;
	}

	/** The worktrees there are to read (a repo checked out straight on a branch has no diff of the item's). */
	readonly repos = $derived.by(() => this.deps.repos().filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved));

	readonly current = $derived(this.repos.find((repo) => repo.linkId === this.picked) ?? this.repos[0] ?? null);

	readonly git = $derived.by((): WorktreeGit | null => {
		const repo = this.current;
		if (!repo || repo.checkedOut === false) return null;
		let git = this.#gits.get(repo.linkId);
		if (!git) {
			git = untrack(() => this.deps.git(repo));
			this.#gits.set(repo.linkId, git);
		}
		return git;
	});

	readonly newest = $derived(this.git?.commits[0]?.sha ?? null);
	readonly scope = $derived<ChangesScope>(this.git ? scopeOf(this.git.selected, this.newest) : "branch");
	readonly files = $derived(this.git?.files ?? []);
	readonly paths = $derived(this.files.map((file) => file.path));
	readonly viewedCount = $derived(this.paths.filter((path) => this.isViewed(path)).length);
	readonly stat = $derived(this.files.reduce((sum, file) => ({ add: sum.add + file.additions, del: sum.del + file.deletions }), { add: 0, del: 0 }));

	pick(linkId: string): void {
		this.picked = linkId;
		this.cursor = null;
	}

	setScope(scope: ChangesScope): void {
		this.git?.select(gitTarget(scope, this.newest));
		this.cursor = null;
	}

	setMode(mode: DiffMode): void {
		this.mode = mode;
		try {
			this.deps.storage?.setItem(MODE_KEY, mode);
		} catch {
			// Storage off: the mode holds for this page.
		}
	}

	#key = (path: string) => `${this.current?.linkId ?? ""}:${this.git?.selected ?? ""}:${path}`;
	isViewed = (path: string): boolean => this.#viewed.has(this.#key(path));

	/** Ticks a file viewed (it folds) or takes the tick away. */
	toggleViewed(path: string): void {
		const key = this.#key(path);
		if (this.#viewed.delete(key)) return;
		this.#viewed.add(key);
		if (this.git?.open.has(path)) this.git.toggleFile(path);
	}

	isOpen = (path: string): boolean => !!this.git?.open.has(path);

	toggle(path: string): void {
		this.git?.toggleFile(path);
		this.cursor = path;
	}

	/** A file's diff as hunks for `DiffView`; null while it loads or when it is not open. */
	hunksOf(path: string): { hunks: DiffHunk[]; loading: boolean; error: string | null; truncated: boolean } | null {
		const diff = this.git?.diffs.get(path);
		if (!diff) return null;
		return { hunks: diff.raw ? parseUnified(diff.raw) : [], loading: diff.loading, error: diff.error, truncated: diff.truncated };
	}

	/** J/K: the next or previous file, opened. */
	step(by: 1 | -1): string | null {
		const next = stepFile(this.paths, this.cursor, by);
		this.cursor = next;
		if (next && this.git && !this.git.open.has(next)) this.git.toggleFile(next);
		return next;
	}

	/** The tab's keys: J/K move, V ticks viewed and goes on. True when the key was the tab's. */
	keydown(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): boolean {
		if (event.metaKey || event.ctrlKey || event.altKey) return false;
		if (event.key === "j") return this.step(1) !== null;
		if (event.key === "k") return this.step(-1) !== null;
		if (event.key === "v" && this.cursor) {
			const at = this.cursor;
			this.toggleViewed(at);
			if (this.isViewed(at)) {
				const next = this.paths.slice(this.paths.indexOf(at) + 1).find((path) => !this.isViewed(path));
				if (next) {
					this.cursor = next;
					if (this.git && !this.git.open.has(next)) this.git.toggleFile(next);
				}
			}
			return true;
		}
		return false;
	}

	/** Reads git while the tab shows; returns what stops it. */
	follow(): () => void {
		const git = this.git;
		return git ? git.start() : () => {};
	}
}
