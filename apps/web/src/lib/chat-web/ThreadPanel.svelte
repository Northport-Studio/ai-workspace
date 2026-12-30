<script lang="ts">
	/*
	 * A thread beside its channel (W36, `?thread=<id>`): "Thread · #shed", Close (Esc too), the channel's linked
	 * objects, the first message, its replies and a composer that can also send the reply to the channel.
	 */
	import { tick } from "svelte";
	import { EmptyState, Icon, IconButton, ObjectChip, ProjectTag, type Hue } from "@yard/shared/ui";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import ChatMessage from "./ChatMessage.svelte";
	import { composerPlaceholder, editLastKey, headTitle, linkedRefs, repliesLabel, streamLines } from "./chat-model.ts";
	import type { ChatSystem, MessageStream } from "./chat.svelte.ts";
	import { messageActions } from "./message-actions.ts";

	interface Props {
		chat: ChatSystem;
		thread: MessageStream;
		onclose: () => void;
	}

	let { chat, thread, onclose }: Props = $props();

	let log = $state<HTMLElement | null>(null); // ui-state: the replies' log, kept at the bottom
	let editing = $state<string | null>(null); // ui-state: the reply being edited in place
	const editActions = { set: (id: string | null) => (editing = id) };

	const conv = $derived(chat.byId(thread.id) ?? thread.conversation);
	const where = $derived(conv.kind === "dm" ? conv.name : headTitle(conv));
	const root = $derived(thread.root);
	const lines = $derived(streamLines(thread.replies));
	const items = $derived(linkedRefs(conv).filter((r) => r.type === "item"));
	const project = $derived(chat.deps.projects().find((p) => linkedRefs(conv).some((r) => r.type === "project" && r.id === p.id)) ?? null);

	$effect(() => {
		void thread.messages.length;
		void tick().then(() => log && (log.scrollTop = log.scrollHeight));
	});
</script>

<aside class="p-thread panel" aria-label="Thread in {where}" data-thread-panel={thread.thread}>
	<div class="p-thread-head">
		<IconButton label="Back to the conversation" class="phone-back" onclick={onclose}><Icon name="arrow-left" size={16} /></IconButton>
		<Icon name="message-square-text" size={16} />
		<span>Thread</span>
		<span class="p-c3 where">{where}</span>
		<span class="grow"></span>
		<IconButton label="Close thread" class="desk-close" onclick={onclose}><Icon name="x" size={16} /></IconButton>
	</div>
	{#if (project?.key && project.hue) || items.length}
		<div class="p-linkbar">
			<span class="p-label p-c3">Linked</span>
			{#if project?.key && project.hue}<ProjectTag key={project.key} hue={project.hue as Hue} name={project.name} />{/if}
			{#each items as r (r.ref)}<ObjectChip type="issue" id={r.id} title={r.id} />{/each}
		</div>
	{/if}
	<div class="p-chat-log top" bind:this={log}>
		{#if !thread.loaded}
			<p class="p-c3 note">Loading…</p>
		{:else if !root}
			<EmptyState title="This thread is not there" icon="message-square-text">{thread.error ?? "Its first message may have been deleted."}</EmptyState>
		{:else}
			<ChatMessage message={root} root editing={editing === root.id} {...messageActions(chat, thread, root, editActions)} />
			<div class="p-daysep" role="separator">{repliesLabel(thread.replies.length)}</div>
			{#each lines as line (line.key)}
				{#if line.kind === "day"}
					<div class="p-daysep" role="separator">{line.label}</div>
				{:else}
					<ChatMessage message={line.message} cont={line.cont} root editing={editing === line.message.id} {...messageActions(chat, thread, line.message, editActions)} />
				{/if}
			{/each}
		{/if}
	</div>
	{#if thread.error && root}<div class="p-alert danger err" role="alert">{thread.error}</div>{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="send" onkeydowncapture={(e) => editLastKey(e, thread.composer.value, () => (editing = thread.lastOwn?.id ?? null))}>
		<Composer {...composerProps(thread.composer)} placeholder={composerPlaceholder(conv, true)} label="Reply in thread" sources={["upload"]} disabled={!root} compact onSubmit={() => void thread.send()} />
		{#if conv.kind !== "dm"}
			<label class="also p-c3">
				<input type="checkbox" checked={thread.alsoInChannel} onchange={(e) => (thread.alsoInChannel = e.currentTarget.checked)} />
				Also send to {where}
			</label>
		{/if}
	</div>
</aside>

<style>
	.panel {
		width: 360px;
		flex: none;
		border-left: 1px solid var(--line);
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.where {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.grow {
		flex: 1;
	}
	.note {
		margin: 8px 16px;
	}
	.err {
		margin: 0 12px 6px;
	}
	.send {
		flex: none;
		padding: 0 12px 12px;
	}
	.also {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 6px;
		font-size: var(--text-sm);
	}
	.panel :global(.phone-back) {
		display: none;
	}
	@media (max-width: 760px) {
		/* The phone (W38): the thread is its own screen, Back returns to the conversation; 44px tap targets. */
		.panel {
			position: fixed;
			inset: 0;
			width: auto;
			z-index: 20;
			border-left: 0;
		}
		.panel :global(.phone-back) {
			display: inline-grid;
		}
		.panel :global(.desk-close) {
			display: none;
		}
		.panel :global(.p-ib),
		.panel :global(.p-btn) {
			min-width: 44px !important;
			min-height: 44px !important;
		}
	}
</style>
