<script lang="ts">
	import { AppRail, Avatar, type RailItem } from "@yard/shared/ui";
	import { ActiveMod, ModNavRow } from "@yard/shared/contract";
	import { countBadges, navRows } from "#lib/workspace/mod-nav.ts";

	const PAYOUTS = ActiveMod.parse({ id: "payouts", name: "Payouts", version: "1.0.0", needs: [], kinds: [], actions: [], views: [], elements: [], nav: [ModNavRow.parse({ id: "payouts", label: "Payouts", icon: "credit-card", page: "/payouts", where: "top", badge: { kind: "payout", where: "Status.state:new" } })] });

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
		// A mod's row with a badge, counted as the org layout counts it.
		...navRows([PAYOUTS], "", null, countBadges([PAYOUTS], (app) => (counts && app === "payouts" ? 3 : 0))).map((row) => ({ id: row.key, label: row.label, icon: row.icon ?? "puzzle", count: row.badge?.count })),
	]);
	const footItems: RailItem[] = [{ id: "settings", label: "Settings", icon: "settings" }];
</script>

<div style="height: 360px">
	<AppRail {items} {footItems} {active} {dense} home="#" onselect={(id) => (active = id)}>
		{#snippet foot()}<a class="p-rail-btn" href="#me" aria-label="Your account" data-tip="Ada Lovelace"><Avatar name="Ada Lovelace" size={24} /></a>{/snippet}
	</AppRail>
</div>
