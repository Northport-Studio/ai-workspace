<script lang="ts" module>
	export interface SelectionChip {
		id: string;
		label: string;
	}
</script>

<script lang="ts">
	interface Props {
		chips: SelectionChip[];
		/** Caps heading. */
		label?: string;
		emptyText?: string;
		onremove: (id: string) => void;
	}

	let { chips, label = "CONTEXT FROM SELECTION", emptyText = "Nothing selected. The instructions alone will be used.", onremove }: Props = $props();
</script>

<div class="flex flex-col gap-[6px]">
	<span class="font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">{label}</span>
	<div class="flex flex-wrap gap-[5px]">
		{#each chips as chip (chip.id)}
			<span class="flex min-w-0 items-center gap-[6px] rounded-[5px] bg-accent/16 py-[3px] pr-[4px] pl-[8px] font-mono text-[11px] text-accent-text">
				<span class="truncate">{chip.label}</span>
				<button type="button" class="border-none bg-transparent px-[3px] py-0 font-sans text-[13.33px] text-inherit hover:text-fg" aria-label="Remove {chip.label}" onclick={() => onremove(chip.id)}>×</button>
			</span>
		{:else}
			<span class="text-[12px] text-fg-4">{emptyText}</span>
		{/each}
	</div>
</div>
