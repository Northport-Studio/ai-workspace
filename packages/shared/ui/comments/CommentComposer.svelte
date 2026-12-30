<script lang="ts">
	/*
	 * The box a comment is written in, on any object (F50): the words, what it attaches (chips with their upload's
	 * progress, error and Retry), and its buttons: Upload (this device), From Files (`onfromfiles`, the Files picker),
	 * then Comment or Answer. A file dropped or pasted on it attaches too (`onfiles`). Stateless: the text and the
	 * attachments come in as props; everything done goes out through callbacks.
	 */
	import Button from "../Button.svelte";
	import CommentField from "../app/composer/CommentField.svelte";
	import type { ComposerAttachFind } from "../app/composer/ComposerAttachMenu.svelte";
	import type { ComposerCommand } from "../app/composer-assist.ts";
	import type { PasteTextRule } from "../app/composer/pasted-text.svelte.ts";
	import type { CommentAttachmentChip, CommentMention } from "./comment-item.ts";

	interface Props {
		draft: string;
		/** "Comment" for a new thread, "Answer" in one. */
		sendLabel?: string;
		placeholder?: string;
		busy?: boolean;
		disabled?: boolean;
		ondraft: (text: string) => void;
		onsend: () => void;
		/** Esc in the field. */
		oncancel?: () => void;
		attachments?: CommentAttachmentChip[];
		/** Files picked with Upload, dropped or pasted; left out, there is no Upload. */
		onfiles?: (files: File[]) => void;
		/** "From Files": pick files of the project to attach; left out, there is no such button. */
		onfromfiles?: () => void;
		onremoveattachment?: (id: string) => void;
		onretryattachment?: (id: string) => void;
		pasteText?: PasteTextRule | null;
		accepts?: (types: readonly string[]) => boolean;
		ondropdata?: (data: DataTransfer) => void;
		attachFind?: ComposerAttachFind | null;
		mentions?: CommentMention[];
		commands?: ComposerCommand[];
		/** "A screenshot" in the paperclip's menu. */
		onscreenshot?: () => void;
		autofocus?: boolean;
		/** Beside the send button: Resolve, Cancel. */
		extra?: import("svelte").Snippet;
	}

	let { draft, sendLabel = "Comment", placeholder = "Comment… (@name to tell someone)", busy = false, disabled = false, ondraft, onsend, oncancel, attachments = [], onfiles, onfromfiles, onremoveattachment, onretryattachment, pasteText = null, accepts, ondropdata, attachFind = null, mentions = [], commands = [], onscreenshot, autofocus = false, extra }: Props = $props();

	let picker = $state<HTMLInputElement>();
	const uploading = $derived(attachments.some((a) => a.progress !== undefined && a.progress < 1 && !a.error));
	const failed = $derived(attachments.some((a) => !!a.error));
	const ready = $derived(!disabled && (!!draft.trim() || attachments.length > 0) && !uploading && !failed);
</script>

<div class="flex min-w-0 flex-col" data-comment-composer>
	<CommentField
		value={draft}
		{placeholder}
		{disabled}
		{autofocus}
		canSend={ready}
		oninput={ondraft}
		onsend={() => ready && onsend()}
		{oncancel}
		{attachments}
		{onfiles}
		{pasteText}
		{accepts}
		{ondropdata}
		{onremoveattachment}
		{onretryattachment}
		{attachFind}
		{mentions}
		{commands}
		{onscreenshot}
	>
		{#snippet actions()}
			<div class="flex min-w-0 flex-wrap items-center gap-1.5">
				{#if onfiles}
					<Button variant="ghost" size="sm" icon="upload" disabled={disabled || busy} onclick={() => picker?.click()} data-comment-upload>Upload</Button>
					<input
						bind:this={picker}
						type="file"
						multiple
						hidden
						onchange={(event) => {
							const input = event.currentTarget;
							const files = [...(input.files ?? [])];
							input.value = "";
							if (files.length) onfiles(files);
						}}
					/>
				{/if}
				{#if onfromfiles}<Button variant="ghost" size="sm" icon="folder" disabled={disabled || busy} onclick={onfromfiles} data-comment-from-files>From Files</Button>{/if}
				<span class="flex-1"></span>
				{@render extra?.()}
				<Button variant="primary" size="sm" loading={busy} disabled={!ready} onclick={onsend} data-comment-send>{sendLabel}</Button>
			</div>
		{/snippet}
	</CommentField>
</div>
