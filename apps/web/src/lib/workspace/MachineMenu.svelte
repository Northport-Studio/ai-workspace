<script lang="ts">
	/* "Runs on": the workspace's machines a project can run its commands on, and where more are added. */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Menu, MenuItem } from "@yard/shared/ui";
	import type { MachineChoice } from "./machine-choice.svelte.ts";

	interface Props {
		choice: MachineChoice;
	}

	let { choice }: Props = $props();
</script>

<Menu anchor={choice.anchor} placement="bottom-start" width={280} label="Runs on" onclose={() => (choice.anchor = null)}>
	{#each choice.options as option (option.id ?? "home")}
		<MenuItem icon="server" checked={choice.runnerId === option.id} hint={option.online ? undefined : "Offline"} onselect={() => choice.pick(option.id)}>
			<span class="truncate" data-machine-option={option.id ?? "home"}>{option.name}</span>
		</MenuItem>
	{/each}
	{#if choice.runners.error}<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-danger-text">{choice.runners.error}</p>{/if}
	<MenuItem icon="plus" onselect={() => ((choice.anchor = null), void goto(`/${page.params.org}/w/${page.params.workspace}/computers`))}>Add a machine…</MenuItem>
</Menu>
