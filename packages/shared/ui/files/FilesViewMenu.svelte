<script lang="ts">
	/* The "…" of a file tree's header: how the tree is shown. A setting, remembered on this browser. */
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		showHidden: boolean;
		onshowhiddenchange: (value: boolean) => void;
		/** `paper` for the Files view, `dark` for the sidebar. */
		tone?: "dark" | "paper";
	}

	let { showHidden, onshowhiddenchange, tone = "dark" }: Props = $props();

	let anchor = $state<HTMLButtonElement>();
	let open = $state(false);
</script>

<button
	bind:this={anchor}
	type="button"
	title="View options"
	aria-label="View options"
	aria-haspopup="menu"
	aria-expanded={open}
	data-files-view-menu
	class={[
		"grid size-6 flex-none place-items-center rounded-control border-none bg-transparent p-0",
		tone === "paper" ? "text-fg-muted hover:bg-surface-hover hover:text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg",
	]}
	onclick={() => (open = !open)}
>
	<Icon name="ellipsis" size={16} />
</button>

{#if open && anchor}
	<Menu {anchor} placement="bottom-end" label="View options" onclose={() => (open = false)}>
		<MenuItem checked={showHidden} onselect={() => onshowhiddenchange(!showHidden)}>Show hidden files</MenuItem>
	</Menu>
{/if}
