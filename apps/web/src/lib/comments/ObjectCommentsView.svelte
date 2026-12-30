<script lang="ts">
	/*
	 * The comments on one object (F50, A10): its threads, open ones first, each with where it is ("Lines 12–14",
	 * "B4"), an answer box, Resolve and Reopen; then a box for a new comment on the whole object. Drawn by the right
	 * panel's Comments tab and the Files inspector from an `ObjectComments` the page or shell made; "From Files" asks
	 * the caller to open the Files picker for the draft under `key`.
	 */
	import { Banner, Button, CommentComposer, CommentThread, Spinner } from "@yard/shared/ui";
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
	}

	let { comments, title, members = [], me, canWrite = false, href = () => undefined, onfromfiles, onplace }: Props = $props();

	const mentions = $derived(commentMentions(members, me));
	const paste = pasteTextRule(COMMENT_BODY_MAX);
	const newFiles = $derived(comments.filesOf(NEW_THREAD));
</script>

<div class="flex min-h-0 flex-1 flex-col" data-object-comments>
	<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3">
		{#if comments.error}<Banner tone="red">{comments.error}</Banner>{/if}
		{#if comments.loading && !comments.threads.length}
			<div class="flex justify-center p-4"><Spinner size={16} /></div>
		{:else if !comments.shown.length}
			<p class="p-c3 m-0">{comments.resolvedCount ? `No open comments on ${title}.` : `No comments on ${title} yet.`}</p>
		{/if}
		{#each comments.shown as thread (thread.id)}
			{@const files = comments.filesOf(thread.id)}
			{@const place = thread.anchor.kind === "object" ? undefined : (anchorLabel(thread.anchor) ?? undefined)}
			<div class={["border-b border-(--line) pb-4 last:border-b-0", { "opacity-70": thread.resolved }]} data-thread-id={thread.id}>
				<CommentThread
					comments={threadItems(thread, members, me ?? undefined, href)}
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
				/>
			</div>
		{/each}
		{#if comments.resolvedCount}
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
				placeholder="Comment on {title}… (@name to tell someone)"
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
