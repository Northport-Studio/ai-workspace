<script lang="ts">
	/*
	 * "Make a mod": what it should do, its name (and so its id) and whom it is for. The agent writes it in the mod's own
	 * chat and sends it as a draft; the editor opens to watch and review it. The model is `MakeModState`.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Status, TextArea, TextField } from "@yard/shared/ui";
	import type { MakeFor, MakeModState } from "./make-mod-dialog.svelte.ts";

	interface Props {
		model: MakeModState;
		/** Org admins may make an org mod. */
		canOrg: boolean;
		onclose: () => void;
	}

	let { model, canOrg, onclose }: Props = $props();

	async function make(): Promise<void> {
		if (await model.make()) onclose();
	}
</script>

<Modal label="Make a mod" width={560} {onclose}>
	<DialogHeader title="Make a mod" description="Say what it should do. An agent writes it and sends it as a draft; nothing is on before you approve it." />
	<DialogBody>
		<div class="flex flex-col gap-4" data-make-mod>
			<TextArea label="What should it do?" placeholder="Show a payout card when an invoice number comes up in a chat, using the Stripe CLI. Agents can look payouts up too." rows={4} value={model.what} autofocus oninput={(v) => (model.what = v)} />
			<TextField label="Name" placeholder="Stripe payouts" value={model.name} oninput={(v) => (model.name = v)} onenter={() => void make()} hint={model.id ? `Its id: ${model.id}` : "Letters and digits; it becomes the mod's id."} />
			<div class="flex flex-col gap-1.5 text-small">
				<span class="font-semibold">For</span>
				<Segmented items={[{ value: "workspace", label: "This workspace" }, { value: "user", label: "Just me" }, ...(canOrg ? [{ value: "org", label: "The org" }] : [])]} value={model.forWhom} onchange={(v) => (model.forWhom = v as MakeFor)} size="sm" />
			</div>
			{#if model.error}<Status variant="banner" tone="danger" label={model.error} />{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
		<Button variant="primary" size="sm" disabled={!model.ready} loading={model.busy} onclick={() => void make()} data-make-mod-submit>Make the mod</Button>
	</DialogFooter>
</Modal>
