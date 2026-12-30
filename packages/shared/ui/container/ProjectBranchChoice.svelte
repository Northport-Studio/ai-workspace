<script lang="ts" module>
	/**
	 * Which branch a new project works on in one repository: a new branch from the branch the workspace reads (`new`),
	 * a new branch from another one (`from`), an existing branch as it is (`existing`), whose commits are there and
	 * which the project pushes to, or none: a read-only checkout (`readonly`) of the workspace's branch or the one picked.
	 */
	export type ProjectBranchKind = "new" | "from" | "existing" | "readonly";
</script>

<script lang="ts">
	import Picker from "../resource/Picker.svelte";
	import { branchRows } from "../resource/picker-rows.ts";
	import { cx } from "../cx.ts";

	interface Props {
		/** The branch the workspace reads the repository at: where a new branch starts by default. */
		defaultBranch: string;
		kind: ProjectBranchKind;
		/** The branch picked for `from`, `existing` or `readonly`; empty until one is (for `readonly`: the workspace's). */
		branch: string;
		/** The remote's branches that match the search, newest first. */
		branches: string[];
		/** A line under each branch's name: its last commit. */
		details?: Record<string, string>;
		/** Small tags after a branch's name: `default`, `PR #176`, `in a project`. */
		tags?: Record<string, string[]>;
		/**
		 * The kinds offered, as cards in their own words; all four as a plain list when left out. The composer and the
		 * create-project dialog offer them as cards (a goal only `new` and `existing`; Ask only `readonly`), and say where
		 * the pull request goes under them themselves. With `readonly` alone there are no cards: only the branches.
		 */
		kinds?: ProjectBranchKind[];
		loading?: boolean;
		error?: string | null;
		query?: string;
		onquery?: (value: string) => void;
		onkind: (kind: ProjectBranchKind) => void;
		onpick: (branch: string) => void;
	}

	let { defaultBranch, kind, branch, branches, details, tags, kinds, loading = false, error = null, query = "", onquery, onkind, onpick }: Props = $props();

	// Each choice's radios are a group of their own: two on one page (light and dark, the catalog) do not share a name.
	const uid = $props.id();
	const OPTIONS = $derived<{ value: ProjectBranchKind; label: string; description: string }[]>(
		kinds
			? [
					{ value: "new" as const, label: `A new branch from ${defaultBranch}`, description: "The usual: a branch of its own." },
					{ value: "from" as const, label: "A new branch from another one", description: "The project's own branch, starting from the branch you pick." },
					{ value: "existing" as const, label: "An existing branch, as it is", description: "Pushes update that branch." },
					{ value: "readonly" as const, label: "Read-only reference", description: "Checked out for reading only: no branch, no pull request." },
				].filter((option) => kinds.includes(option.value))
			: [
					{ value: "new", label: `New branch from ${defaultBranch}`, description: "The project's own branch, starting where the workspace is." },
					{ value: "from", label: "New branch from…", description: "The project's own branch, starting from another branch." },
					{ value: "existing", label: "Work on existing branch…", description: "Its commits are in the worktree, and the project pushes to it." },
					{ value: "readonly", label: "Read-only reference", description: "Checked out for reading only: no branch, no pull request." },
				],
	);
	// The branch the workspace reads is worked on through a new branch: it cannot be checked out twice, and starting
	// "from" it is just `new`.
	const listed = $derived(kind === "new" || kind === "readonly" ? branches : branches.filter((name) => name !== defaultBranch));
	/** Reading is the only choice (Ask): no cards, just the branch to read. */
	const readingOnly = $derived(!!kinds && kinds.length === 1 && kinds[0] === "readonly");
	/** The branch marked as picked: a read-only checkout reads the workspace's until another is picked. */
	const picked = $derived(kind === "readonly" ? branch || defaultBranch : branch);
</script>

<!-- The choices as radios (cards in the composer), and for the two that need one, the remote's branches to pick from. -->
<div class="flex flex-col" data-project-branch-choice={kind}>
	{#if !readingOnly}<div class={cx("flex flex-col p-1", kinds ? "gap-1.5 p-2" : "gap-0.5")} role="radiogroup" aria-label="Branch">
		{#each OPTIONS as option (option.value)}
			{@const on = kind === option.value}
			<label
				class={cx(
					"flex cursor-pointer items-start gap-2 rounded-(--r-2) px-2 py-1.5",
					kinds ? cx("border", on ? "border-accent-text bg-accent-subtle" : "border-line hover:bg-(--hover)") : on ? "bg-(--press)" : "hover:bg-(--hover)",
				)}
				data-branch-kind={option.value}
			>
				<input type="radio" name="project-branch-kind-{uid}" value={option.value} checked={on} onchange={() => onkind(option.value)} class="mt-1 size-4 flex-none accent-[var(--accent-text)]" />
				<span class="flex min-w-0 flex-col">
					<span class={cx("text-(length:--text-sm)/(--lh) text-fg", kinds ? "text-(length:--text-md)/(--lh)" : "font-medium")}>{option.label}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{option.description}</span>
				</span>
			</label>
		{/each}
	</div>{/if}
	{#if kind !== "new"}
		<div class={readingOnly ? "" : "border-t border-line"}>
			<Picker
				inline
				search
				label="Branches"
				items={branchRows(listed, { details, tags, icon: !kinds })}
				value={picked}
				{loading}
				loadingText="Reading the branches…"
				{error}
				query={query}
				onquery={(value) => onquery?.(value)}
				placeholder="Search branches…"
				searchMono
				count
				empty={query.trim() ? `No branch matches “${query.trim()}”.` : "This repository has no branches yet."}
				marker={kinds ? "start" : "end"}
				chosenLabel={kinds ? undefined : "Picked"}
				hint={kinds ? null : kind === "existing" ? "Pushes from the project update this branch. Its pull request goes to " + defaultBranch + "." : null}
				onchange={(value) => onpick(value)}
				data={{ "data-branch-picker": "" }}
			/>
		</div>
	{/if}
</div>
