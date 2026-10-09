<script lang="ts" module>
	export interface ContextChip {
		id: string;
		label: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		chips: ContextChip[];
		/** Shown when nothing is selected, e.g. `Nothing selected. Select blocks to give context.`. */
		emptyText: string;
		/** Pinned blocks, always in the context besides the selection: said after the chips. (With no chips, `emptyText` says it.) */
		pinned?: number;
		onremove: (id: string) => void;
	}

	let { chips, emptyText, pinned = 0, onremove }: Props = $props();
</script>

<div class="flex flex-wrap items-center gap-[5px]">
	<span class="text-small text-fg-muted">Context:</span>
	{#each chips as chip (chip.id)}
		<span class="flex h-7 max-w-full items-center gap-1 rounded-control border border-line bg-surface pl-2 pr-0.5 text-small text-fg">
			<span class="min-w-0 truncate">{chip.label}</span>
			<IconButton label="Remove {chip.label} from context" size={24} onclick={() => onremove(chip.id)}><Icon name="close" size={14} /></IconButton>
		</span>
	{:else}
		<span class="text-small text-fg-muted" data-context-empty>{emptyText}</span>
	{/each}
	{#if chips.length > 0 && pinned > 0}
		<span class="text-small text-fg-muted" data-context-pinned title="Pinned blocks are always part of the context">and {pinned} pinned</span>
	{/if}
</div>
