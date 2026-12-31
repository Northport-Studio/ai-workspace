<script lang="ts">
	/*
	 * "Make a mod": what it should do, its name (and so its id) and whom it is for. The agent writes it in the mod's own
	 * chat and sends it as a draft; the editor opens to watch and review it. The model is `MakeModState`.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Status, TextArea, TextField } from "@yard/shared/ui";
	import type { MakeFor, MakeHow, MakeModState } from "./make-mod-dialog.svelte.ts";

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

	const copy = $derived(model.copyOf);
	const title = $derived(copy ? `Copy ${copy.name} as a new mod` : "Make a mod");
	const HOW = [
		{ value: "chat", label: "In the mod editor", title: "Chat with the agent beside the files and drafts" },
		{ value: "project", label: "As a project", title: "A project that writes a spec first, then the mod" },
	];
</script>

<Modal label={title} width={560} {onclose}>
	<DialogHeader {title} description={copy ? "The copy starts from its files under a new name, as a mod of its own. Say what to change and an agent does it; nothing is on before you approve it." : "Say what it should do. An agent writes it and sends it as a draft; nothing is on before you approve it."} />
	<DialogBody>
		<div class="p-form" data-make-mod>
			<TextArea label={copy ? "What should change? (optional)" : "What should it do?"} placeholder={copy ? "Only list the docs of the current project, and show their owner." : "Show a payout card when an invoice number comes up in a chat, using the Stripe CLI. Agents can look payouts up too."} rows={4} value={model.what} autofocus={!model.what} oninput={(v) => (model.what = v)} />
			<TextField label="Name" placeholder={copy ? `My ${copy.name}` : "Stripe payouts"} value={model.name} autofocus={!!model.what} oninput={(v) => (model.name = v)} onenter={() => void make()} hint={model.id && model.id === copy?.id ? "Give the copy a name of its own." : model.id ? `Its id: ${model.id}` : "Letters and digits; it becomes the mod's id."} />
			{#if model.what.trim() && model.host.startProject}
				<div class="p-field" role="group" aria-labelledby="make-mod-how" data-make-mod-how>
					<span class="p-field-label" id="make-mod-how">The agent works on it</span>
					<Segmented label="The agent works on it" items={HOW} value={model.how} onchange={(v) => (model.how = v as MakeHow)} size="sm" />
					<span class="p-field-hint">{model.how === "project" ? "A project opens: its agent writes a spec for you to check, then the mod. Its drafts arrive in the mod editor." : "The mod editor opens with the agent's chat beside the files; its drafts arrive there."}</span>
				</div>
			{/if}
			<div class="p-field" role="group" aria-labelledby="make-mod-for" data-make-mod-for>
				<span class="p-field-label" id="make-mod-for">For</span>
				<Segmented label="For" items={[{ value: "workspace", label: "This project" }, { value: "user", label: "Just me" }, ...(canOrg ? [{ value: "org", label: "The org" }] : [])]} value={model.forWhom} onchange={(v) => (model.forWhom = v as MakeFor)} size="sm" />
			</div>
			{#if model.error}<Status variant="banner" tone="danger" label={model.error} />{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
		<Button variant="primary" size="sm" disabled={!model.ready} loading={model.busy} onclick={() => void make()} data-make-mod-submit>{copy ? "Make the copy" : model.how === "project" && model.what.trim() && model.host.startProject ? "Start the project" : "Make the mod"}</Button>
	</DialogFooter>
</Modal>
