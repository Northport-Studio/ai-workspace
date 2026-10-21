<script lang="ts" module>
	/** One button of the selection bar: what it does, and how many of the selection it would act on. */
	export interface SelectionAction {
		id: string;
		label: string;
		count: number;
		/** Spans the bar's width: the main action. */
		wide?: boolean;
		/** Destructive (close, delete): in the danger colour. */
		danger?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The bar under a section of the sidebar while several of its rows are selected: how many, Clear, and what can be
	 * done to them at once. Each button says how many of the selection it takes when that is not all of them. It sticks
	 * to the bottom of the list's scroll area, so it is in reach however far down the selected rows are.
	 */
	interface Props {
		count: number;
		/** The actions that apply to at least one selected row; none for a viewer. */
		actions: SelectionAction[];
		/** The action going through the rows now: every button waits. */
		running?: string | null;
		/** Names the bar for a screen reader: "Selected projects". */
		label?: string;
		class?: string;
		onaction: (id: string) => void;
		onclear: () => void;
	}

	let { count, actions, running = null, label = "Selected", class: klass = "", onaction, onclear }: Props = $props();
</script>

<div class={["sticky bottom-2 z-10 flex flex-none flex-col gap-2 rounded-panel border border-line-strong bg-surface px-3 py-2 shadow-overlay", klass]} role="group" aria-label={label} data-selection-bar={count}>
	<div class="flex items-center gap-2">
		<span class="min-w-0 flex-1 truncate text-small text-fg" aria-live="polite">{count} selected</span>
		<button type="button" class="min-h-8 rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover max-sm:min-h-11" data-selection-clear onclick={onclear}>Clear</button>
	</div>
	{#if actions.length}
		<div class="grid grid-cols-2 gap-1.5" data-selection-actions>
			{#each actions as action (action.id)}
				<button
					type="button"
					class={["h-8 min-w-0 truncate rounded-control border border-line-strong bg-surface px-2 text-small font-medium hover:bg-surface-hover disabled:opacity-60 max-sm:h-11", action.wide && "col-span-2", action.danger ? "text-danger-text" : "text-fg"]}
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
