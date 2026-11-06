<script lang="ts">
	import { Button, SidebarCustomizeDialog, type SidebarCustomizeItem } from "@yard/shared/ui";
	/** `open` is driven by the controls panel's "Open" action. */
	let { open = false, hideFirst = false }: { open?: boolean; hideFirst?: boolean } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	const base: SidebarCustomizeItem[] = [
		{ id: "docs", label: "Docs", icon: "file-text", hidden: false },
		{ id: "prototypes", label: "Prototypes", icon: "square-dashed", hidden: false },
		{ id: "canvases", label: "Sheets", icon: "grid", hidden: false },
		{ id: "repos", label: "Repos", icon: "repo", hidden: false },
		{ id: "research", label: "Research", icon: "search", hidden: false },
	];
	let hidden = $state<Record<string, boolean>>({});
	let reordered = $state(false);
	const items = $derived(base.map((i, n) => ({ ...i, hidden: hidden[i.id] ?? (hideFirst && n === 0) })));
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Customize the sidebar</Button>
{#if shown}
	<SidebarCustomizeDialog
		{items}
		ontoggle={(id, h) => (hidden[id] = h)}
		onmove={() => (reordered = true)}
		{reordered}
		onresetorder={() => (reordered = false)}
		onreset={() => (hidden = Object.fromEntries(base.map((i) => [i.id, false])))}
		onclose={() => (shown = false)}
	/>
{/if}
