<!--
	The secrets an automation's steps name that have no value yet, each with a field to give it one. The value is
	sealed in the browser and never shown again. Stateless: the page passes the names and saves.
-->
<script lang="ts">
	import { Button, TextField } from "@yard/shared/ui";

	interface Props {
		names: readonly string[];
		busy?: boolean;
		/** Saves a value for the project; true when it was kept. */
		onsave: (name: string, value: string) => Promise<boolean>;
	}

	let { names, busy = false, onsave }: Props = $props();

	// ui-state: what is typed and not saved yet, by name
	let typed = $state<Record<string, string>>({});

	async function save(name: string) {
		const value = typed[name] ?? "";
		if (value && !busy && (await onsave(name, value))) typed[name] = "";
	}
</script>

<section class="p-vstack gap-2" data-automation-needs>
	<h3 class="p-field-label">Needs a value before it can run</h3>
	{#each names as name (name)}
		<form class="p-hstack gap-2" onsubmit={(e) => (e.preventDefault(), void save(name))}>
			<TextField type="password" size="sm" mono autocomplete="off" ariaLabel="Value of {name}" placeholder={name} value={typed[name] ?? ""} oninput={(v) => (typed[name] = v)} data={{ "data-secret": name }} class="secret" />
			<Button size="sm" type="submit" disabled={busy || !typed[name]}>Save</Button>
		</form>
	{/each}
</section>

<style>
	h3 {
		margin: 0;
	}
	form :global(.secret) {
		flex: 1;
		min-width: 0;
	}
</style>
