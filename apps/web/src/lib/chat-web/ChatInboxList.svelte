<script lang="ts">
	/*
	 * Chat's Threads and Mentions (W36): the threads I am in, newest first, each opening beside its channel; and the
	 * messages that mention me, each opening its conversation.
	 */
	import { Avatar, EmptyState, Icon, IconButton, ThreadSummary } from "@yard/shared/ui";
	import { plainMessage } from "#lib/messages/messages.svelte.ts";
	import { clock, dayLabel, headTitle } from "./chat-model.ts";
	import type { ChatSystem } from "./chat.svelte.ts";

	interface Props {
		chat: ChatSystem;
		kind: "threads" | "mentions";
		onback?: () => void;
	}

	let { chat, kind, onback }: Props = $props();
</script>

<section class="list" aria-label={kind === "threads" ? "Threads" : "Mentions"} data-chat-list={kind}>
	<header class="head">
		{#if onback}<IconButton label="Back to conversations" onclick={onback}><Icon name="arrow-left" size={16} /></IconButton>{/if}
		<Icon name={kind === "threads" ? "messages-square" : "at-sign"} size={16} />
		<h1 class="title">{kind === "threads" ? "Threads" : "Mentions"}</h1>
	</header>
	<div class="body">
		{#if chat.listLoading}
			<p class="p-c3 note">Loading…</p>
		{:else if kind === "threads"}
			{#each chat.threads as t (t.message.id)}
				<a class="p-card row" href={chat.href(t.conversation.id, t.message.id)}>
					<div class="meta"><b>{t.conversation.kind === "dm" ? t.conversation.name : headTitle(t.conversation)}</b><span class="p-c3">{dayLabel(t.message.createdAt)} {clock(t.message.createdAt)}</span></div>
					<div class="msg"><Avatar name={t.message.author.name} seed={t.message.author.id} size={20} /><span><b>{t.message.author.name}</b> {plainMessage(t.message.body)}</span></div>
					<ThreadSummary replies={t.message.replies} />
				</a>
			{:else}
				<EmptyState title="No threads yet" icon="messages-square" size="page">Reply in thread on any message and it shows here.</EmptyState>
			{/each}
		{:else}
			{#each chat.mentions as m (m.ref)}
				<a class="p-card row" class:unread={m.unread} href={chat.mentionHref(m)}>
					<div class="meta"><b>{m.place.title}</b><span class="p-c3">{dayLabel(m.at)} {clock(m.at)}</span></div>
					<div class="msg"><Avatar name={m.by?.name ?? "Someone"} seed={m.by?.id} size={20} /><span><b>{m.by?.name ?? "Someone"}</b> {plainMessage(m.text)}</span></div>
				</a>
			{:else}
				<EmptyState title="No mentions" icon="at-sign" size="page">When someone @mentions you in a channel or a DM, it shows here.</EmptyState>
			{/each}
		{/if}
	</div>
</section>

<style>
	.list {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 16px;
		border-bottom: 1px solid var(--line);
	}
	.title {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.body {
		flex: 1;
		overflow: auto;
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.row {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 12px;
		color: inherit;
		text-decoration: none;
	}
	.row:hover {
		background: var(--hover);
	}
	.row.unread {
		box-shadow: inset 2px 0 0 var(--accent);
	}
	.meta {
		display: flex;
		gap: 8px;
		align-items: baseline;
	}
	.msg {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		min-width: 0;
	}
	.msg span {
		overflow: hidden;
		text-overflow: ellipsis;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
	}
	.note {
		margin: 8px 0;
	}
</style>
