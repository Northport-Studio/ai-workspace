<script lang="ts" module>
	export type WorktreeMode = "worktree" | "readonly";

	export interface WorktreeRepo {
		id: string;
		name: string;
		checked: boolean;
		mode: WorktreeMode;
	}
</script>

<script lang="ts">
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		repos: WorktreeRepo[];
		label?: string;
		emptyText?: string;
		ontoggle: (id: string) => void;
		onmode: (id: string, mode: WorktreeMode) => void;
	}

	let { repos, label = "WORKTREES", emptyText = "No repositories on this workspace yet.", ontoggle, onmode }: Props = $props();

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
		<div class="flex items-center gap-[10px] rounded-[7px] px-[8px] py-[7px] hover:bg-white/3">
			<label class="flex min-w-0 flex-1 cursor-pointer items-center gap-[10px]">
				<Checkbox checked={repo.checked} size={15} onchange={() => ontoggle(repo.id)} />
				<span class="min-w-0 truncate font-mono text-[12.5px] text-fg">{repo.name}</span>
			</label>
			{#if repo.checked}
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
		</div>
	{:else}
		<span class="text-[12px] text-fg-4">{emptyText}</span>
	{/each}
</div>
