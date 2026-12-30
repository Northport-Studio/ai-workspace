<script lang="ts">
	/*
	 * `#m-tree`: a worktree row's "…" menu (plan O, O7): Open in editor, Rename branch, Open pull request, Hand to an
	 * agent, Remove worktree. A row that cannot act now stays, disabled. Stateless: the choice goes out.
	 */
	import { Icon, IconButton, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import type { TreeAction, TreeMenuItem } from "./project-home.ts";

	interface Props {
		branch: string;
		items: TreeMenuItem[];
		onselect: (action: TreeAction) => void;
	}

	let { branch, items, onselect }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the open menu's button
</script>

<IconButton label={`More for ${branch}`} variant="bare" size={22} haspopup="menu" expanded={!!anchor} onclick={(e) => (anchor = anchor ? null : (e.currentTarget as HTMLElement))} data-tree-menu={branch}><Icon name="ellipsis" class="p-i" /></IconButton>
{#if anchor}
	<Menu {anchor} placement="bottom-end" label={`Worktree ${branch}`} onclose={() => (anchor = null)} data={{ "m-tree": branch }}>
		{#each items as item (item.id)}
			{#if item.id === "remove"}<MenuDivider />{/if}
			<MenuItem icon={item.icon} tone={item.danger ? "danger" : "default"} disabled={item.disabled} onselect={() => onselect(item.id)}>{item.label}</MenuItem>
		{/each}
	</Menu>
{/if}
