<script lang="ts">
	import { TabBar, type TabBarItem } from "@yard/shared/ui";

	interface Props {
		counts: boolean;
		disabled: boolean;
	}

	let { counts, disabled }: Props = $props();
	// ui-state: the chosen tab, so the story answers arrows and clicks.
	let value = $state("runs");
	const items = $derived<TabBarItem[]>([
		{ value: "overview", label: "Overview", icon: "file-text" },
		{ value: "runs", label: "Runs", count: counts ? 3 : undefined },
		{ value: "issues", label: "Issues", count: counts ? 12 : undefined },
		{ value: "settings", label: "Settings", disabled },
	]);
</script>

<TabBar {items} {value} label="Project" onchange={(v) => (value = v)} />
