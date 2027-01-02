<script lang="ts">
	/*
	 * Chat with nothing open (W36): on a phone, the list (the layout's); on a wider screen, a word on what to do. With
	 * the messages mod off, only agents can be talked to, and it says so.
	 */
	import { untrack } from "svelte";
	import { EmptyState, platformKeys } from "@yard/shared/ui";
	import { getChat } from "#lib/chat-web/chat.svelte.ts";

	const chat = getChat();
	$effect(() => {
		untrack(() => void chat.select(null, null));
	});
</script>

<div class="none">
	{#if chat.peopleOff}
		<EmptyState title="People chat is off for this org" icon="bot" size="page">An admin can turn Messages on in the org's settings. Your agents are in the list.</EmptyState>
	{:else if chat.loaded && !chat.conversations.length}
		<EmptyState title="Start a channel" icon="hash" size="page">Channels are where the org talks. Make one from the list, or send someone a message.</EmptyState>
	{:else}
		<EmptyState title="Pick a conversation" icon="messages-square" size="page">{platformKeys("⌥↑ and ⌥↓ move through the list; with ⇧, through the unread ones.")}</EmptyState>
	{/if}
</div>

<style>
	.none {
		flex: 1;
		display: grid;
		place-items: center;
		padding: 24px;
	}
</style>
