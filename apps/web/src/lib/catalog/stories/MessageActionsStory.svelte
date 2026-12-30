<script lang="ts">
	import { MessageActions, MessageReactions } from "@yard/shared/ui";
	let { mine = true, files = true, shown = true }: { mine?: boolean; files?: boolean; shown?: boolean } = $props();
	let reactions = $state([
		{ emoji: "👍", count: 2, mine: false },
		{ emoji: "🎉", count: 1, mine: true },
	]);
	let pinned = $state(false);
	let last = $state("");
	function toggle(emoji: string) {
		const found = reactions.find((r) => r.emoji === emoji);
		if (!found) reactions = [...reactions, { emoji, count: 1, mine: true }];
		else reactions = reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count + (r.mine ? -1 : 1), mine: !r.mine } : r)).filter((r) => r.count > 0);
	}
</script>

<div class="group flex max-w-[520px] flex-col gap-2 rounded border border-line p-3">
	<div class="flex items-start gap-2">
		<p class="flex-1 text-(length:--text-md)/(--lh)">The checkout page needs the new prices before Friday.</p>
		<MessageActions
			{shown}
			{pinned}
			onreact={toggle}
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
	<MessageReactions {reactions} ontoggle={toggle} />
	{#if pinned}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Pinned</span>{/if}
	{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{last}</span>{/if}
</div>
