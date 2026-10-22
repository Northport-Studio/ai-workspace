<script lang="ts">
	/*
	 * What the prototypes of a board open over it: the review of the opened one (the same as its page in the library, in
	 * a dialog), and "New prototype" (hanging from the Add button, a sheet on a phone).
	 */
	import { Modal, Popover, PrototypeForm } from "@yard/shared/ui";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { CanvasState } from "./canvas.svelte.ts";
	import PrototypeReviewDialog from "#lib/prototypes/PrototypeReviewDialog.svelte";

	interface Props {
		canvas: CanvasState;
	}

	let { canvas }: Props = $props();

	const prototypes = $derived(canvas.prototypes);
	const opened = $derived(prototypes.opened);
	const form = $derived(prototypes.form);
	/** The Add button the form hangs from; without it (a phone, a selection, the canvas menu) it is a dialog. */
	const anchor = $derived(form && !form.at && form.links.length === 0 && !viewport.phone ? document.querySelector<HTMLElement>("[data-view='canvas'] [data-tool='add']") : null);
</script>

{#snippet fields()}
	{#if form}
		<PrototypeForm
			what={form.what}
			from={form.from}
			phone={form.phone}
			blocks={prototypes.formBlocks}
			busy={form.busy}
			error={form.error}
			onwhat={(what) => prototypes.setForm({ what })}
			onfrom={(from) => prototypes.setForm({ from })}
			onphone={(phone) => prototypes.setForm({ phone })}
			onsubmit={() => void prototypes.submit()}
		/>
	{/if}
{/snippet}

{#if opened}
	{#key opened.id}<PrototypeReviewDialog {canvas} block={opened} />{/key}
{/if}

{#if form}
	{#if anchor}
		<Popover {anchor} placement="bottom-start" width={400} padding={12} gap={10} label="New prototype" onclose={() => prototypes.closeForm()}>
			<div class="p-1" data-add-prototype>{@render fields()}</div>
		</Popover>
	{:else}
		<Modal width={460} label="New prototype" sheet onclose={() => prototypes.closeForm()} data-add-prototype-dialog="">
			<div class="p-5" data-add-prototype>{@render fields()}</div>
		</Modal>
	{/if}
{/if}
