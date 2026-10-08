<script lang="ts" module>
	export interface AccountMenuItem {
		id: string;
		label: string;
		/** Where it goes; `onselect` is called either way. */
		href?: string;
		/** A line before it. */
		divider?: boolean;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";

	interface Props {
		name: string;
		email: string;
		/** Seed for the avatar's colour: the person's id. */
		seed?: string;
		open: boolean;
		ontoggle: (open: boolean) => void;
		items: AccountMenuItem[];
		onselect: (id: string) => void;
	}

	let { name, email, seed, open, ontoggle, items, onselect }: Props = $props();

	let trigger = $state<HTMLButtonElement | null>(null);
</script>

<!-- The signed-in person, last in the header: their settings, the organization's machines, and signing out. -->
<button
	bind:this={trigger}
	type="button"
	aria-label="Account menu"
	aria-haspopup="menu"
	aria-expanded={open}
	title={name}
	onclick={() => ontoggle(!open)}
	class={["flex-none rounded-full border-none p-[3px] transition-colors duration-100", open ? "bg-surface-hover" : "bg-transparent hover:bg-surface-hover"]}
	data-account-menu
>
	<Avatar {name} {seed} size={24} />
</button>

{#if open}
	<Menu anchor={trigger} placement="bottom-end" width={220} label="Account" onclose={() => ontoggle(false)}>
		<div class="flex min-w-0 flex-col gap-[1px] px-[8px] pb-[7px] pt-[5px]" data-account-who>
			<span class="truncate text-small font-semibold text-fg" title={name}>{name}</span>
			<span class="truncate text-small text-fg-muted" title={email}>{email}</span>
		</div>
		<MenuDivider />
		{#each items as item (item.id)}
			{#if item.divider}<MenuDivider />{/if}
			<MenuItem onselect={() => onselect(item.id)}>{item.label}</MenuItem>
		{/each}
	</Menu>
{/if}
