<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { NoteBlock } from "@yard/shared/ui";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import { relativeTime } from "#lib/code/roots.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	import { NOTE_PLACEHOLDERS, noteDnd, noteFiles } from "../note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"note">;
	}

	let { canvas, block }: Props = $props();

	// The block object is replaced on every document change; the text it points at is not.
	const fragment = $derived(canvas.noteFragment(block.id));
	/** "2d ago": when the note was made, after its author. */
	const time = $derived(block.createdAt ? relativeTime(block.createdAt, canvas.now) || undefined : undefined);
</script>

<!--
	Read-only on the canvas: a click selects the note, a double-click (Enter, "Edit") opens it in the pane beside the
	canvas to be written in. Always mounted, so other people's edits show. Its links and attachments still open, and
	blocks dragged over it from the canvas (an image, a link, a note) still go into it.
-->
{#if canvas.expandedId === block.id}
	<!--
		Being written in the pane beside the canvas : shown here as its lines, still live. One editor per note on a page:
		two editors of one note share its undo history, and each spoils the other's Redo.
	-->
	<NoteBlock author={block.by ?? "You"} {time} preview={canvas.noteLines(block.id)} placeholders={canvas.readOnly ? null : NOTE_PLACEHOLDERS} />
{:else}
	<NoteBlock author={block.by ?? "You"} {time}>
		{#if LoadedEditor}<LoadedEditor
			label="Note"
			{fragment}
			provider={canvas.provider}
			user={canvas.user}
			editable={false}
			writable={!canvas.readOnly}
			blocks={false}
			files={noteFiles(canvas)}
			dnd={noteDnd(canvas)}
			compact
			placeholders={canvas.readOnly ? null : NOTE_PLACEHOLDERS}
			onfilesover={() => (canvas.filesOver = false)}
		/>{/if}
	</NoteBlock>
{/if}
