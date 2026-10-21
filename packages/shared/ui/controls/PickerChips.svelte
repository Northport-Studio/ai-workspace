<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface PickerChip {
		id: string;
		title: string;
		kind?: string;
		icon?: IconName;
		/** Marked with the pin: it goes with the work by default. */
		pinned?: boolean;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";

	/** A picker's foot: what is chosen, as chips with ×, or a sentence on how to choose when nothing is. */
	interface Props {
		chips: PickerChip[];
		label?: string;
		/** Said when nothing is chosen; nothing is said without it. */
		empty?: string;
		onremove: (id: string) => void;
	}

	let { chips, label = "In context", empty, onremove }: Props = $props();
</script>

<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" data-picker-chosen={chips.length}>
	{#if chips.length > 0}<span class="text-small text-fg-muted">{label}</span>{/if}
	{#each chips as chip (chip.id)}
		<span class="inline-flex h-7 min-w-0 max-w-full flex-none items-center gap-1.5 rounded-control border border-line bg-bg-subtle pl-2 pr-1 text-small text-fg" data-picker-chip={chip.id}>
			{#if chip.pinned}<Icon name="pin" size={14} class="flex-none text-fg-muted" label="Pinned" />{:else if chip.icon}<Icon name={chip.icon} size={14} class="flex-none text-fg-muted" />{/if}
			<span class="max-w-[180px] truncate">{chip.title}</span>
			{#if chip.kind}<span class="flex-none text-fg-muted">{chip.kind}</span>{/if}
			<button type="button" aria-label="Remove {chip.title}" class="grid size-5 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:size-7" onclick={() => onremove(chip.id)}><Icon name="close" size={14} /></button>
		</span>
	{:else}
		{#if empty}<span class="text-small text-fg-muted" data-picker-none>{empty}</span>{/if}
	{/each}
</div>
