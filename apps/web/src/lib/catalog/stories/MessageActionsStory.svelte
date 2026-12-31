<script lang="ts">
	import { MessageActions } from "@yard/shared/ui";
	let { mine = true, files = true, shown = true }: { mine?: boolean; files?: boolean; shown?: boolean } = $props();
	let pinned = $state(false);
	let last = $state("");
</script>

<div class="group flex max-w-[520px] flex-col gap-2 rounded border border-line p-3">
	<div class="flex items-start gap-2">
		<p class="flex-1 text-(length:--text-md)/(--lh)">The checkout page needs the new prices before Friday.</p>
		<MessageActions
			{shown}
			{pinned}
			onreact={(emoji) => (last = `React ${emoji}`)}
			onreply={() => (last = "Reply in thread")}
			projects={files ? [{ id: "p1", title: "Checkout redesign" }] : undefined}
			onuse={files ? (id) => (last = `Use in ${id}`) : undefined}
			onmaketask={() => (last = "Make a task")}
			onlink={() => (last = "Copy link")}
			oncomment={() => (last = "Comment")}
			onpin={() => (pinned = !pinned)}
			oncopy={() => (last = "Copy text")}
			onedit={mine ? () => (last = "Edit") : undefined}
			ondelete={mine ? () => (last = "Delete") : undefined}
		/>
	</div>
	{#if pinned}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Pinned</span>{/if}
	{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{last}</span>{/if}
</div>
