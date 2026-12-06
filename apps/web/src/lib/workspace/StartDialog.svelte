<script lang="ts">
	/*
	 * New (the sidebar's button, ⌘J, a row's "Start work") on any page but Home: Home's start box in a dialog over the
	 * page, so the person stays where they are. On Home the page's own box takes the focus instead. Closing it keeps the
	 * draft; starting something closes it.
	 */
	import { DialogBody, DialogHeader, Modal } from "@yard/shared/ui";
	import StartBox from "./StartBox.svelte";
	import type { WorkDraft } from "./work-draft.svelte.ts";

	interface Props {
		draft: WorkDraft;
	}

	let { draft }: Props = $props();
	const close = () => draft.close();
</script>

<Modal width={680} align="top" sheet label="New project" onclose={close} data-start-dialog="">
	<DialogHeader title="New project" description="Say what needs doing. What is on screen comes along as context." />
	<DialogBody class="pb-5">
		<StartBox {draft} plain autofocus rows={3} placeholder="What needs doing? Type @ to add context, / for actions." onescape={close} onsent={close} />
	</DialogBody>
</Modal>
