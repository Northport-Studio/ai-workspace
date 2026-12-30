<script lang="ts">
	import { Icon, SubagentList } from "@yard/shared/ui";
	import type { ChatController } from "./chat.svelte.ts";

	interface Props {
		chat: ChatController;
	}

	let { chat }: Props = $props();

	const ended = $derived(chat.completedSubagents);
	const running = $derived(chat.live?.subagents.filter((s) => s.status === "running").length ?? 0);
	const back = () => (chat.completedOpen = false);

	// Nothing left to list (the chat was cleared): back to the feed.
	$effect(() => {
		if (ended.length === 0) chat.completedOpen = false;
	});
</script>

<svelte:window
	onkeydown={(event) => {
		// A thread opened from the list lies over it and takes Esc first.
		if (event.key !== "Escape" || event.defaultPrevented || chat.openSubagent) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest("textarea, input, [role=dialog]")) return;
		back();
	}}
/>

<div class="flex min-h-0 flex-1 flex-col" data-completed-agents>
	<header class="flex flex-none items-center gap-2 border-b border-line px-2.5 py-2">
		<button
			type="button"
			class="flex h-8 flex-none cursor-pointer items-center gap-1 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg"
			title="Back to the chat (Esc)"
			data-completed-back
			onclick={back}><Icon name="chevron-left" size={16} />Chat</button
		>
		<h3 class="m-0 min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium text-fg">Completed agents</h3>
	</header>
	<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-[14px]">
		<SubagentList subagents={ended} now={Date.now()} title="Completed in this chat ({ended.length})" onopen={(id) => (chat.openSubagent = id)} />
		<p class="m-0 px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
			Open one to read its thread.{running > 0 ? ` The ${running === 1 ? "one that still runs stays" : `${running} that still run stay`} in the chat.` : ""}
		</p>
	</div>
</div>
