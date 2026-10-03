<script lang="ts">
	import Spinner from "../Spinner.svelte";

	interface Props {
		title: string;
		description: string;
		actionLabel: string;
		/** The action is running. */
		busy?: boolean;
		onaction: () => void;
	}

	let { title, description, actionLabel, busy = false, onaction }: Props = $props();
</script>

<div class="flex items-center gap-[12px] rounded-[9px] border border-red-tint/30 px-[12px] py-[10px]">
	<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
		<span class="text-[13px] text-red-text">{title}</span>
		<span class="text-[11.5px] text-fg-5">{description}</span>
	</div>
	<button
		type="button"
		disabled={busy}
		class="inline-flex flex-none items-center gap-[7px] rounded-[7px] border border-red-tint/40 bg-transparent px-[11px] py-[6px] text-[12px] text-red-text transition-colors duration-100 hover:bg-red-tint/10 disabled:opacity-55"
		onclick={() => onaction()}
	>
		{#if busy}<Spinner size={10} tone="current" />{/if}{actionLabel}
	</button>
</div>
