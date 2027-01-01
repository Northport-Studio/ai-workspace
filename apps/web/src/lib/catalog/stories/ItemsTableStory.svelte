<script lang="ts">
	// The Projects table of Items (W22): the seven groups with seeded rows; folding is the story's.
	import { ItemsTable, type ItemsTableGroup } from "@yard/shared/ui";

	// `state` is the catalog's prop name; read as `variant` here, so `$state` stays the rune.
	let { state: variant = "groups" }: { state?: "groups" | "folded" | "empty" } = $props();

	const groups: ItemsTableGroup[] = [
		{
			id: "needs_you",
			label: "Needs you",
			icon: "circle-alert",
			tone: "warn",
			rows: [{ id: "c1", title: "Pick a tide data source", sub: "np-41 · Asks a question", agent: "Claude", branches: ["np-41-tides"], additions: 12, deletions: 2, pr: null, checks: null, updated: "4m" }],
		},
		{
			id: "running",
			label: "Working",
			icon: "loader-circle",
			tone: "ok",
			rows: [
				{ id: "c2", title: "Berth booking calendar", sub: "np-38 · Working", agent: "Codex", branches: ["np-38-berths"], additions: 418, deletions: 37, pr: { number: 212, url: "#", state: "open", draft: true }, checks: { state: "running", label: "e2e running" }, updated: "1m" },
				{ id: "c3", title: "Harbour fees in the invoice", sub: "np-36 · Working", agent: "Claude", branches: ["np-36-fees", "np-36-fees-api"], additions: 96, deletions: 14, pr: null, checks: null, updated: "12m" },
			],
		},
		{
			id: "ship",
			label: "Ready to ship",
			icon: "upload",
			tone: "ok",
			rows: [{ id: "c4", title: "Crew roster export", sub: "np-31 · Done", agent: "Claude", branches: ["np-31-roster"], additions: 64, deletions: 9, pr: { number: 207, url: "#", state: "open" }, checks: { state: "pass", label: "42 passed" }, updated: "2h" }],
		},
		{
			id: "merged",
			label: "Merged",
			icon: "git-merge",
			tone: "ok",
			rows: [{ id: "c5", title: "Fix the tide chart's axis", sub: "np-29 · Merged", agent: "Claude", branches: ["np-29-axis"], additions: 8, deletions: 8, pr: { number: 201, url: "#", state: "merged" }, checks: { state: "fail", label: "2 failed" }, updated: "Dec 21" }],
		},
	];

	let folded = $state<string[]>([]); // ui-state: the story's folded groups
	$effect(() => {
		folded = variant === "folded" ? ["running", "merged"] : [];
	});
</script>

<ItemsTable groups={variant === "empty" ? [] : groups} {folded} onfold={(id) => (folded = folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id])} />
