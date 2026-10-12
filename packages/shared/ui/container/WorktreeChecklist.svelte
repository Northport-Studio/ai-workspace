<script lang="ts" module>
	export type WorktreeMode = "worktree" | "readonly";

	export interface WorktreeRepo {
		id: string;
		name: string;
		checked: boolean;
		mode: WorktreeMode;
		/** Cannot be chosen yet (still cloning, failed to clone). */
		disabled?: boolean;
		/** Short reason shown on the right of a disabled row, e.g. "cloning…", or why a locked row is there. */
		note?: string;
		/** Required by the context: always checked, only the mode can change. */
		locked?: boolean;
		/** A reference repository, read-only in the workspace: the mode is always read-only and cannot be switched. */
		readOnly?: boolean;
		/** The branch a new worktree starts from. Shown as a button when `onbranch` is given and the repository gets a worktree. */
		branch?: string;
		/** The branch was changed from the one the workspace reads: the button says so. */
		branchChanged?: boolean;
		/** The branch cannot be changed (a pull request's own branch). */
		branchFixed?: boolean;
	}
</script>

<script lang="ts">
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		repos: WorktreeRepo[];
		label?: string;
		emptyText?: string;
		ontoggle: (id: string) => void;
		onmode: (id: string, mode: WorktreeMode) => void;
		/** The branch button of a row was pressed: the list of branches hangs from `anchor`. Without it no branch is shown. */
		onbranch?: (id: string, anchor: HTMLElement) => void;
		/** The row whose branch list is open. */
		branchOpen?: string | null;
	}

	let { repos, label = "Repositories", emptyText = "No repositories on this workspace yet.", ontoggle, onmode, onbranch, branchOpen = null }: Props = $props();

	const MODES: { value: WorktreeMode; label: string }[] = [
		{ value: "worktree", label: "New worktree" },
		{ value: "readonly", label: "Read-only" },
	];

	/** Arrow keys move the choice, as in a native radio group. */
	function modeKeydown(event: KeyboardEvent, repo: WorktreeRepo) {
		if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
		event.preventDefault();
		const next: WorktreeMode = repo.mode === "worktree" ? "readonly" : "worktree";
		onmode(repo.id, next);
		(event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-mode="${next}"]`)?.focus();
	}
</script>

<div class="flex flex-col gap-1">
	<span class="text-small font-medium text-fg-muted">{label}</span>
	{#each repos as repo (repo.id)}
		<div class={cx("flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-control px-1 py-1", !repo.disabled && "hover:bg-surface-hover")} data-worktree-repo={repo.id}>
			<label class={cx("flex min-w-[160px] flex-1 items-center gap-2", !repo.disabled && !repo.locked && "cursor-pointer")}>
				<Checkbox checked={(repo.checked || !!repo.locked) && !repo.disabled} size={16} disabled={repo.disabled || repo.locked} onchange={() => ontoggle(repo.id)} />
				<span class={cx("min-w-0 truncate text-body", repo.disabled ? "text-fg-muted" : "text-fg")}>{repo.name}</span>
			</label>
			{#if repo.disabled}
				{#if repo.note}<span class="flex-none text-small text-fg-muted">{repo.note}</span>{/if}
			{:else if repo.checked || repo.locked}
				{#if repo.locked && repo.note}<span class="flex-none text-small text-fg-muted" data-repo-locked>{repo.note}</span>{/if}
				{#if onbranch && repo.branch && repo.mode === "worktree" && !repo.readOnly}
					<!-- Where the project's branch starts: the workspace's branch unless another is picked. -->
					<button
						type="button"
						disabled={repo.branchFixed}
						aria-haspopup="listbox"
						aria-expanded={branchOpen === repo.id}
						aria-label="Start {repo.name} from {repo.branch}"
						title={repo.branchFixed ? "The pull request's own branch" : "The branch the project's worktree starts from"}
						data-worktree-branch={repo.branch}
						data-worktree-branch-changed={repo.branchChanged ? "" : undefined}
						class={cx(
							"flex h-7 min-w-0 max-w-[200px] flex-none items-center gap-1 rounded-control border px-1.5 font-mono text-small transition-colors duration-150 disabled:hover:bg-transparent",
							repo.branchChanged ? "border-accent text-fg" : "border-line-strong text-fg-muted",
							branchOpen === repo.id ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover hover:text-fg",
						)}
						onclick={(event) => onbranch(repo.id, event.currentTarget)}
					>
						<Icon name="branch" size={14} class="flex-none" />
						<span class="min-w-0 truncate">{repo.branch}</span>
						{#if !repo.branchFixed}<Icon name="chevron-down" size={14} class="flex-none" />{/if}
					</button>
				{/if}
				{#if repo.readOnly}
					<span class="inline-flex h-6 flex-none items-center gap-1 rounded-control border border-line bg-surface px-2 text-small text-fg-muted" title="Read-only in this workspace: it can only be read" data-repo-read-only><Icon name="lock" size={14} />Read-only</span>
				{:else}
				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<div class="flex flex-none items-center gap-0.5 rounded-control bg-bg-subtle p-0.5" role="radiogroup" aria-label="Mode for {repo.name}" tabindex="-1" onkeydown={(e) => modeKeydown(e, repo)}>
					{#each MODES as mode (mode.value)}
						<button
							type="button"
							role="radio"
							aria-checked={repo.mode === mode.value}
							data-mode={mode.value}
							tabindex={repo.mode === mode.value ? 0 : -1}
							class={cx("h-7 rounded-control border-none px-2.5 text-small transition-colors duration-150", repo.mode === mode.value ? "bg-surface-active font-medium text-fg" : "bg-transparent text-fg-muted hover:text-fg")}
							onclick={() => onmode(repo.id, mode.value)}
						>
							{mode.label}
						</button>
					{/each}
				</div>
				{/if}
			{/if}
		</div>
	{:else}
		<span class="text-small text-fg-muted">{emptyText}</span>
	{/each}
</div>
