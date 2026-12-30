<script lang="ts">
	import { Button, SidebarCustomizeDialog, type SidebarCustomizeItem, type SidebarPlacementItem } from "@yard/shared/ui";
	/** `open` is driven by the controls panel's "Open" action. */
	let { open = false, hideFirst = false, movePlan = false }: { open?: boolean; hideFirst?: boolean; movePlan?: boolean } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	const base: SidebarCustomizeItem[] = [
		{ id: "docs", label: "Docs", icon: "file-text", hidden: false },
		{ id: "prototypes", label: "Prototypes", icon: "square-dashed", hidden: false },
		{ id: "repos", label: "Repos", icon: "book-marked", hidden: false },
		{ id: "research", label: "Research", icon: "search", hidden: false },
	];
	let hidden = $state<Record<string, boolean>>({});
	const items = $derived(base.map((i, n) => ({ ...i, hidden: hidden[i.id] ?? (hideFirst && n === 0) })));
	const pages: SidebarPlacementItem[] = [
		{ key: "running/running", label: "Running", icon: "activity", where: "top", defaultWhere: "top" },
		{ key: "plan/plan", label: "Plan", icon: "calendar", where: "more", defaultWhere: "more" },
		{ key: "health-checks/monitors", label: "Monitors", icon: "activity", where: "more", defaultWhere: "more" },
	];
	let moved = $state<Record<string, "top" | "more">>({});
	const places = $derived(pages.map((p) => ({ ...p, where: moved[p.key] ?? (movePlan && p.key === "plan/plan" ? "top" : p.where) })));
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Customize the sidebar</Button>
{#if shown}
	<SidebarCustomizeDialog
		{items}
		{places}
		onplace={(key, where) => (moved[key] = where)}
		ontoggle={(id, h) => (hidden[id] = h)}
		onmove={() => {}}
		onreset={() => ((hidden = Object.fromEntries(base.map((i) => [i.id, false]))), (moved = {}))}
		onclose={() => (shown = false)}
	/>
{/if}
