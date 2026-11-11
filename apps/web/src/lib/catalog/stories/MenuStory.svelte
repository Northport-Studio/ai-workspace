<script lang="ts">
	import { Button, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	let { open = false, width = 220, checked = false }: { open?: boolean; width?: number; checked?: boolean } = $props();
	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	$effect(() => {
		shown = open;
	});
</script>

<span bind:this={anchor} class="inline-flex"><Button variant="secondary" haspopup="menu" expanded={shown} onclick={() => (shown = !shown)}>Open the menu</Button></span>
{#if shown}
	<Menu {anchor} {width} label="Project actions" onclose={() => (shown = false)}>
		<MenuItem {checked} onselect={() => (shown = false)}>Rename</MenuItem>
		<MenuItem onselect={() => (shown = false)}>Duplicate</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => (shown = false)}>Delete</MenuItem>
	</Menu>
{/if}
