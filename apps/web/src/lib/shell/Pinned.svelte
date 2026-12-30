<script lang="ts">
	import { ContextMenu, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import type { OrgPinRow } from "./places.ts";

	/**
	 * The sidebar's Pinned (plan F38): the person's pins in the org, in their order, then "All pinned", the Pinned page
	 * (`/[org]/pinned`, W25) that shows them in full.
	 */
	interface Props {
		pins: OrgPinRow[];
		current: string;
		/** The Pinned page's address. */
		href: string;
		onunpin: (id: string) => void;
		onmove: (id: string, to: number) => void;
	}

	let { pins, current, href, onunpin, onmove }: Props = $props();

	const ICON: Record<string, IconName> = { item: "square-check", doc: "file-text", file: "file", run: "play", automation: "workflow", app: "app-window", canvas: "layout-dashboard", prototype: "pen-tool", photo: "images" };
</script>

<SidebarGroup label="Pinned">
	{#each pins as pin, i (pin.id)}
		<ContextMenu
			items={[
				{ id: "up", label: "Move up", icon: "arrow-up", disabled: i === 0 },
				{ id: "down", label: "Move down", icon: "arrow-down", disabled: i === pins.length - 1 },
				{ id: "sep", separator: true },
				{ id: "unpin", label: "Unpin", icon: "pin", danger: true },
			]}
			label="Pin actions"
			onselect={(id) => (id === "unpin" ? onunpin(pin.id) : onmove(pin.id, id === "up" ? i - 1 : i + 2))}
		>
			<SidebarItem label={pin.label} icon={ICON[pin.kind] ?? "pin"} href={pin.href} active={current === pin.href} />
		</ContextMenu>
	{/each}
	<SidebarItem label={pins.length ? "All pinned" : "Pinned"} icon="pin" {href} active={current === href} />
</SidebarGroup>
