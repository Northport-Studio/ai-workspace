<script lang="ts">
	import { AppRail, Avatar, type RailItem } from "@yard/shared/ui";
	import { ActiveMod, ModNavRow } from "@yard/shared/contract";
	import { countBadges, navRows } from "#lib/workspace/mod-nav.ts";

	const STUDIO = ActiveMod.parse({ id: "studio", name: "Studio", version: "1.0.0", needs: [], kinds: [], actions: [], views: [], elements: [], nav: [ModNavRow.parse({ id: "studio", label: "Studio", icon: "clapperboard", page: "/studio", where: "top", badge: { kind: "showcase", where: "Status.state:new" } })] });

	interface Props {
		dense: boolean;
		counts: boolean;
	}

	let { dense, counts }: Props = $props();
	// ui-state: the chosen app, so a click moves it.
	let active = $state("inbox");
	const items = $derived<RailItem[]>([
		{ id: "home", label: "Home", icon: "house", keys: "G H" },
		{ id: "inbox", label: "Inbox", icon: "inbox", count: counts ? 4 : undefined, keys: "G I" },
		{ id: "chat", label: "Chat", icon: "message-square" },
		{ id: "board", label: "Items", icon: "square-kanban", dot: counts, sep: true },
		{ id: "runs", label: "Runs", icon: "play", dot: counts ? "danger" : undefined },
		// A mod's row with a badge (Studio: new Worth showing and videos to review), counted as the org layout counts it.
		...navRows([STUDIO], "", null, countBadges([STUDIO], (app) => (counts && app === "studio" ? 3 : 0))).map((row) => ({ id: row.key, label: row.label, icon: row.icon ?? "clapperboard", count: row.badge?.count })),
	]);
	const footItems: RailItem[] = [{ id: "settings", label: "Settings", icon: "settings" }];
</script>

<div style="height: 360px">
	<AppRail {items} {footItems} {active} {dense} home="#" onselect={(id) => (active = id)}>
		{#snippet foot()}<a class="p-rail-btn" href="#me" aria-label="Your account" data-tip="Ada Lovelace"><Avatar name="Ada Lovelace" size={24} /></a>{/snippet}
	</AppRail>
</div>
