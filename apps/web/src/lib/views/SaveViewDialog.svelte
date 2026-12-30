<script lang="ts">
	/**
	 * "Save to mod": which mod gets the view a chat drafted (one of the workspace's, or a new one). It becomes a draft
	 * that someone approves on the Mods page, like every mod change.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Select, TextField } from "@yard/shared/ui";
	import { NEW_MOD, type ViewSaver } from "./save-view.svelte.ts";

	interface Props {
		saver: ViewSaver;
	}

	let { saver }: Props = $props();

	const options = $derived([{ value: NEW_MOD, label: "A new mod" }, ...saver.mods.map((m) => ({ value: m.id, label: m.name }))]);
</script>

<Modal width={480} label="Save to mod" onclose={() => saver.close()} data-dialog="save-view">
	<DialogHeader title="Save to mod" description={`"${saver.title}" becomes a draft of a mod. It shows in the app once someone approves the draft.`} />
	<DialogBody>
		<div class="flex flex-col gap-3">
			<Select label="Mod" value={saver.target} {options} full onchange={(value) => (saver.target = value)} />
			{#if saver.target === NEW_MOD}
				<TextField label="Name" value={saver.newName} oninput={(value) => (saver.newName = value)} data={{ "save-view-name": "" }} />
				<TextField label="Id" hint="Lowercase letters, digits and dashes." mono value={saver.newId} oninput={(value) => (saver.newId = value)} data={{ "save-view-id": "" }} />
			{/if}
			{#if saver.error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{saver.error}</p>{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" size="sm" disabled={saver.busy} onclick={() => saver.close()}>Cancel</Button>
		<Button variant="primary" size="sm" loading={saver.busy} disabled={!saver.valid} onclick={() => void saver.save()} data-save-view-submit>Save draft</Button>
	</DialogFooter>
</Modal>
