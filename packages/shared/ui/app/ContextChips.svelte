<script lang="ts" module>
	export interface ContextChip {
		id: string;
		label: string;
	}
</script>

<script lang="ts">
	interface Props {
		chips: ContextChip[];
		/** Shown when nothing is selected, e.g. `nothing selected · select blocks to give context`. */
		emptyText: string;
		/** Pinned blocks, always in the context besides the selection: said after the chips. (With no chips, `emptyText` says it.) */
		pinned?: number;
		onremove: (id: string) => void;
	}

	let { chips, emptyText, pinned = 0, onremove }: Props = $props();
</script>

<div class="flex flex-wrap items-center gap-[5px]">
	<span class="text-[11px] text-fg-4">Context:</span>
	{#each chips as chip (chip.id)}
		<span class="flex max-w-full items-center gap-[6px] rounded-[5px] bg-accent/16 py-[3px] pl-[7px] pr-[4px] font-mono text-[10.5px] text-accent-text">
			<span class="min-w-0 truncate">{chip.label}</span>
			<button type="button" aria-label="Remove {chip.label} from context" onclick={() => onremove(chip.id)} class="flex-none border-none bg-transparent px-[2px] py-0 font-sans text-[13.33px] text-inherit hover:text-fg">×</button>
		</span>
	{:else}
		<span class="rounded-[5px] bg-hover px-[7px] py-[3px] font-mono text-[10.5px] text-fg-3" data-context-empty>{emptyText}</span>
	{/each}
	{#if chips.length > 0 && pinned > 0}
		<span class="rounded-[5px] bg-hover px-[7px] py-[3px] font-mono text-[10.5px] text-fg-3" data-context-pinned title="Pinned blocks are always part of the context">+ {pinned} pinned</span>
	{/if}
</div>
