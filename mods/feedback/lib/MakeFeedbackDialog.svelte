<script lang="ts">
	/*
	 * The Make dialog of the Feedback page: the start box over the inbox, on the dialog's own draft. With several entries,
	 * "One project" or "One per entry" under it. Sending makes it and says so in a toast; the inbox stays.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented } from "@yard/shared/ui";
	import StartBox from "@yard/web/lib/workspace/StartBox.svelte";
	import type { FeedbackMakeDialog, MakeSplit } from "./make-dialog.svelte.ts";

	interface Props {
		dialog: FeedbackMakeDialog;
		onclose: () => void;
	}

	let { dialog, onclose }: Props = $props();
	const draft = $derived(dialog.draft);
	// While it makes something, Escape, the scrim and Cancel wait for it.
	const close = () => !dialog.busy && onclose();
	// The text takes the focus once the dialog has given it to its first control: the request is what is edited here.
	let composer = $state<HTMLElement>(); // ui-state: the composer's element
	$effect(() => {
		const frame = requestAnimationFrame(() => composer?.querySelector<HTMLElement>("[data-composer-text]")?.focus());
		return () => cancelAnimationFrame(frame);
	});
</script>

<Modal width={640} label={dialog.title} sheet onclose={close} data-feedback-dialog="make">
	<div class="mfd" data-feedback-make-dialog={dialog.split} data-feedback-make-mode={draft.mode} data-feedback-make-count={String(dialog.entries.length)}>
		<DialogHeader title={dialog.title} description={`From ${dialog.entries.length === 1 ? `"${dialog.label}"` : dialog.label}. You stay in the inbox: a message says what was made, with a link to it.`} />
		<DialogBody>
			{#if dialog.several}
				<div class="p-vstack" data-feedback-make-split>
					<Segmented items={dialog.splitItems} value={dialog.split} role="radio" label="Make one or one per entry" disabled={dialog.busy || !dialog.eachAllowed} onchange={(value) => dialog.choose(value as MakeSplit)} />
					<p class="p-sm p-c3 mfd-p" data-feedback-make-split-note>{dialog.splitNote}</p>
				</div>
			{/if}
			<div data-feedback-make-composer bind:this={composer}>
				<StartBox {draft} autofocus rows={5} placeholder={dialog.placeholder} ready={dialog.split === "each" && dialog.several} startLabel={dialog.startLabel} onsubmit={() => void dialog.send()} sending={dialog.busy} />
			</div>
			{#if dialog.repoHint}
				<p class="p-sm p-c3 mfd-p" data-feedback-make-repo-hint>No repository attached: add one with @ so the agent can change code.</p>
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button size="sm" disabled={dialog.busy} onclick={close}>Cancel</Button>
		</DialogFooter>
	</div>
</Modal>

<style>
	.mfd {
		display: contents;
	}
	.mfd-p {
		margin: 0;
	}
</style>
