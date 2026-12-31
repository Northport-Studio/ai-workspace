<script lang="ts">
	/*
	 * A thread beside its channel (W36, `?thread=<id>`): "Thread · #shed", Close (Esc too), the channel's linked
	 * objects and the thread's own (Link thread, or an object dropped on the bar), the first message, its replies and a
	 * composer that can also send the reply to the channel.
	 */
	import { tick } from "svelte";
	import { DropTarget, EmptyState, Icon, IconButton, ObjectChip, ProjectTag, type DragItem, type Hue } from "@yard/shared/ui";
	import { chipType } from "#lib/shell/chip/objects.ts";
	import ChatLinkPicker from "./ChatLinkPicker.svelte";
	import { linkReply, threadLinks } from "./message-cards.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import { composerLinks } from "#lib/composer/sources.svelte.ts";
	import ChatMessage from "./ChatMessage.svelte";
	import { agentHint, composerPlaceholder, editLastKey, headTitle, linkedRefs, repliesLabel, streamLines } from "./chat-model.ts";
	import type { ChatSystem } from "./chat.svelte.ts";
	import type { MessageStream } from "./message-stream.svelte.ts";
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
	// The thread's own links: what its messages reference, the channel's items left to their chips.
	const own = $derived(threadLinks(thread.messages.filter((m) => !m.deletedAt).map((m) => m.body)).filter((l) => !items.some((r) => r.ref === l.ref)));
	const hint = $derived(agentHint(conv, thread.composer.value, thread.composer.attachments.filter((a) => a.kind !== "link").length, true));
	let linking = $state(false); // ui-state: the Link thread picker is open
	let over = $state(0); // ui-state: a drag is over the link bar (enter/leave depth)

	async function link(ref: string, title: string) {
		if (!root) return;
		if (own.some((l) => l.ref === ref) || items.some((r) => r.ref === ref)) return chat.deps.notify("Already linked");
		await thread.post(linkReply(ref, title), [], root.id).catch((err: unknown) => chat.deps.notify(err instanceof Error ? err.message : "Could not link it", "error"));
	}

	function dropped(drops: DragItem[]) {
		over = 0;
		for (const d of drops) void link(`${d.type}:${d.id}`, d.label);
	}

	$effect(() => {
		void thread.messages.length;
		void tick().then(() => log && (log.scrollTop = log.scrollHeight));
	});
</script>

<aside class="p-thread p-ld-aside panel" aria-label="Thread in {where}" data-thread-panel={thread.thread}>
	<div class="p-thread-head">
		<IconButton label="Back to the conversation" class="phone-back" onclick={onclose}><Icon name="arrow-left" size={16} /></IconButton>
		<Icon name="message-square-text" size={16} />
		<span>Thread</span>
		<span class="p-c3 where">{where}</span>
		<span class="grow"></span>
		<IconButton label="Link thread" disabled={!root} onclick={() => (linking = true)} data-link-thread><Icon name="link" size={16} /></IconButton>
		<IconButton label="Close thread" class="desk-close" onclick={onclose}><Icon name="x" size={16} /></IconButton>
	</div>
	<DropTarget
		label="this thread"
		verb="Link to"
		state={over > 0 ? "over" : "idle"}
		hintIcon="link"
		class="p-linkbar"
		onDrop={dropped}
		ondragenter={() => over++}
		ondragleave={() => (over = Math.max(0, over - 1))}
	>
		<span class="p-label p-c3">Linked</span>
		{#if project?.key && project.hue}<ProjectTag key={project.key} hue={project.hue as Hue} name={project.name} />{/if}
		{#each items as r (r.ref)}<ObjectChip type="issue" id={r.id} title={r.id} />{/each}
		{#each own as l (l.ref)}<ObjectChip type={chipType(l.kind)} title={l.title} />{/each}
		{#if !(project?.key && project.hue) && !items.length && !own.length}<span class="p-c3 p-sm p-ell">Nothing yet: Link thread, or drop an object here</span>{/if}
	</DropTarget>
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
		<Composer {...composerProps(thread.composer)} placeholder={composerPlaceholder(conv, true)} label="Reply in thread" sources={["upload", "link"]} objects={composerLinks(thread.composer).props} disabled={!root} compact onSubmit={() => void thread.send()}>
			{#snippet tools()}{#if hint}<span class="p-c3 p-sm p-ell" data-agent-hint>{hint}</span>{/if}{/snippet}
		</Composer>
		{#if conv.kind !== "dm"}
			<label class="p-check also p-c3">
				<input type="checkbox" checked={thread.alsoInChannel} onchange={(e) => (thread.alsoInChannel = e.currentTarget.checked)} />
				<span class="p-box"></span>
				Also send to {where}
			</label>
		{/if}
	</div>
</aside>

{#if linking}
	<ChatLinkPicker {chat} label="Link thread" onpick={(ref, title) => void link(ref, title)} onclose={() => (linking = false)} />
{/if}

<style>
	/* Pane's list/detail (`.p-ld-aside`) gives the panel its width, display and border, and lets it take the
	   conversation's place where there is no room for both. */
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
	/* The whole row is the target: 24px tall (WCAG 2.2 target size), its label included. */
	.also {
		display: flex;
		min-height: 24px;
		margin-top: 4px;
		font-size: var(--text-sm);
	}
	.panel :global(.phone-back) {
		display: none;
	}
	/* Where the thread has taken the conversation's place (Pane's `.p-ld` under 680px), Back returns to it. */
	@container p-ld (max-width: 679px) {
		.panel :global(.phone-back) {
			display: inline-grid;
		}
		.panel :global(.desk-close) {
			display: none;
		}
	}
	/* The phone (W38): the thread is its own screen; 44px tap targets. */
	:global(.p-phone) .panel {
		position: fixed;
		inset: 0;
		z-index: 20;
	}
	:global(.p-phone) .panel :global(.p-ib),
	:global(.p-phone) .panel :global(.p-btn) {
		min-width: 44px !important;
		min-height: 44px !important;
	}
</style>
