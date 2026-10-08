<script lang="ts" module>
	/** One archived block, as the "Archived" list shows it. */
	export interface ArchivedItem {
		id: string;
		title: string;
		/** What kind of block it is, in words: "Note", "Link", "Group". */
		kind: string;
		/** The project it was done in, when one was named. */
		project?: string;
		/** When it was archived, already worded ("2h ago", "5 Oct"). */
		when: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		items: ArchivedItem[];
		/** Brings one back where it was. Without it (a viewer) the list has no Restore buttons. */
		onrestore?: (id: string) => void;
	}

	let { items, onrestore }: Props = $props();
</script>

<!-- The blocks put away once their projects were done, most recent first: each can be restored where it was. -->
<div class="flex flex-col" data-archived-list>
	<span class="px-[4px] pb-[6px] font-mono text-small font-medium text-fg-muted">ARCHIVED · {items.length} {items.length === 1 ? "BLOCK" : "BLOCKS"}</span>
	{#if items.length === 0}
		<span class="px-[4px] py-[6px] text-small text-fg-muted">Nothing is archived. A block whose projects are done can be archived from its badge.</span>
	{/if}
	{#each items as item (item.id)}
		<div class="flex items-center gap-[10px] rounded-control px-[4px] py-[6px]" data-archived-item={item.id}>
			<div class="min-w-0 flex-1">
				<span class="block truncate text-small text-fg" title={item.title}>{item.title}</span>
				<span class="block truncate text-small text-fg-muted">{item.kind}{item.project ? ` · Done in ${item.project}` : ""} · {item.when}</span>
			</div>
			{#if onrestore}
				<span data-archived-restore={item.id}><Button variant="secondary" size="sm" onclick={() => onrestore(item.id)}>Restore</Button></span>
			{/if}
		</div>
	{/each}
</div>
