import type { BlockOf } from "@yard/shared/canvas";
import type { RepoRefRow } from "@yard/shared/ui";
import type { CanvasState } from "./canvas.svelte.ts";
import type { RepoPullInfo } from "./host.ts";
import { openPullCounts } from "./repo-pulls.svelte.ts";
import { intentsFor, type ProjectIntent, type ProjectSource } from "./repo-refs.ts";

/** From this many rows on the list gets a search field. */
const SEARCH_FROM = 9;

const message = (err: unknown): string => (err instanceof Error ? err.message : "").trim();

/** "2h ago", "3d ago": how long since a pull request last changed. */
function ago(iso: string, now = Date.now()): string {
	const t = Date.parse(iso);
	if (Number.isNaN(t)) return "";
	const minutes = Math.max(0, Math.round((now - t) / 60_000));
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${hours}h ago`;
	return `${Math.round(hours / 24)}d ago`;
}

function pullRow(pull: RepoPullInfo): RepoRefRow {
	const tags: RepoRefRow["tags"] = [];
	if (pull.draft) tags.push({ label: "Draft", tone: "neutral" });
	if (pull.mergeable === "conflicting") tags.push({ label: "Conflicts", tone: "danger" });
	if (pull.checks === "failure") tags.push({ label: "Checks failing", tone: "danger" });
	else if (pull.checks === "pending") tags.push({ label: "Checks running", tone: "info" });
	else if (pull.checks === "success") tags.push({ label: "Checks passed", tone: "ok" });
	return {
		id: `pr:${pull.number}`,
		number: pull.number,
		title: pull.title,
		branch: pull.branch,
		url: pull.url,
		meta: [pull.author, `into ${pull.base}`, ago(pull.updatedAt)].filter(Boolean).join(", "),
		tags,
		...(pull.fork ? { blocked: "From a fork: its branch is not in this repository, so no project can push to it." } : {}),
	};
}

/**
 * The "Pull requests" or "Branches" window of one repo block: the list (read when it opens), the search, which row
 * shows its intents, and "New project from this", which opens the Create project dialog through the host.
 */
export class RepoRefsState {
	loading = $state(false);
	error = $state<string | null>(null);
	query = $state("");
	/** The row whose intents are showing. */
	open = $state<string | null>(null);
	#pulls = $state.raw<RepoPullInfo[]>([]);
	#branches = $state.raw<string[]>([]);
	#current = $state<string | null>(null);

	constructor(
		private readonly canvas: CanvasState,
		private readonly block: () => BlockOf<"repo">,
		readonly kind: "pulls" | "branches",
	) {}

	get noun(): string {
		return this.kind === "pulls" ? "pull requests" : "branches";
	}

	get searchable(): boolean {
		return (this.kind === "pulls" ? this.#pulls.length : this.#branches.length) >= SEARCH_FROM;
	}

	/** The rows that match the search (every word of it). Branches: the one the workspace reads first. */
	readonly rows = $derived.by((): RepoRefRow[] => {
		const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
		const match = (...texts: string[]) => words.every((word) => texts.some((text) => text.toLowerCase().includes(word)));
		if (this.kind === "pulls") return this.#pulls.filter((pull) => match(pull.title, pull.branch, `#${pull.number}`, pull.author ?? "")).map(pullRow);
		const current = this.#current ?? this.block().branch;
		return this.#branches
			.filter((branch) => match(branch))
			.sort((a, b) => Number(b === current) - Number(a === current))
			.map((branch) => ({ id: `branch:${branch}`, title: branch, current: branch === current }));
	});

	intentsOf = (row: RepoRefRow): { id: ProjectIntent; label: string }[] => intentsFor({ pull: row.number !== undefined ? { number: row.number, title: row.title, base: "" } : undefined });

	async load(): Promise<void> {
		const { host } = this.canvas;
		const block = this.block();
		this.loading = true;
		this.error = null;
		try {
			if (this.kind === "pulls") {
				if (!host.loadPulls) return;
				this.#pulls = await host.loadPulls(block.repoId);
				openPullCounts.set(host.workspaceId, block.repoId, this.#pulls.length);
			} else {
				if (!host.loadBranches) return;
				const result = await host.loadBranches(block.repoId);
				this.#branches = result.branches;
				this.#current = result.current;
			}
		} catch (err) {
			this.error = `The ${this.noun} could not be read. ${message(err)}`.trim();
		} finally {
			this.loading = false;
		}
	}

	/** "New project from this" with an intent: the Create project dialog, filled in. The window closes. */
	start(rowId: string, intent: string): void {
		const block = this.block();
		const projectFrom = this.canvas.host.projectFrom;
		if (!projectFrom) return;
		let source: ProjectSource | null = null;
		if (this.kind === "pulls") {
			const pull = this.#pulls.find((p) => `pr:${p.number}` === rowId);
			if (!pull || pull.fork) return;
			source = { repoId: block.repoId, repo: block.title, branch: pull.branch, pull: { number: pull.number, title: pull.title, base: pull.base } };
		} else {
			const branch = rowId.replace(/^branch:/, "");
			if (!this.#branches.includes(branch)) return;
			source = { repoId: block.repoId, repo: block.title, branch };
		}
		this.canvas.repoWindow = null;
		projectFrom.call(this.canvas.host, block, source, intent as ProjectIntent);
	}
}
