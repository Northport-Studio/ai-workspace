<script lang="ts">
	/* Messages waiting for the agent's turn to end, over a composer: each can be edited, steered into the turn or taken back; Clear all with two or more. */
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import type { QueuedMessage } from "./Composer.svelte";

	interface Props {
		queued: QueuedMessage[];
		onremovequeued?: (id: string) => void;
		onclearqueued?: () => void;
		onsteerqueued?: (id: string) => void;
		oneditqueued?: (id: string) => void;
	}

	let { queued, onremovequeued, onclearqueued, onsteerqueued, oneditqueued }: Props = $props();

	const removable = $derived(onremovequeued ? queued.filter((m) => m.removable !== false).length : 0);
</script>

<div class="flex max-h-32 flex-none flex-col gap-1 overflow-y-auto" aria-label="Queued messages">
	<div class="flex items-center justify-between gap-1.5">
		<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{queued.length} queued</span>
		{#if onclearqueued && removable > 1}
			<button type="button" onclick={onclearqueued} class="min-h-6 flex-none rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg">Clear all</button>
		{/if}
	</div>
	{#each queued as message (message.id)}
		<div class={cx("flex min-h-8 items-center gap-1.5 rounded-(--r-2) py-0.5 pl-2 pr-1 text-(length:--text-sm)/(--lh) text-(--text-2)", message.editing ? "bg-accent-subtle" : "bg-(--hover)")} data-queued-message data-queued-editing={message.editing ? "" : undefined}>
			<span class="min-w-0 flex-1 truncate" title={message.text}>{message.text}</span>
			{#if message.editing}
				<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">Editing</span>
			{:else if oneditqueued && (message.editable ?? message.removable !== false) && !message.steering}
				<button
					type="button"
					aria-label="Edit queued message"
					title="Change its words; it keeps its place in the queue"
					onclick={() => oneditqueued(message.id)}
					class="flex min-h-6 flex-none items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--press) hover:text-fg"
				>
					<Icon name="pencil" size={14} /><span class="max-sm:hidden">Edit</span>
				</button>
			{/if}
			{#if message.steering}
				<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">Steering…</span>
			{:else if onsteerqueued && message.steerable !== false && !message.editing}
				<button
					type="button"
					aria-label="Send now without stopping"
					title="Push into the running turn: the agent reads it at its next step"
					onclick={() => onsteerqueued(message.id)}
					class="flex min-h-6 flex-none items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--press) hover:text-fg"
				>
					<Icon name="corner-down-right" size={14} /><span class="max-sm:hidden">Steer</span>
				</button>
			{/if}
			{#if onremovequeued && message.removable !== false && !message.steering}
				<button type="button" aria-label="Remove queued message" onclick={() => onremovequeued(message.id)} class="grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) transition-colors duration-150 hover:bg-(--press) hover:text-fg"><Icon name="x" size={14} /></button>
			{/if}
		</div>
	{/each}
</div>
