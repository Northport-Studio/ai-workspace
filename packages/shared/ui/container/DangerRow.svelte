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

<div class="flex items-center gap-[12px] rounded-panel border border-danger px-[12px] py-[10px]">
	<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
		<span class="text-small text-danger-text">{title}</span>
		<span class="text-small text-fg-muted">{description}</span>
	</div>
	<button
		type="button"
		disabled={busy}
		class="inline-flex flex-none items-center gap-[7px] rounded-control border border-danger bg-transparent px-[11px] py-[6px] text-small text-danger-text transition-colors duration-100 hover:bg-danger-bg disabled:opacity-55"
		onclick={() => onaction()}
	>
		{#if busy}<Spinner size={10} tone="current" />{/if}{actionLabel}
	</button>
</div>
