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
	<span class="font-mono text-small font-medium text-fg-muted">{label}</span>
	<div class="flex flex-wrap gap-[5px]">
		{#each chips as chip (chip.id)}
			<span class="flex min-w-0 items-center gap-[6px] rounded-control bg-accent-subtle py-[3px] pr-[4px] pl-[8px] font-mono text-small text-accent-text">
				<span class="truncate">{chip.label}</span>
				<button type="button" class="border-none bg-transparent px-[3px] py-0 font-sans text-small text-inherit hover:text-fg" aria-label="Remove {chip.label}" onclick={() => onremove(chip.id)}>×</button>
			</span>
		{:else}
			<span class="text-small text-fg-muted">{emptyText}</span>
		{/each}
	</div>
</div>
