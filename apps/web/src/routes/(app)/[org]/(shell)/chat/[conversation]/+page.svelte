<script lang="ts">
	/*
	 * One conversation of Chat (W36): `/[org]/chat/<id>` a channel or a DM, `?thread=<message>` its thread beside it;
	 * `threads` and `mentions` the lists; `agent-<account>` the agent's DM (made on first open).
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState } from "@yard/shared/ui";
	import ChatInboxList from "#lib/chat-web/ChatInboxList.svelte";
	import ChatStream from "#lib/chat-web/ChatStream.svelte";
	import ThreadPanel from "#lib/chat-web/ThreadPanel.svelte";
	import { getChat } from "#lib/chat-web/chat.svelte.ts";
	import { headTitle, isAgentDm } from "#lib/chat-web/chat-model.ts";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import SlotHost from "#lib/views/slots/SlotHost.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";

	const chat = getChat();
	const key = $derived(page.params.conversation ?? null);
	const thread = $derived(page.url.searchParams.get("thread"));

	$effect(() => {
		const [k, t] = [key, thread];
		untrack(() => void chat.select(k, t));
	});

	// Ask looks at the open conversation (W39).
	$effect(() => {
		const c = chat.stream?.conversation ?? null;
		const chips = c ? [{ ref: `conversation:${c.id}`, label: headTitle(c), icon: "messages-square" as const }] : [];
		return untrack(() => askContext.set("chat.conversation", chips));
	});

	const back = () => void goto(`/${page.params.org}/chat`);
	const place = $derived(chat.place);
	const stream = $derived(chat.stream);
	// With the messages mod off, a conversation with people does not open; an agent's still does.
	const blocked = $derived(chat.peopleOff && (!stream || !isAgentDm(stream.conversation, chat.deps.me()?.id ?? "")));
</script>

{#if place.kind === "threads" || place.kind === "mentions"}
	<ChatInboxList {chat} kind={place.kind} onback={back} />
{:else if blocked && place.kind !== "agent"}
	<div class="none"><EmptyState title="People chat is off for this org" icon="bot" size="page">An admin can turn Messages on in the org's settings. Your agents are in the list.</EmptyState></div>
{:else if stream}
	<ChatStream {chat} {stream} onback={back}>
		{#snippet cards()}
			<SlotHost registry={viewRegistry} slot="chat.card" workspaceId={stream.conversation.workspaceId ?? null} context={{ entity: stream.conversation }} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
		{/snippet}
	</ChatStream>
	{#if chat.thread}<ThreadPanel {chat} thread={chat.thread} onclose={() => chat.closeThread()} />{/if}
{:else if chat.error}
	<div class="none"><EmptyState title="Can't open this" icon="messages-square" size="page">{chat.error}</EmptyState></div>
{:else}
	<div class="none"><p class="p-c3">Loading…</p></div>
{/if}

<style>
	.none {
		flex: 1;
		display: grid;
		place-items: center;
		padding: 24px;
	}
	/* On a phone the thread is its own screen over the channel: the channel (and its composer) steps out from under it. */
	@media (max-width: 760px) {
		:global([data-chat-stream]:has(~ [data-thread-panel])) {
			display: none;
		}
	}
</style>
