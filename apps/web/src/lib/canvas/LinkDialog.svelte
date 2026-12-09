<script lang="ts">
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, TextField } from "@yard/shared/ui";
	import { normalizeUrl, type CanvasState } from "./canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
	}

	let { canvas }: Props = $props();

	let url = $state(""); // ui-state: the form's draft
	let title = $state(""); // ui-state: the form's draft
	let error = $state<string | null>(null); // ui-state: what is wrong with the draft

	function close() {
		canvas.linkDialogOpen = false;
		canvas.addAt = null;
	}

	function submit() {
		if (!normalizeUrl(url)) {
			error = "Enter a web address, like figma.com/file/…";
			return;
		}
		if (canvas.addLink(url, title, canvas.addAt ?? undefined)) close();
	}
</script>

<Modal width={460} label="Add a link" onclose={close}>
	<DialogHeader title="Add a link" description="A link block keeps a web page on the canvas as context." />
	<DialogBody>
		<TextField
			label="Address"
			name="link-url"
			value={url}
			placeholder="figma.com/file/…"
			mono
			autofocus
			{error}
			hint="https:// is added when you leave it out."
			oninput={(value) => {
				url = value;
				error = null;
			}}
			onenter={submit}
		/>
		<TextField label="Title (optional)" name="link-title" value={title} placeholder="Shown on the block" oninput={(value) => (title = value)} onenter={submit} />
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="lg" onclick={close}>Cancel</Button>
		<Button variant="primary" size="lg" onclick={submit}>Add link</Button>
	</DialogFooter>
</Modal>
