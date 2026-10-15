<script lang="ts">
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal } from "@yard/shared/ui";
	/** `open` is driven by the controls panel's "Open" action; the dialog's own Close hides it again. */
	let { open = false, width = 520, modal = true, sheet = false, draggable = false, title = "Rename project" }: { open?: boolean; width?: number; modal?: boolean; sheet?: boolean; draggable?: boolean; title?: string } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Open the dialog</Button>
{#if shown}
	<Modal {width} {modal} {sheet} {draggable} label={title} onclose={() => (shown = false)}>
		<DialogHeader {title} description="Opened from the controls. Escape or Close dismisses it." />
		<DialogBody>Dialog content goes here.</DialogBody>
		<DialogFooter><Button variant="ghost" onclick={() => (shown = false)}>Close</Button></DialogFooter>
	</Modal>
{/if}
