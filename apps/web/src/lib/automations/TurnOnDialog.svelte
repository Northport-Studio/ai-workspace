<!--
	Turn on, for an automation whose steps need secrets that have no value: asks for them, saves them and turns it on.
	The values are sealed in the browser and never shown again. Stateless: the page passes `AutomationsState`'s `asking`.
-->
<script lang="ts">
	import type { AutomationSummary } from "@yard/shared/contract";
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, TextField } from "@yard/shared/ui";

	interface Props {
		automation: AutomationSummary;
		busy?: boolean;
		onsubmit: (values: Record<string, string>) => void;
		onclose: () => void;
	}

	let { automation, busy = false, onsubmit, onclose }: Props = $props();

	// ui-state: what is typed and not saved yet, by name
	let typed = $state<Record<string, string>>({});
	const ready = $derived(automation.needs.every((name) => typed[name]));

	function submit() {
		if (ready && !busy) onsubmit(Object.fromEntries(automation.needs.map((name) => [name, typed[name]!])));
	}
</script>

<Modal width={460} label="Turn on {automation.title}" {onclose}>
	<DialogHeader title="Turn on {automation.title}" description="Its steps need {automation.needs.length === 1 ? 'a secret that has' : 'secrets that have'} no value yet. It stays off until then." />
	<DialogBody>
		{#each automation.needs as name, i (name)}
			<TextField label={name} type="password" mono autocomplete="off" autofocus={i === 0} value={typed[name] ?? ""} oninput={(v) => (typed[name] = v)} onenter={submit} data={{ "data-turn-on-secret": name }} />
		{/each}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="circle-play" disabled={!ready || busy} onclick={submit} data-turn-on-submit>Save and turn on</Button>
	</DialogFooter>
</Modal>
