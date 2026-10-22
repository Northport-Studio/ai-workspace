<script lang="ts">
	/*
	 * The comments of one screen (or one pin) of a prototype: numbered, with author and age, each with its replies, and
	 * one field under them, "Reply, or comment on <screen>". Beside a screen it is a popover; on a phone a bottom sheet.
	 * The list is `CommentList`'s pins and the field is `CommentComposer`: with `onfiles` it attaches too (the paperclip's
	 * menu, a file pasted or dropped on it, and a row dragged from the sidebar or Files through `ondropdata`).
	 * With `onedit` and `ondelete`, the viewer's own open comments and replies have Edit and Delete; Edit swaps the text
	 * for a field (Enter saves, Escape cancels).
	 */
	import type { ComposerAttachFind } from "../app/composer/ComposerAttachMenu.svelte";
	import CommentComposer from "../comments/CommentComposer.svelte";
	import CommentList from "../comments/CommentList.svelte";
	import type { CommentAttachmentChip, CommentItem, CommentMention } from "../comments/comment-item.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** "A · Page", "Comment 1", "New comment". */
		title: string;
		comments: CommentItem[];
		/** The field's placeholder when it does not reply to one comment: "Reply, or comment on A · Page". */
		placeholder: string;
		draft: string;
		/** The comment the field answers, when "Reply" was pressed on one. */
		replyTo?: { id: string; author: string } | null;
		canEdit?: boolean;
		/** A phone: a sheet along the bottom of the screen instead of a popover. */
		sheet?: boolean;
		/** Where the popover sits (absolute), set by what it hangs off. */
		style?: string;
		/** Put the cursor in the field when it opens (a new pin). */
		autofocus?: boolean;
		/** What it says with no comment yet. */
		empty?: string;
		ondraft: (text: string) => void;
		onsubmit: () => void;
		/** "Reply" on a comment, or null to comment on the screen again. */
		onreply?: (id: string | null) => void;
		onclose: () => void;
		/** What the field attaches to the comment it saves. */
		attached?: CommentAttachmentChip[];
		/** The paperclip's search: the workspace's docs and blocks. */
		attachFind?: ComposerAttachFind | null;
		/** Files picked, pasted or dropped. Left out, the field attaches nothing. */
		onfiles?: (files: File[]) => void;
		/** Something dragged from the sidebar or Files was dropped on it. */
		ondropdata?: (data: DataTransfer) => void;
		onunattach?: (id: string) => void;
		onretry?: (id: string) => void;
		/** People `@` offers. */
		mentions?: CommentMention[];
		/** The comment or reply being edited, with its text as it is being changed. */
		editing?: { id: string; text: string } | null;
		/** "Edit" on one of the viewer's own, or null to stop editing. */
		onedit?: (id: string | null) => void;
		oneditdraft?: (text: string) => void;
		onsave?: () => void;
		/** "Delete" on one of the viewer's own: it goes, with the replies under it. */
		ondelete?: (id: string) => void;
	}

	let { title, comments, placeholder, draft, replyTo = null, canEdit = true, sheet = false, style = "", autofocus = false, empty = "No comments yet.", ondraft, onsubmit, onreply, onclose, attached = [], attachFind = null, onfiles, ondropdata, onunattach, onretry, mentions = [], editing = null, onedit, oneditdraft, onsave, ondelete }: Props = $props();

	let input = $state<HTMLTextAreaElement>();
	$effect(() => {
		if (replyTo && input) input.focus();
	});

	let editField = $state<HTMLTextAreaElement>();
	const editingId = $derived(editing?.id ?? null);
	$effect(() => {
		if (editingId && editField) editField.focus();
	});

	function editKeys(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			if (editing?.text.trim()) onsave?.();
		} else if (event.key === "Escape") {
			onedit?.(null);
		}
	}
</script>

{#if sheet}
	<button type="button" class="fixed inset-0 z-40 border-none bg-scrim p-0" aria-label="Close comments" onclick={onclose}></button>
{/if}
<div
	role="dialog"
	tabindex="-1"
	aria-label={`Comments on ${title}`}
	class={sheet
		? "fixed inset-x-0 bottom-0 z-50 flex max-h-[70vh] flex-col gap-2 rounded-t-panel border border-b-0 border-line-strong bg-surface px-3 pb-[calc(12px+var(--safe-bottom,0px))] pt-2 shadow-overlay"
		: "absolute z-30 flex max-h-[420px] w-[340px] max-w-[calc(100vw-32px)] flex-col gap-2 rounded-panel border border-line-strong bg-surface p-2.5 shadow-overlay"}
	{style}
	data-screen-comments
>
	{#if sheet}<span class="mx-auto h-1 w-10 flex-none rounded-full bg-line-strong" aria-hidden="true"></span>{/if}
	<span class="flex flex-none items-center gap-2 text-small">
		<span class="min-w-0 flex-1 truncate font-semibold text-fg">{title}</span>
		<IconButton label="Close" size={sheet ? 36 : 24} onclick={onclose}><Icon name="close" size={12} /></IconButton>
	</span>
	{#if comments.length}
		<CommentList variant="pins" {comments} onreply={canEdit && onreply ? (id) => onreply(id) : undefined} onedit={canEdit && onedit ? (id) => onedit(id) : undefined} ondelete={canEdit ? ondelete : undefined} editing={editingId} {editor} />
	{:else}
		<p class="m-0 px-1 text-small text-fg-muted">{empty}</p>
	{/if}
	{#if canEdit}
		{#if replyTo && onreply}
			<span class="flex flex-none items-center gap-1.5 px-1 text-small text-fg-muted">Replying to {replyTo.author}<button type="button" class="border-none bg-transparent p-0 text-small text-fg-muted underline hover:text-fg" onclick={() => onreply(null)}>Cancel</button></span>
		{/if}
		<div class="flex-none">
			<CommentComposer
				variant="inline"
				value={draft}
				placeholder={replyTo ? `Reply to ${replyTo.author}` : placeholder}
				enterSends
				{autofocus}
				maxRows={5}
				sendLabel="Save comment"
				data={{ "data-screen-comment-field": true }}
				onfield={(el) => (input = el)}
				oninput={ondraft}
				onsend={onsubmit}
				oncancel={() => (replyTo && onreply ? onreply(null) : onclose())}
				attachments={attached}
				{onfiles}
				{ondropdata}
				{attachFind}
				onremoveattachment={onunattach}
				onretryattachment={onretry}
				{mentions}
				suggestPlacement={sheet ? "above" : "below"}
			/>
		</div>
	{/if}
</div>

{#snippet editor(_comment: CommentItem)}
	{#if editing}
		<span class="flex min-w-0 flex-col gap-1.5" data-comment-editing>
			<textarea
				bind:this={editField}
				rows="2"
				class="min-h-9 w-full min-w-0 resize-y rounded-control border border-line-strong bg-surface px-2 py-1.5 text-small text-fg outline-none focus:border-accent"
				aria-label="Edit your comment"
				value={editing.text}
				oninput={(event) => oneditdraft?.((event.currentTarget as HTMLTextAreaElement).value)}
				onkeydown={editKeys}
			></textarea>
			<span class="flex items-center justify-end gap-3">
				<button type="button" class="border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg hover:underline" onclick={() => onedit?.(null)}>Cancel</button>
				<button type="button" class="border-none bg-transparent p-0 text-small font-medium text-accent-text hover:underline disabled:opacity-50 disabled:no-underline" disabled={!editing.text.trim()} data-comment-save onclick={() => onsave?.()}>Save</button>
			</span>
		</span>
	{/if}
{/snippet}
