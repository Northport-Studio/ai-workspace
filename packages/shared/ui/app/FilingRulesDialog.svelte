<script lang="ts">
	/* The filing rules of a library: how the agent files what it makes. Markdown, one rule a line; the agent gets them as written. */
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";
	import TextArea from "../TextArea.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";

	interface Props {
		rules: string;
		/** The rules a library starts with. */
		defaults: string;
		/** Where the library is, as people know it: "Docs". */
		place: string;
		readOnly?: boolean;
		onsave: (rules: string) => void;
		onclose: () => void;
	}

	let { rules, defaults, place, readOnly = false, onsave, onclose }: Props = $props();
	// svelte-ignore state_referenced_locally
	let text = $state(rules); // ui-state: the draft being written, from the rules when the dialog opens; saved by onsave
</script>

<Modal label="Filing rules" width={560} sheet {onclose} data-filing-rules="">
	<div class="px-5 pt-5"><DialogHeader title={`How the agent files things in ${place}`} /></div>
	<div class="flex flex-col gap-3 px-5 pb-5">
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The agent puts what it makes (a write-up, its screenshots, a prototype) where these rules say, the same way every time. Uploads stay where they are until someone moves them.</p>
		<TextArea label="Rules" value={text} rows={8} disabled={readOnly} oninput={(value: string) => (text = value)} />
		<div class="flex items-center gap-2">
			<Button variant="ghost" size="md" disabled={readOnly || text.trim() === defaults.trim()} onclick={() => (text = defaults)}>Back to the defaults</Button>
			<span class="flex-1"></span>
			<Button variant="secondary" size="md" onclick={onclose}>Cancel</Button>
			<Button variant="primary" size="md" disabled={readOnly || !text.trim()} onclick={() => onsave(text)}>Save rules</Button>
		</div>
	</div>
</Modal>
