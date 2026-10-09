<script lang="ts">
	import { getContext, onMount } from "svelte";
	import { DIALOG_TITLE, type DialogTitle } from "../Modal.svelte";

	interface Props {
		title: string;
		description?: string;
		/** Space under the header: 6px above a form (Create spec), 8px in Share and Settings. */
		gap?: 6 | 8;
	}

	let { title, description, gap = 6 }: Props = $props();

	/** The surrounding `Modal` is named by this title (`aria-labelledby`). */
	const dialog = getContext<DialogTitle | undefined>(DIALOG_TITLE);
	const uid = $props.id();
	const id = $derived(dialog?.id ?? `${uid}-title`);
	onMount(() => {
		if (!dialog) return;
		dialog.present = true;
		return () => (dialog.present = false);
	});
</script>

<!-- `data-window-handle`: a draggable `Modal` moves by its header. -->
<div data-window-handle class="flex flex-none flex-col gap-1 px-5 pt-5 {gap === 8 ? 'pb-2' : 'pb-1.5'}">
	<h2 {id} class="m-0 text-h3 font-semibold text-fg">{title}</h2>
	{#if description}<p class="m-0 text-body text-fg-muted">{description}</p>{/if}
</div>
