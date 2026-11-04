<script lang="ts">
	/*
	 * What the prototypes of a board open over it: the review of the opened one (the same as its page in the library, in
	 * a dialog). A new prototype is asked for in the work composer's Prototype mode.
	 */
	import type { CanvasState } from "./canvas.svelte.ts";
	import PrototypeReviewDialog from "#lib/prototypes/PrototypeReviewDialog.svelte";

	interface Props {
		canvas: CanvasState;
	}

	let { canvas }: Props = $props();

	const opened = $derived(canvas.prototypes.opened);
</script>

{#if opened}
	{#key opened.id}<PrototypeReviewDialog {canvas} block={opened} />{/key}
{/if}
