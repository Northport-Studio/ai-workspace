<script lang="ts">
	/* Keep these projects (O20): the projects a machine keeps in full whatever its mode. Stateless. */
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal } from "@yard/shared/ui";
	import type { MachineRow, MachinesSystem } from "./machines.svelte.ts";

	interface Props {
		system: MachinesSystem;
		machine: MachineRow;
	}

	let { system, machine }: Props = $props();
</script>

<Modal width={440} label={`Projects ${machine.name} keeps`} onclose={() => (system.keeping = null)}>
	<DialogHeader title={`Keep on ${machine.name}`} description="These projects stay on it in full, and are never cleared to make space." />
	<DialogBody>
		<div class="kp-list" data-keep-projects>
			{#each system.projects as p (p.id)}
				<Checkbox label={p.name} checked={system.keepPicked.includes(p.id)} onchange={(on) => system.toggleKeep(p.id, on)} />
			{:else}
				<span class="p-c3">The organization has no projects yet.</span>
			{/each}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={() => (system.keeping = null)}>Cancel</Button>
		<Button variant="primary" size="sm" loading={system.busy === "keep"} onclick={() => void system.saveKeep()}>Save</Button>
	</DialogFooter>
</Modal>

<style>
	.kp-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 320px;
		overflow: auto;
	}
</style>
