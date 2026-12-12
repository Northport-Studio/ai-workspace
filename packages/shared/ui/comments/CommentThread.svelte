<script lang="ts">
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";
	import type { ComposerAttachFind } from "../app/composer/ComposerAttachMenu.svelte";
	import Composer from "../app/Composer.svelte";
	import type { ComposerCommand } from "../app/composer-assist.ts";
	import type { PasteTextRule } from "../app/composer/pasted-text.svelte.ts";
	import CommentList from "./CommentList.svelte";
	import type { CommentAttachmentChip, CommentItem, CommentMention } from "./comment-item.ts";

	interface Props {
		comments: CommentItem[];
		/** The passage it is about, for a comment on text. */
		quote?: string;
		resolved?: boolean;
		/** Who resolved it, when it is resolved. */
		resolvedBy?: string;
		/** The caller may answer, resolve and reopen (not a viewer). */
		canWrite?: boolean;
		draft: string;
		busy?: boolean;
		ondraft: (text: string) => void;
		onreply: () => void;
		onresolve?: (resolved: boolean) => void;
		ondelete?: (id: string) => void;
		/** Esc in the answer box. */
		oncancel?: () => void;
		/** People `@` offers. */
		mentions?: CommentMention[];
		/** What the answer being written has attached; with `onfiles` it can attach files. */
		attachments?: CommentAttachmentChip[];
		onfiles?: (files: File[]) => void;
		/** Long pasted text becomes a file given to `onfiles` (`Composer`'s `pasteText`). */
		pasteText?: PasteTextRule | null;
		accepts?: (types: readonly string[]) => boolean;
		ondropdata?: (data: DataTransfer) => void;
		onremoveattachment?: (id: string) => void;
		onretryattachment?: (id: string) => void;
		attachFind?: ComposerAttachFind | null;
		/** "A screenshot" in the paperclip's menu. */
		onscreenshot?: () => void;
		/** What `/` offers in the answer box. */
		commands?: ComposerCommand[];
	}

	let { comments, quote, resolved = false, resolvedBy, canWrite = false, draft, busy = false, ondraft, onreply, onresolve, ondelete, oncancel, mentions = [], attachments = [], onfiles, pasteText = null, accepts, ondropdata, onremoveattachment, onretryattachment, attachFind = null, onscreenshot, commands = [] }: Props = $props();
</script>

<!-- One comment thread: what was said, in order, and an answer box. -->
<div class="flex min-w-0 flex-col gap-3" data-comment-thread data-resolved={resolved}>
	{#if quote}<blockquote class="m-0 rounded-control bg-bg-subtle px-3 py-2 text-small text-fg-muted">{quote}</blockquote>{/if}
	{#if resolved}<span class="flex items-center gap-1.5 text-small text-fg-muted"><Status tone="ok" label="Resolved" />{resolvedBy ? `by ${resolvedBy}` : ""}</span>{/if}
	{#if comments.length}<CommentList {comments} {ondelete} />{/if}
	{#if canWrite}
		<Composer variant="comment"
			value={draft}
			placeholder={comments.length ? "Answer… (@name to tell someone)" : "Comment… (@name to tell someone)"}
			oninput={ondraft}
			onsend={onreply}
			{oncancel}
			people={mentions}
			{attachments}
			{onfiles}
			{pasteText}
			{accepts}
			{ondropdata}
			{onremoveattachment}
			{onretryattachment}
			{attachFind}
			{onscreenshot}
			{commands}
		>
			{#snippet actions()}
				<div class="flex items-center gap-1.5">
					<Button variant="primary" size="sm" loading={busy} disabled={!draft.trim() && !attachments.length} onclick={onreply}>{comments.length ? "Answer" : "Comment"}</Button>
					{#if comments.length && onresolve}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onresolve(!resolved)}>{resolved ? "Reopen" : "Resolve"}</Button>{/if}
				</div>
			{/snippet}
		</Composer>
	{/if}
</div>
