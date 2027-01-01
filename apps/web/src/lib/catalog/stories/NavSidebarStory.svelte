<script lang="ts">
	import { SidebarGroup, SidebarItem } from "@yard/shared/ui";

	interface Props {
		label: string;
		counts: boolean;
		hover: boolean;
	}

	let { label, counts, hover }: Props = $props();
	// ui-state: the current place, so a click moves it.
	let current = $state("inbox");
</script>

<div style="width: 240px">
	<SidebarGroup label="Yard">
		<SidebarItem label="Inbox" icon="inbox" count={counts ? 4 : undefined} strong active={current === "inbox"} onpress={() => (current = "inbox")} />
		<SidebarItem label="Board" icon="square-kanban" active={current === "board"} show={hover ? "hover" : undefined} onpress={() => (current = "board")} />
		<SidebarItem label="Settings" icon="settings" active={current === "settings"} onpress={() => (current = "settings")} />
	</SidebarGroup>
	<SidebarGroup {label}>
		<SidebarItem label="web" dot={3} count={counts ? 12 : undefined} active={current === "web"} onpress={() => (current = "web")} />
		<SidebarItem label="Issues" sub active={current === "issues"} onpress={() => (current = "issues")} />
		<SidebarItem label="runner" dot={5} active={current === "runner"} onpress={() => (current = "runner")} />
	</SidebarGroup>
</div>
