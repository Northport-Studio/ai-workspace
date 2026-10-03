<script lang="ts">
	/*
	 * A file on the canvas with its preview: a row naming it (type, name,
	 * size) over what is in it. A file with nothing to preview, and one still
	 * uploading, is the plain attachment card.
	 */
	import FileAttachmentBlock from "./FileAttachmentBlock.svelte";
	import FilePreview, { type FilePreviewKind, type FilePreviewText } from "./FilePreview.svelte";

	interface Props {
		name: string;
		/** Already formatted size, e.g. `2.4 MB`. */
		size: string;
		/** Short type label, e.g. `MD`. */
		type: string;
		kind: FilePreviewKind;
		src?: string;
		text?: FilePreviewText;
		/** The block has a height of its own: the preview takes all of it. */
		fill?: boolean;
		offline?: boolean;
		uploading?: boolean;
		/** Upload progress, 0–1. */
		progress?: number;
		/** Where it is in the workspace: shown under the preview, and in full on hover. */
		path?: string;
		/** Only the name, path, size and type (the block's preview is turned off). */
		compact?: boolean;
		onretry?: () => void;
	}

	let { name, size, type, kind, src, text, fill = false, offline = false, uploading = false, progress = 0, path, compact = false, onretry }: Props = $props();

	// A file of unknown kind that turned out to be text when it was read is shown as text.
	const shown = $derived<FilePreviewKind>(kind === "other" && text?.status === "ready" ? "text" : kind);
</script>

{#if uploading || compact || shown === "other"}
	<FileAttachmentBlock {name} size={size || "—"} {type} {path} {uploading} {progress} />
{:else}
	<div class="flex h-full flex-col gap-[7px] overflow-hidden rounded-[12px] border border-line-soft bg-surface-3 p-[8px] leading-[normal]" data-file-block={shown}>
		<FilePreview kind={shown} {name} {src} {text} {fill} {offline} {onretry} />
		<span class="flex flex-none items-baseline gap-[8px] px-[2px] font-mono text-[11px] text-fg-3">
			<span class="min-w-0 flex-1 truncate" title={path ?? name}>{name}</span>
			<span class="flex-none text-[10px] text-fg-5">{size ? `${size} · ` : ""}{type}</span>
		</span>
	</div>
{/if}
