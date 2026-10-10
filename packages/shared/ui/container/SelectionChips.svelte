<script lang="ts" module>
	export interface SelectionChip {
		id: string;
		label: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		chips: SelectionChip[];
		/** Heading, sentence case. */
		label?: string;
		emptyText?: string;
		/** Absent: the chips cannot be removed (they say what is used, not what was picked). */
		onremove?: (id: string) => void;
	}

	let { chips, label = "Context from selection", emptyText = "Nothing selected. The instructions alone will be used.", onremove }: Props = $props();
</script>

<div class="flex flex-col gap-1.5">
	<span class="text-small font-medium text-fg-muted">{label}</span>
	<div class="flex flex-wrap gap-1.5">
		{#each chips as chip (chip.id)}
			<span class="flex h-8 min-w-0 items-center gap-1 rounded-control border border-line bg-surface pr-1 pl-2.5 text-small text-fg">
				<span class="truncate">{chip.label}</span>
				{#if onremove}<button type="button" class="grid h-6 w-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" aria-label="Remove {chip.label}" onclick={() => onremove(chip.id)}><Icon name="close" size={14} /></button>{/if}
			</span>
		{:else}
			<span class="text-small text-fg-muted">{emptyText}</span>
		{/each}
	</div>
</div>
