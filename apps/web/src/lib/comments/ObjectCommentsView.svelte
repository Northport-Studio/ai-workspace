<script lang="ts">
	/*
	 * The comments on one object (F50, A10): its threads, open ones first, each with where it is ("Lines 12–14",
	 * "B4"), an answer box, Resolve and Reopen, reactions, and the ⋯ menu (Copy link, Make item, Mute); then a box for a new comment on the whole object. Drawn by the right
	 * panel's Comments tab and the Files inspector from an `ObjectComments` the page or shell made; "From Files" asks
	 * the caller to open the Files picker for the draft under `key`. With `filter`, an Open / Resolved switch heads the
	 * list (a doc's and a photo's comments); a place picked in the object (a passage, a pin) opens a box for it, its
	 * quote above; `extra` adds to each thread (an agent's proposal: Apply, See run).
	 */
	import type { Snippet } from "svelte";
	import { Banner, Button, CommentComposer, CommentThread, Segmented, Spinner } from "@yard/shared/ui";
	import type { CommentThread as Thread } from "@yard/shared/contract";
	import { COMMENT_BODY_MAX } from "@yard/shared/contract";
	import { pasteTextRule } from "#lib/chat/paste-text.ts";
	import { anchorLabel } from "./anchors.ts";
	import { commentCommands } from "./comment-commands.ts";
	import { NEW_THREAD, type ObjectComments } from "./object-comments.svelte.ts";
	import { commentMentions, threadItems, type AttachmentHref, type CommentMember } from "./thread-items.ts";

	interface Props {
		comments: ObjectComments;
		/** What it is called, for the empty line and the box ("Comment on plan.md…"). */
		title: string;
		members?: readonly CommentMember[];
		me?: string;
		canWrite?: boolean;
		href?: AttachmentHref;
		/** "From Files" in a draft's box: the draft's key (`new` or a thread's id). */
		onfromfiles?: (key: string) => void;
		/** Pressing a thread's place: go to it in the object. */
		onplace?: (thread: Thread) => void;
		/** The Open / Resolved switch over the list. */
		filter?: boolean;
		/** What follows a thread (an agent's proposal for it). */
		extra?: Snippet<[Thread]>;
		/** The box for a new comment says this ("Comment, pin one on the photo, @ to ask an agent"). */
		placeholder?: string;
	}

	let { comments, title, members = [], me, canWrite = false, href = () => undefined, onfromfiles, onplace, filter = false, extra, placeholder }: Props = $props();
	const pendingKey = $derived(comments.pending ? `new:${comments.pending.key}` : null);
	const pendingFiles = $derived(pendingKey ? comments.filesOf(pendingKey) : null);
	const openCount = $derived(comments.open.length);

	const mentions = $derived(commentMentions(members, me));
	const paste = pasteTextRule(COMMENT_BODY_MAX);
	const newFiles = $derived(comments.filesOf(NEW_THREAD));
	const offers = $derived(comments.offers);
</script>

