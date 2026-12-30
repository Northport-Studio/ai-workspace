<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import type { ComposerAttachFind } from "../app/composer/ComposerAttachMenu.svelte";
	import type { ComposerCommand } from "../app/composer-assist.ts";
	import type { PasteTextRule } from "../app/composer/pasted-text.svelte.ts";
	import CommentComposer from "./CommentComposer.svelte";
	import CommentList from "./CommentList.svelte";
	import type { CommentAttachmentChip, CommentItem, CommentMention } from "./comment-item.ts";

	interface Props {
		comments: CommentItem[];
		/** The passage it is about, for a comment on text. */
		quote?: string;
		/** Where in the object it is, in words ("Lines 12–14", "B4", "Point on the canvas"); none for the whole object. */
		place?: string;
		/** Pressing the place goes to it (scrolls to the lines, selects the cell). */
		onplace?: () => void;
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
		/** "From Files": attach files of the project with the Files picker. */
		onfromfiles?: () => void;
		/** What `/` offers in the answer box. */
		commands?: ComposerCommand[];
	}

	let { comments, quote, place, onplace, resolved = false, resolvedBy, canWrite = false, draft, busy = false, ondraft, onreply, onresolve, ondelete, oncancel, mentions = [], attachments = [], onfiles, pasteText = null, accepts, ondropdata, onremoveattachment, onretryattachment, attachFind = null, onscreenshot, onfromfiles, commands = [] }: Props = $props();
</script>

<!-- One comment thread: where it is, what was said, in order, and an answer box. -->
<div class="flex min-w-0 flex-col gap-3" data-comment-thread data-resolved={resolved}>
	{#if place}
		{#if onplace}
			<button type="button" class="flex w-fit items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg" data-comment-place onclick={onplace}><Icon name="map-pin" size={13} />{place}</button>
		{:else}
			<span class="flex items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-comment-place><Icon name="map-pin" size={13} />{place}</span>
		{/if}
	{/if}
	{#if quote}<blockquote class="p-comment-quote m-0">{quote}</blockquote>{/if}
	{#if resolved}<span class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><Status tone="ok" label="Resolved" />{resolvedBy ? `by ${resolvedBy}` : ""}</span>{/if}
	{#if comments.length}<CommentList {comments} {ondelete} />{/if}
	{#if canWrite}
		<CommentComposer
			{draft}
			sendLabel={comments.length ? "Answer" : "Comment"}
			placeholder={comments.length ? "Answer… (@name to tell someone)" : "Comment… (@name to tell someone)"}
			{busy}
			{ondraft}
			onsend={onreply}
			{oncancel}
			{mentions}
			{attachments}
			{onfiles}
			{onfromfiles}
			{pasteText}
			{accepts}
			{ondropdata}
			{onremoveattachment}
			{onretryattachment}
			{attachFind}
			{commands}
			{onscreenshot}
		>
			{#snippet extra()}
				{#if comments.length && onresolve}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onresolve(!resolved)} data-comment-resolve>{resolved ? "Reopen" : "Resolve"}</Button>{/if}
			{/snippet}
		</CommentComposer>
	{/if}
</div>
