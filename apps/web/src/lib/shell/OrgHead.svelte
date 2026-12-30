<script lang="ts">
	import { goto } from "$app/navigation";
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";

	/**
	 * The sidebar's head (Pane's `.p-side-head`): the org's name, opening its menu (settings, people, other orgs, the
	 * classic view).
	 */
	interface Props {
		name: string;
		slug: string;
		admin: boolean;
		/** Back to the classic chrome (turns the new shell off in this browser). */
		onclassic: () => void;
		/** Fold the sidebar (Mod+\). */
		onfold: () => void;
	}

	let { name, slug, admin, onclassic, onfold }: Props = $props();

	// ui-state: the org menu is open
	let open = $state(false);
	// ui-state: the button the menu hangs off
	let button = $state<HTMLButtonElement | null>(null);

	const go = (href: string) => () => {
		open = false;
		void goto(href);
	};
</script>

<div class="p-side-head">
	<button bind:this={button} type="button" class="p-ws" aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>
		<span class="name">{name}</span>
		<Icon name="chevrons-up-down" class="p-i" />
	</button>
	<button type="button" class="p-ib" aria-label="Hide the sidebar" data-tip="Hide the sidebar (⌘\)" onclick={onfold}><Icon name="panel-left" class="p-i" /></button>
</div>
{#if open}
	<Menu anchor={button} label="Organization" onclose={() => (open = false)}>
		<MenuItem icon="settings" onselect={go(`?org-settings=general`)}>Settings</MenuItem>
		{#if admin}<MenuItem icon="users" onselect={go(`?org-settings=members`)}>People</MenuItem>{/if}
		<MenuItem icon="monitor" onselect={go(`/${slug}/runners`)}>Computers</MenuItem>
		<MenuDivider />
		<MenuItem icon="arrow-right-left" onselect={go("/app")}>Switch organization</MenuItem>
		<MenuItem
			icon="history"
			onselect={() => {
				open = false;
				onclassic();
			}}>Classic view</MenuItem
		>
	</Menu>
{/if}

<style>
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