<div class="flex min-h-0 flex-1 flex-col" data-object-comments>
	{#if filter}
		<div class="border-b border-(--line) px-3 py-2" data-comments-filter>
			<Segmented
				size="sm"
				label="Show"
				items={[
					{ value: "open", label: openCount ? `Open ${openCount}` : "Open" },
					{ value: "resolved", label: comments.resolvedCount ? `Resolved ${comments.resolvedCount}` : "Resolved" },
				]}
				value={comments.only ?? "open"}
				onchange={(value) => (comments.only = value === "resolved" ? "resolved" : "open")}
			/>
		</div>
	{/if}
	<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3">
		{#if comments.pending && pendingKey && pendingFiles && canWrite}
			<div class="flex flex-col gap-2 border-b border-(--line) pb-4" data-pending-comment>
				<blockquote class="m-0 border-l-2 border-(--accent) pl-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{comments.pending.label}</blockquote>
				<CommentComposer
					draft={comments.drafts[pendingKey] ?? ""}
					sendLabel="Comment"
					placeholder="Comment here… (@name to tell someone, @ an agent to ask it)"
					busy={comments.busy === `start:${pendingKey}`}
					autofocus
					ondraft={(text) => comments.setDraft(pendingKey, text)}
					onsend={() => void comments.startPending()}
					oncancel={() => (comments.pending = null)}
					{mentions}
					attachments={pendingFiles.items}
					onfiles={(list) => pendingFiles.addFiles(list)}
					ondropdata={(data) => pendingFiles.drop(data)}
					onremoveattachment={(id) => pendingFiles.remove(id)}
					pasteText={paste}
					commands={commentCommands({})}
				/>
			</div>
		{/if}
		{#if comments.error}<Banner tone="red">{comments.error}</Banner>{/if}
		{#if comments.loading && !comments.threads.length}
			<div class="flex justify-center p-4"><Spinner size={16} /></div>
		{:else if !comments.shown.length}
			<p class="p-c3 m-0">{comments.only === "resolved" ? `No resolved comments on ${title}.` : comments.resolvedCount ? `No open comments on ${title}.` : `No comments on ${title} yet.`}</p>
		{/if}
		{#each comments.shown as thread (thread.id)}
			{@const files = comments.filesOf(thread.id)}
			{@const place = thread.anchor.kind === "object" ? undefined : (anchorLabel(thread.anchor) ?? undefined)}
			<div class={["border-b border-(--line) pb-4 last:border-b-0", { "opacity-70": thread.resolved }]} data-thread-id={thread.id}>
				<CommentThread
					comments={threadItems(thread, members, me ?? undefined, href, canWrite && offers.react)}
					{place}
					onplace={place && onplace ? () => onplace(thread) : undefined}
					quote={thread.anchor.kind === "text" ? thread.anchor.quote : undefined}
					resolved={thread.resolved}
					resolvedBy={thread.resolvedBy?.name}
					{canWrite}
					draft={comments.drafts[thread.id] ?? ""}
					busy={!!comments.busy?.endsWith(thread.id)}
					ondraft={(text) => comments.setDraft(thread.id, text)}
					onreply={() => void comments.reply(thread.id)}
					onresolve={(resolved) => void comments.setResolved(thread.id, resolved)}
					ondelete={(id) => void comments.remove(id)}
					{mentions}
					attachments={files.items}
					onfiles={(list) => files.addFiles(list)}
					ondropdata={(data) => files.drop(data)}
					onremoveattachment={(id) => files.remove(id)}
					pasteText={paste}
					onfromfiles={onfromfiles ? () => onfromfiles(thread.id) : undefined}
					commands={commentCommands({ resolved: thread.resolved, onresolve: (resolved) => void comments.setResolved(thread.id, resolved) })}
					oncopylink={() => void comments.copyLink(thread.id)}
					onmakeitem={canWrite && offers.makeItem ? (id) => void comments.makeItem(thread.id, id) : undefined}
					onmute={offers.mute ? (muted) => void comments.setMuted(thread.id, muted) : undefined}
					muted={thread.muted ?? false}
					onreact={canWrite && offers.react ? (id, reaction) => void comments.react(thread.id, id, reaction) : undefined}
				/>
				{@render extra?.(thread)}
			</div>
		{/each}
		{#if comments.resolvedCount && !filter}
			<Button size="sm" variant="ghost" icon={comments.showResolved ? "eye-off" : "check-circle"} onclick={() => (comments.showResolved = !comments.showResolved)}>
				{comments.showResolved ? "Hide resolved" : `Show ${comments.resolvedCount} resolved`}
			</Button>
		{/if}
	</div>
	{#if canWrite}
		<div class="border-t border-(--line) p-3" data-new-comment>
			<CommentComposer
				draft={comments.drafts[NEW_THREAD] ?? ""}
				sendLabel="Comment"
				placeholder={placeholder ?? `Comment on ${title}… (@name to tell someone)`}
				busy={comments.busy === `start:${NEW_THREAD}`}
				disabled={!comments.ref}
				ondraft={(text) => comments.setDraft(NEW_THREAD, text)}
				onsend={() => void comments.start()}
				{mentions}
				attachments={newFiles.items}
				onfiles={(list) => newFiles.addFiles(list)}
				ondropdata={(data) => newFiles.drop(data)}
				onremoveattachment={(id) => newFiles.remove(id)}
				pasteText={paste}
				onfromfiles={onfromfiles ? () => onfromfiles(NEW_THREAD) : undefined}
				commands={commentCommands({})}
			/>
		</div>
	{/if}
</div>
