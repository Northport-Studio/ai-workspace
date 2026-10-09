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

<div class="flex flex-wrap items-center gap-3 rounded-panel border border-danger px-4 py-3">
	<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
		<span class="text-body font-medium text-danger-text">{title}</span>
		<span class="text-small text-fg-muted">{description}</span>
	</div>
	<button
		type="button"
		disabled={busy}
		class="inline-flex h-9 flex-none items-center gap-2 rounded-control border border-danger bg-transparent px-3.5 text-body font-medium text-danger-text transition-colors duration-150 hover:bg-danger-bg disabled:opacity-55"
		onclick={() => onaction()}
	>
		{#if busy}<Spinner size={12} tone="current" />{/if}{actionLabel}
	</button>
</div>
