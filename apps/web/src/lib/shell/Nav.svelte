<script lang="ts">
	import { SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";

	/** One row of the sidebar's nav: an app's view (My items, Active) or, at Home, a place of the scope. */
	export interface NavItem {
		id: string;
		label: string;
		icon: IconName;
		href: string;
		count?: number;
		/** The count is news (unread). */
		strong?: boolean;
		current: boolean;
	}

	/** The sidebar's first section: the current app's views, or the scope's places at Home. */
	interface Props {
		label?: string;
		items: NavItem[];
	}

	let { label, items }: Props = $props();
</script>

{#if items.length}
	<SidebarGroup {label}>
		{#each items as item (item.id)}
			<SidebarItem label={item.label} icon={item.icon} href={item.href} count={item.count || undefined} strong={item.strong} active={item.current} />
		{/each}
	</SidebarGroup>
{/if}
