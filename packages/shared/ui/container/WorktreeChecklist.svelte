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
	}

	let { repos, label = "REPOSITORIES", emptyText = "No repositories on this workspace yet.", ontoggle, onmode }: Props = $props();

	const MODES: { value: WorktreeMode; label: string }[] = [
		{ value: "worktree", label: "new worktree" },
		{ value: "readonly", label: "read-only" },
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

<div class="flex flex-col gap-[6px]">
	<span class="font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">{label}</span>
	{#each repos as repo (repo.id)}
		<div class={cx("flex items-center gap-[10px] rounded-[7px] px-[8px] py-[7px]", repo.disabled ? "opacity-55" : "hover:bg-white/3")}>
			<label class={cx("flex min-w-0 flex-1 items-center gap-[10px]", !repo.disabled && !repo.locked && "cursor-pointer")}>
				<Checkbox checked={(repo.checked || !!repo.locked) && !repo.disabled} size={15} disabled={repo.disabled || repo.locked} onchange={() => ontoggle(repo.id)} />
				<span class="min-w-0 truncate font-mono text-[12.5px] text-fg">{repo.name}</span>
			</label>
			{#if repo.disabled}
				{#if repo.note}<span class="flex-none font-mono text-[11px] text-fg-6">{repo.note}</span>{/if}
			{:else if repo.checked || repo.locked}
				{#if repo.locked && repo.note}<span class="flex-none font-mono text-[11px] text-fg-6" data-repo-locked>{repo.note}</span>{/if}
				{#if repo.readOnly}
					<span class="flex flex-none items-center gap-[4px] rounded-[6px] bg-input px-[8px] py-[4px] font-mono text-[11px] text-amber" title="Read-only in this workspace: it can only be read" data-repo-read-only><Icon name="lock" size={11} />read-only</span>
				{:else}
				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<div class="flex flex-none items-center gap-[2px] rounded-[6px] bg-input p-[2px]" role="radiogroup" aria-label="Mode for {repo.name}" tabindex="-1" onkeydown={(e) => modeKeydown(e, repo)}>
					{#each MODES as mode (mode.value)}
						<button
							type="button"
							role="radio"
							aria-checked={repo.mode === mode.value}
							data-mode={mode.value}
							tabindex={repo.mode === mode.value ? 0 : -1}
							class={cx("rounded-[4px] border-none px-[6px] py-[2px] font-mono text-[11px] transition-colors duration-100", repo.mode === mode.value ? "bg-hover-2 text-fg-2" : "bg-transparent text-fg-6 hover:text-fg-3")}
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
		<span class="text-[12px] text-fg-4">{emptyText}</span>
	{/each}
</div>
