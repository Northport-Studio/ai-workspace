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
		/** Which branch a worktree works on, said on a button under its name (`New branch from main`); with `onbranch`. */
		branch?: string;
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
		/** The branch button of a worktree row was pressed: the parent opens the choice of branch from it. */
		onbranch?: (id: string, anchor: HTMLElement) => void;
	}

	let { repos, label = "Repositories", emptyText = "No repositories on this workspace yet.", ontoggle, onmode, onbranch }: Props = $props();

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
	<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{label}</span>
	{#each repos as repo (repo.id)}
		<div class={cx("flex min-h-10 items-center gap-2.5 rounded-(--r-2) px-1 py-1", !repo.disabled && "hover:bg-(--hover)")}>
			<label class={cx("flex min-w-0 flex-1 items-center gap-2", !repo.disabled && !repo.locked && "cursor-pointer")}>
				<Checkbox checked={(repo.checked || !!repo.locked) && !repo.disabled} size={16} disabled={repo.disabled || repo.locked} onchange={() => ontoggle(repo.id)} />
				<span class={cx("min-w-0 truncate text-(length:--text-md)/(--lh)", repo.disabled ? "text-(--text-2)" : "text-fg")}>{repo.name}</span>
			</label>
			{#if repo.disabled}
				{#if repo.note}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{repo.note}</span>{/if}
			{:else if repo.checked || repo.locked}
				{#if repo.locked && repo.note}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-repo-locked>{repo.note}</span>{/if}
				{#if repo.readOnly}
					<span class="inline-flex h-6 flex-none items-center gap-1 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-(--text-2)" title="Read-only in this workspace: it can only be read" data-repo-read-only><Icon name="lock" size={14} />Read-only</span>
				{:else}
				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<div class="flex flex-none items-center gap-0.5 rounded-(--r-2) bg-bg-subtle p-0.5" role="radiogroup" aria-label="Mode for {repo.name}" tabindex="-1" onkeydown={(e) => modeKeydown(e, repo)}>
					{#each MODES as mode (mode.value)}
						<button
							type="button"
							role="radio"
							aria-checked={repo.mode === mode.value}
							data-mode={mode.value}
							tabindex={repo.mode === mode.value ? 0 : -1}
							class={cx("h-7 rounded-(--r-2) border-none px-2.5 text-(length:--text-sm)/(--lh) transition-colors duration-150", repo.mode === mode.value ? "bg-(--press) font-medium text-fg" : "bg-transparent text-(--text-2) hover:text-fg")}
							onclick={() => onmode(repo.id, mode.value)}
						>
							{mode.label}
						</button>
					{/each}
				</div>
				{/if}
			{/if}
		</div>
		{#if onbranch && repo.branch && (repo.checked || repo.locked) && !repo.disabled && !repo.readOnly && repo.mode === "worktree"}
			<div class="-mt-1 flex pb-1 pl-[34px]">
				<button
					type="button"
					aria-haspopup="dialog"
					title="Which branch the project works on in {repo.name}"
					data-repo-branch={repo.id}
					class="flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-(--r-2) border border-line bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg"
					onclick={(event) => onbranch(repo.id, event.currentTarget)}
				>
					<Icon name="git-branch" size={14} class="flex-none" /><span class="min-w-0 truncate">{repo.branch}</span><Icon name="chevron-down" size={14} class="flex-none" />
				</button>
			</div>
		{/if}
	{:else}
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{emptyText}</span>
	{/each}
</div>
