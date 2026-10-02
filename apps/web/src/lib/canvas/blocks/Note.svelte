<script lang="ts">
	import { untrack } from "svelte";
	import type { BlockOf } from "@yard/shared/canvas";
	import { NoteBlock } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import type { CanvasState } from "../canvas.svelte.ts";
	import { noteDnd, noteFiles } from "../note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"note">;
	}

	let { canvas, block }: Props = $props();

	/** A double-click's first press comes at most this long before it. */
	const DOUBLE_CLICK_MS = 600;

	let editor = $state<RichEditor>();
	// The block object is replaced on every document change; the text it points at is not.
	const fragment = $derived(canvas.noteFragment(block.id));
	const editing = $derived(canvas.editingId === block.id && !canvas.readOnly);
	/** When the note was last pressed while its text was not being edited. */
	let idlePressAt = -Infinity;

	$effect(() => {
		const target = editor;
		if (editing && target) untrack(() => target.focus(canvas.editingPoint));
	});

	function pressed(event: PointerEvent) {
		if (!editing) idlePressAt = event.timeStamp;
	}

	/**
	 * A double-click on a note opens it full size. Clicking a selected note
	 * already starts editing it in place, so the second click of a
	 * double-click lands in text that has just become editable; what counts is
	 * whether the double-click began on a note that was not being edited. In
	 * one that was, it selects a word as it does in any text, and the label
	 * row above the text is where a double-click still expands.
	 */
	function doubleClicked(event: MouseEvent) {
		// The frame's own double-click would start editing; a note decides for itself.
		event.stopPropagation();
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest("[data-nodrag], button, input, a[href]")) return;
		const inText = !!target?.closest("[contenteditable='true']");
		if (inText && event.timeStamp - idlePressAt > DOUBLE_CLICK_MS) return;
		getSelection()?.removeAllRanges();
		canvas.expand(block.id);
	}
</script>

<!-- Always mounted, so other people's edits show; editable only while this note is being edited. -->
<NoteBlock author={block.by ?? "You"} onpointerdown={pressed} ondblclick={doubleClicked}>
	<RichEditor
		bind:this={editor}
		{fragment}
		provider={canvas.provider}
		user={canvas.user}
		editable={editing}
		writable={!canvas.readOnly}
		files={noteFiles(canvas)}
		dnd={noteDnd(canvas)}
		compact
		placeholder={canvas.readOnly ? undefined : "Type…"}
		onactivate={() => canvas.startEditing(block.id)}
		onfilesover={() => (canvas.filesOver = false)}
	/>
</NoteBlock>
