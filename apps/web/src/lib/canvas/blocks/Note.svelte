<script lang="ts">
	import { untrack } from "svelte";
	import type { BlockOf } from "@horus/shared/canvas";
	import { NoteBlock } from "@horus/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"note">;
	}

	let { canvas, block }: Props = $props();

	let editor = $state<RichEditor>();
	// The block object is replaced on every document change; the text it points at is not.
	const fragment = $derived(canvas.noteFragment(block.id));
	const editing = $derived(canvas.editingId === block.id && !canvas.readOnly);

	$effect(() => {
		const target = editor;
		if (editing && target) untrack(() => target.focus(canvas.editingPoint));
	});
</script>

<!-- Always mounted, so other people's edits show; editable only while this note is being edited. -->
<NoteBlock author={block.by ?? "You"}>
	<RichEditor bind:this={editor} {fragment} provider={canvas.provider} user={canvas.user} editable={editing} compact placeholder={canvas.readOnly ? undefined : "Type…"} />
</NoteBlock>
