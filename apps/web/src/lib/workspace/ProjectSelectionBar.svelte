<script lang="ts">
	/*
	 * The bar under a list of projects while several are selected: how many, Clear, and what can be done to them at
	 * once. Each button says how many of the selection it takes when that is not all of them. It sticks to the bottom
	 * of the list's scroll area, so it is in reach however far down the selected rows are.
	 */
	import type { BulkAction, BulkActionId } from "./project-bulk.svelte.ts";

	interface Props {
		count: number;
		/** The actions that apply to at least one selected project; none for a viewer. */
		actions: BulkAction[];
		/** The action going through the projects now: every button waits. */
		running?: BulkActionId | null;
		class?: string;
		onaction: (id: BulkActionId) => void;
		onclear: () => void;
	}

	let { count, actions, running = null, class: klass = "", onaction, onclear }: Props = $props();
</script>

<div class={["sticky bottom-2 z-10 flex flex-none flex-col gap-2 rounded-panel border border-line-strong bg-surface px-3 py-2 shadow-overlay", klass]} role="group" aria-label="Selected projects" data-selection-bar={count}>
	<div class="flex items-center gap-2">
		<span class="min-w-0 flex-1 truncate text-small text-fg" aria-live="polite">{count} selected</span>
		<button type="button" class="min-h-8 rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover max-sm:min-h-11" data-selection-clear onclick={onclear}>Clear</button>
	</div>
	{#if actions.length}
		<div class="grid grid-cols-2 gap-1.5" data-selection-actions>
			{#each actions as action (action.id)}
				<button
					type="button"
					class={["h-8 min-w-0 truncate rounded-control border border-line-strong bg-surface px-2 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:h-11", action.id === "queue" && "col-span-2", action.id === "close" && "text-danger-text"]}
					disabled={running !== null}
					aria-busy={running === action.id || undefined}
					title={action.label}
					data-bulk-action={action.id}
					{...action.id === "queue" ? { "data-queue-selected": "" } : {}}
					onclick={() => onaction(action.id)}>{running === action.id ? "Working…" : action.label}</button
				>
			{/each}
		</div>
	{/if}
</div>
