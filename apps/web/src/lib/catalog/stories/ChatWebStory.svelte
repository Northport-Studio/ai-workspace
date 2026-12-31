<script lang="ts">
	// The org's Chat (W38) and an agent DM (W37) on stand-ins: the list, a channel, a thread, an agent DM.
	import AgentDm from "#lib/chat-web/AgentDm.svelte";
	import ChatSidebar from "#lib/chat-web/ChatSidebar.svelte";
	import ChatStream from "#lib/chat-web/ChatStream.svelte";
	import ThreadPanel from "#lib/chat-web/ThreadPanel.svelte";
	import { demoAgentDm, demoChannelSearch, demoChat } from "../chat-web-demo.svelte.ts";

	import { untrack } from "svelte";
	import { pullRefs } from "#lib/chat-web/message-cards.ts";

	let { view = "dm", phone = false, working = false, search = "", action = "none" }: { view?: "list" | "channel" | "thread" | "dm"; phone?: boolean; working?: boolean; search?: string; action?: "none" | "insert" | "makeItem" } = $props();

	const demo = $derived(demoChat({ pull: action !== "none" }));
	// A message's ⋯ Insert into a doc (the project's docs to pick from), or a pull request card's Make item, done once shown.
	$effect(() => {
		const { chat, stream } = demo;
		const last = stream.messages.at(-1);
		if (action === "insert") untrack(() => void chat.insertMessage(stream.messages[3]!, stream.conversation));
		else if (action === "makeItem" && last) untrack(() => void chat.makeItemFromPull(pullRefs(last.body)[0]!, stream.conversation));
	});
	const dm = $derived(demoAgentDm(working));
	const back = () => {};
	const channelSearch = $derived(search ? demoChannelSearch(search) : undefined);
</script>

<div class="frame" class:phone data-chat-web-story={view}>
	{#if view === "list"}
		<ChatSidebar chat={demo.chat} />
	{:else if view === "channel"}
		<ChatStream chat={demo.chat} stream={demo.stream} onback={phone ? back : undefined} {channelSearch} />
	{:else if view === "thread"}
		<ThreadPanel chat={demo.chat} thread={demo.thread} onclose={back} />
	{:else}
		<AgentDm {dm} onback={phone ? back : undefined} />
	{/if}
</div>

<style>
	.frame {
		display: flex;
		width: 800px;
		height: 680px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--bg);
	}
	.frame.phone {
		width: 390px;
		height: 780px;
	}
	.frame > :global(*) {
		flex: 1;
		min-width: 0;
	}
</style>
