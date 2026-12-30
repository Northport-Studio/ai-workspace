<script lang="ts">
	/*
	 * New on the org home (plan O3, `#m-new`): a project (blank, from a template, with repos, a copy of one), then
	 * the org's other things: an automation, an agent, a folder, an upload, a repo, people. Stateless: the page acts.
	 */
	import { Button, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { NEW_OTHER_ROWS, NEW_PROJECT_ROWS, type NewChoice } from "./org-home.ts";

	interface Props {
		/** A guest makes nothing org-wide. */
		guest?: boolean;
		onpick: (choice: NewChoice) => void;
	}

	let { guest = false, onpick }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the menu is open under this button
	let button = $state<HTMLElement | null>(null); // ui-state: the button the menu hangs from

	function pick(id: NewChoice) {
		anchor = null;
		onpick(id);
	}
</script>

<span bind:this={button} class="p-hstack">
	<Button icon="plus" variant="primary" haspopup="menu" expanded={!!anchor} disabled={guest} onclick={() => (anchor = anchor ? null : button)} data-home-new>New</Button>
</span>
{#if anchor}
	<Menu {anchor} label="New" placement="bottom-end" width={240} onclose={() => (anchor = null)} data={{ menu: "m-new" }}>
		<div class="p-mhead">Project</div>
		{#each NEW_PROJECT_ROWS as row (row.id)}
			<MenuItem icon={row.icon} shortcut={row.hint} onselect={() => pick(row.id)}>{row.label}</MenuItem>
		{/each}
		<MenuDivider />
		{#each NEW_OTHER_ROWS as row (row.id)}
			<MenuItem icon={row.icon} onselect={() => pick(row.id)}>{row.label}</MenuItem>
		{/each}
	</Menu>
{/if}
