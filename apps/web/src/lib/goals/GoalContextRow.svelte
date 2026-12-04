<script lang="ts">
	/*
	 * The goal's Context row, under its header: a chip per thing it was given (the one context chip: its icon, its name,
	 * its kind), Add, and a drop anywhere on the row. On a phone the chips fold into "Context, 4 items", which lists them.
	 */
	import { Button, DropZone, Icon, Popover, ResourceChip, type DragItem } from "@yard/shared/ui";
	import type { EntityRef } from "@yard/shared/entity";
	import { contextKind, type GoalContextItem } from "./goal-context.ts";

	interface Props {
		items: readonly GoalContextItem[];
		canEdit: boolean;
		phone: boolean;
		onopen?: (ref: EntityRef) => void;
		onremove: (index: number) => void;
		onadd: () => void;
		ondrop: (items: DragItem[]) => void;
	}

	let { items, canEdit, phone, onopen, onremove, onadd, ondrop }: Props = $props();
	let sumAnchor = $state<HTMLElement | null>(null);
	const count = $derived(`Context, ${items.length} ${items.length === 1 ? "item" : "items"}`);
</script>

{#snippet chips()}
	{#each items as row, index (`${row.ref.kind}:${row.ref.id}`)}
		<ResourceChip ref={row.ref as EntityRef} label={row.ref.label ?? row.ref.id} note={contextKind(row.ref)} removable={canEdit} removeLabel={`Remove ${row.ref.label ?? row.ref.id} from the context`} {onopen} onremove={() => onremove(index)} data-goal-context-chip={row.ref.id} />
	{/each}
{/snippet}

<div class="flex-none border-b border-line" data-goal-context-row={items.length}>
	<DropZone label="Drop to give this to the goal" overlay="light" disabled={!canEdit} ondropitems={(dropped) => ondrop(dropped)}>
		<!-- The drop zone keeps a 10px edge for its drop outline: the row's own edge makes up the page's 24/16/12px. -->
		<div class="flex min-h-10 min-w-0 flex-wrap items-center gap-2 px-3.5 max-md:px-1.5 max-sm:px-0.5" role="group" aria-label="Context: what the agent reads">
			{#if phone}
				<Button variant="secondary" size="md" haspopup="dialog" expanded={!!sumAnchor} data-goal-context-sum onclick={(event) => (sumAnchor = sumAnchor ? null : (event.currentTarget as HTMLElement))}>
					<Icon name="paperclip" size={16} />{count}<Icon name="chevron-down" size={16} />
				</Button>
			{:else}
				<span class="text-small text-fg">Context</span>
				{@render chips()}
				{#if canEdit}
					<Button variant="ghost" size="sm" onclick={onadd}><Icon name="plus" size={16} />Add</Button>
					<span class="min-w-0 truncate text-small text-fg-muted">or drop anything here</span>
				{:else if !items.length}
					<span class="text-small text-fg-muted">None</span>
				{/if}
			{/if}
		</div>
	</DropZone>
</div>

{#if sumAnchor}
	<Popover anchor={sumAnchor} placement="bottom-start" width={300} label="Context" onclose={() => (sumAnchor = null)}>
		<div class="flex flex-col items-start gap-2" data-goal-context-list>
			{#if items.length}{@render chips()}{:else}<p class="m-0 text-small text-fg-muted">Nothing was given to this goal.</p>{/if}
			{#if canEdit}<Button variant="ghost" size="sm" onclick={() => ((sumAnchor = null), onadd())}><Icon name="plus" size={16} />Add</Button>{/if}
		</div>
	</Popover>
{/if}
