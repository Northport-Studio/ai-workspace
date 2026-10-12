<script lang="ts" module>
	/**
	 * Which branch a new project works on in one repository: a new branch from the branch the workspace reads (`new`),
	 * a new branch from another one (`from`), or an existing branch as it is (`existing`), whose commits are there and
	 * which the project pushes to.
	 */
	export type ProjectBranchKind = "new" | "from" | "existing";
</script>

<script lang="ts">
	import BranchPicker from "../canvas/BranchPicker.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** The branch the workspace reads the repository at: where a new branch starts by default. */
		defaultBranch: string;
		kind: ProjectBranchKind;
		/** The branch picked for `from` or `existing`; empty until one is. */
		branch: string;
		/** The remote's branches that match the search, newest first. */
		branches: string[];
		/** A line under each branch's name: its last commit. */
		details?: Record<string, string>;
		loading?: boolean;
		error?: string | null;
		query?: string;
		onquery?: (value: string) => void;
		onkind: (kind: ProjectBranchKind) => void;
		onpick: (branch: string) => void;
	}

	let { defaultBranch, kind, branch, branches, details, loading = false, error = null, query = "", onquery, onkind, onpick }: Props = $props();

	const OPTIONS = $derived<{ value: ProjectBranchKind; label: string; description: string }[]>([
		{ value: "new", label: `New branch from ${defaultBranch}`, description: "The project's own branch, starting where the workspace is." },
		{ value: "from", label: "New branch from…", description: "The project's own branch, starting from another branch." },
		{ value: "existing", label: "Work on existing branch…", description: "Its commits are in the worktree, and the project pushes to it." },
	]);
	// The branch the workspace reads is worked on through a new branch: it cannot be checked out twice.
	const listed = $derived(kind === "existing" ? branches.filter((name) => name !== defaultBranch) : branches);
</script>

<!-- The three choices as radios, and for the two that need one, the remote's branches to pick from. -->
<div class="flex flex-col" data-project-branch-choice={kind}>
	<div class="flex flex-col gap-0.5 p-1" role="radiogroup" aria-label="Branch">
		{#each OPTIONS as option (option.value)}
			<label class={cx("flex cursor-pointer items-start gap-2 rounded-control px-2 py-1.5", kind === option.value ? "bg-surface-active" : "hover:bg-surface-hover")} data-branch-kind={option.value}>
				<input type="radio" name="project-branch-kind" value={option.value} checked={kind === option.value} onchange={() => onkind(option.value)} class="mt-1 size-4 flex-none accent-[var(--accent)]" />
				<span class="flex min-w-0 flex-col">
					<span class="text-small font-medium text-fg">{option.label}</span>
					<span class="text-small text-fg-muted">{option.description}</span>
				</span>
			</label>
		{/each}
	</div>
	{#if kind !== "new"}
		<div class="border-t border-line">
			<BranchPicker branches={listed} current={branch} {details} {loading} {error} searchable {query} {onquery} {onpick} currentLabel="Picked" hint={kind === "existing" ? "Pushes from the project update this branch. Its pull request goes to " + defaultBranch + "." : null} />
		</div>
	{/if}
</div>
