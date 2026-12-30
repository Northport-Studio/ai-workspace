<script lang="ts">
	import { AppRail, type RailItem } from "@yard/shared/ui";

	interface Props {
		dense: boolean;
		counts: boolean;
	}

	let { dense, counts }: Props = $props();
	// ui-state: the chosen app, so a click moves it.
	let active = $state("inbox");
	const items = $derived<RailItem[]>([
		{ id: "home", label: "Home", icon: "house" },
		{ id: "inbox", label: "Inbox", icon: "inbox", count: counts ? 4 : undefined },
		{ id: "board", label: "Board", icon: "square-kanban", dot: counts },
		{ id: "chat", label: "Chat", icon: "message-square" },
	]);
	const footItems: RailItem[] = [{ id: "settings", label: "Settings", icon: "settings" }];
</script>

<div style="height: 360px">
	<AppRail {items} {footItems} {active} {dense} home="#" onselect={(id) => (active = id)} />
</div>
