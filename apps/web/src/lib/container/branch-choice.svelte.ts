/**
 * Which branch a new project works on, per repository, in the create-project dialog: a new branch from the one the
 * workspace reads (the default), a new branch from another one, or an existing branch as it is. The remote's
 * branches are read once per repository while the dialog is open (`GET /v1/workspaces/{ws}/repos/{id}/branches`
 * fetches first, so a branch pushed a moment ago is there).
 */
import type { ProjectBranchKind } from "@yard/shared/ui";
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { relativeTime } from "#lib/workspace/time.ts";

/** Every kind, in the order the popover shows them. */
export const ALL_BRANCH_KINDS: ProjectBranchKind[] = ["new", "from", "existing"];

export type BranchChoice = { kind: "new" } | { kind: "from"; branch: string } | { kind: "existing"; branch: string };

interface BranchList {
	loading: boolean;
	error: string | null;
	/** Newest first. */
	names: string[];
	/** The last commit under each name: `2 days ago · Fix the export`. */
	details: Record<string, string>;
	/** The open pull requests' branches, for their `PR #n` tags; none without access on GitHub. */
	pulls: { number: number; branch: string; fork: boolean }[];
}

export class BranchChoices {
	choices = $state<Record<string, BranchChoice>>({});
	/** The repository whose choice is open, and what it hangs from. */
	open = $state.raw<{ repoId: string; anchor: HTMLElement } | null>(null);
	query = $state("");
	readonly #lists = new SvelteMap<string, BranchList>();

	/**
	 * `kinds`: what may be chosen now (a goal takes `new` and `existing` only). A choice of another kind reads as `new`
	 * while it is not offered, so switching a draft to Goal resets a "from" choice and switching back brings it back.
	 */
	constructor(
		private readonly workspaceId: () => string,
		private readonly allowed: () => ProjectBranchKind[] = () => ALL_BRANCH_KINDS,
	) {}

	/** The kinds offered now. */
	get kinds(): ProjectBranchKind[] {
		return this.allowed();
	}

	of(repoId: string): BranchChoice {
		const choice = this.choices[repoId];
		return choice && this.allowed().includes(choice.kind) ? choice : { kind: "new" };
	}

	/** The branch the project's pull request goes into: the picked base for "from", else the workspace's branch. */
	into(repoId: string, defaultBranch: string): string {
		const choice = this.of(repoId);
		return choice.kind === "from" && choice.branch ? choice.branch : defaultBranch;
	}

	/** What the repository's row says: `New branch from main`, `New branch from release/2.4`, `On feat/bulk-select`. */
	label(repoId: string, defaultBranch: string): string {
		const choice = this.of(repoId);
		if (choice.kind === "existing") return choice.branch ? `On ${choice.branch}` : "Pick a branch to work on";
		if (choice.kind === "from") return choice.branch ? `New branch from ${choice.branch}` : "Pick a branch to start from";
		return `New branch from ${defaultBranch}`;
	}

	/** A choice that still needs its branch: the project cannot be created until it has one. */
	get unfinished(): string[] {
		return Object.keys(this.choices).flatMap((repoId) => {
			const choice = this.of(repoId);
			return choice.kind !== "new" && !choice.branch ? [repoId] : [];
		});
	}

	/** What the create request carries for the repository: nothing for the default, a `base`, or a `branch`. */
	body(repoId: string): { base?: string; branch?: string } {
		const choice = this.of(repoId);
		if (choice.kind === "from" && choice.branch) return { base: choice.branch };
		if (choice.kind === "existing" && choice.branch) return { branch: choice.branch };
		return {};
	}

	set(repoId: string, choice: BranchChoice): void {
		this.choices = { ...this.choices, [repoId]: choice };
	}

	/** Another kind: the branch picked so far stays where it still fits. */
	setKind(repoId: string, kind: ProjectBranchKind): void {
		const before = this.of(repoId);
		const branch = before.kind === "new" ? "" : before.branch;
		this.set(repoId, kind === "new" ? { kind } : { kind, branch });
		if (kind !== "new") void this.load(repoId);
	}

	pick(repoId: string, branch: string): void {
		const choice = this.of(repoId);
		if (choice.kind === "new") return;
		this.set(repoId, { kind: choice.kind, branch });
		this.open = null;
	}

	/** Every repository back to a new branch, nothing open. */
	reset(): void {
		this.choices = {};
		this.open = null;
		this.query = "";
	}

	show(repoId: string, anchor: HTMLElement): void {
		this.open = this.open?.repoId === repoId ? null : { repoId, anchor };
		this.query = "";
		if (this.of(repoId).kind !== "new") void this.load(repoId);
	}

	list(repoId: string): BranchList {
		return this.#lists.get(repoId) ?? { loading: false, error: null, names: [], details: {}, pulls: [] };
	}

	/** The listed branches that match the search. */
	matching(repoId: string): string[] {
		const q = this.query.trim().toLowerCase();
		const names = this.list(repoId).names;
		return q ? names.filter((name) => name.toLowerCase().includes(q)) : names;
	}

	async load(repoId: string): Promise<void> {
		const known = this.#lists.get(repoId);
		if (known && (known.loading || !known.error)) return;
		const pulls = known?.pulls ?? [];
		this.#lists.set(repoId, { loading: true, error: null, names: known?.names ?? [], details: known?.details ?? {}, pulls });
		const path = { ws: this.workspaceId(), id: repoId };
		// The open pull requests only tag branches: without access on GitHub the list is the same, untagged.
		const pullsRead = unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/pulls", { params: { path } })).then(
			(found) => found.pulls.map((pull) => ({ number: pull.number, branch: pull.branch, fork: pull.fork })),
			() => pulls,
		);
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path } }));
			// An older runner gives names only.
			const details = found.details ?? [];
			const names = details.length ? details.map((b) => b.name) : found.branches;
			this.#lists.set(repoId, { loading: false, error: null, names, details: Object.fromEntries(details.map((b) => [b.name, `${relativeTime(b.date)} · ${b.subject}`])), pulls });
		} catch (err) {
			this.#lists.set(repoId, { loading: false, error: errorText(err), names: known?.names ?? [], details: known?.details ?? {}, pulls });
		}
		const read = await pullsRead;
		const now = this.#lists.get(repoId);
		if (now) this.#lists.set(repoId, { ...now, pulls: read });
	}
}
