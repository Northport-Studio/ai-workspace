/**
 * Which branch a new project works on, per repository, in the create-project dialog: a new branch from the one the
 * workspace reads (the default), a new branch from another one, an existing branch as it is, or none: a read-only
 * checkout of the workspace's branch or another (`readonly`, the only kind where nothing is written: Ask, Investigate,
 * and a repository the workspace marks read-only). The remote's
 * branches are read once per repository while the dialog is open (`GET /v1/workspaces/{ws}/repos/{id}/branches`
 * fetches first, so a branch pushed a moment ago is there).
 */
import type { ProjectBranchKind } from "@yard/shared/ui";
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { relativeTime } from "#lib/workspace/time.ts";

/** Every kind, in the order the popover shows them. */
export const ALL_BRANCH_KINDS: ProjectBranchKind[] = ["new", "from", "existing", "readonly"];

/** `readonly` with no branch reads the workspace's. */
export type BranchChoice = { kind: "new" } | { kind: "from"; branch: string } | { kind: "existing"; branch: string } | { kind: "readonly"; branch: string };

/** What a request carries for one repository: nothing for the default, a `base`, a `branch`, or a read-only checkout (at a `branch`). */
export type BranchBody = { base?: string; branch?: string; mode?: "readonly" };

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
	 * `kinds`: what may be chosen now, per repository (a goal takes `new` and `existing` only, Ask `readonly` only). A
	 * choice of another kind reads as the first kind offered while it is not, so switching a draft to Goal resets a
	 * "from" choice and switching back brings it back.
	 */
	constructor(
		private readonly workspaceId: () => string,
		private readonly allowed: (repoId?: string) => ProjectBranchKind[] = () => ALL_BRANCH_KINDS,
		private readonly readingOnly: () => boolean = () => false,
	) {}

	/** Nothing is made, only read (Ask, Investigate): the choice is which branch to read. */
	get reading(): boolean {
		return this.readingOnly();
	}

	/** The kinds offered now: for the repository whose choice is open, else in general. */
	get kinds(): ProjectBranchKind[] {
		return this.allowed(this.open?.repoId);
	}

	/** The kinds offered for one repository. */
	kindsOf(repoId: string): ProjectBranchKind[] {
		return this.allowed(repoId);
	}

	of(repoId: string): BranchChoice {
		const kinds = this.allowed(repoId);
		const choice = this.choices[repoId];
		if (choice && kinds.includes(choice.kind)) return choice;
		return kinds.includes("new") || !kinds.includes("readonly") ? { kind: "new" } : { kind: "readonly", branch: "" };
	}

	/** The branch the project's pull request goes into: the picked base for "from", else the workspace's branch; none for a read-only checkout. */
	into(repoId: string, defaultBranch: string): string | null {
		const choice = this.of(repoId);
		if (choice.kind === "readonly") return null;
		return choice.kind === "from" && choice.branch ? choice.branch : defaultBranch;
	}

	/** The branch a read-only checkout reads: the one picked, else the workspace's. Null for the other kinds. */
	reads(repoId: string, defaultBranch: string): string | null {
		const choice = this.of(repoId);
		return choice.kind === "readonly" ? choice.branch || defaultBranch : null;
	}

	/** What the repository's row says: `New branch from main`, `New branch from release/2.4`, `On feat/bulk-select`, `Read-only at fix/x`. */
	label(repoId: string, defaultBranch: string): string {
		const choice = this.of(repoId);
		if (choice.kind === "readonly") return choice.branch && choice.branch !== defaultBranch ? `Read-only at ${choice.branch}` : "Read-only";
		if (choice.kind === "existing") return choice.branch ? `On ${choice.branch}` : "Pick a branch to work on";
		if (choice.kind === "from") return choice.branch ? `New branch from ${choice.branch}` : "Pick a branch to start from";
		return `New branch from ${defaultBranch}`;
	}

	/** A choice that still needs its branch: the project cannot be created until it has one. */
	get unfinished(): string[] {
		return Object.keys(this.choices).flatMap((repoId) => {
			const choice = this.of(repoId);
			return (choice.kind === "from" || choice.kind === "existing") && !choice.branch ? [repoId] : [];
		});
	}

	/** What the create request carries for the repository: nothing for the default, a `base`, a `branch`, or `mode: "readonly"` (with the `branch` it reads). */
	body(repoId: string): BranchBody {
		const choice = this.of(repoId);
		if (choice.kind === "readonly") return { mode: "readonly", ...(choice.branch ? { branch: choice.branch } : {}) };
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
		// A read-only checkout needs no branch picked (it reads the workspace's): its list is read all the same, to pick one.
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
