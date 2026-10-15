<script lang="ts">
	import { Button, SidebarCustomizeDialog, type SidebarCustomizeItem } from "@yard/shared/ui";
	/** `open` is driven by the controls panel's "Open" action. */
	let { open = false, hideFirst = false }: { open?: boolean; hideFirst?: boolean } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	const base: SidebarCustomizeItem[] = [
		{ id: "monitors", label: "Monitors", icon: "activity", hidden: false, group: "places" },
		{ id: "apps", label: "Apps", icon: "layers", hidden: false, group: "places" },
		{ id: "docs", label: "Docs", icon: "file", hidden: false, group: "content" },
		{ id: "projects", label: "Projects", icon: "folder", hidden: false, group: "content" },
	];
	let hidden = $state<Record<string, boolean>>({});
	const items = $derived(base.map((i, n) => ({ ...i, hidden: hidden[i.id] ?? (hideFirst && n === 0) })));
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Customize the sidebar</Button>
{#if shown}
	<SidebarCustomizeDialog
		{items}
		ontoggle={(id, h) => (hidden[id] = h)}
		onmove={() => {}}
		onreset={() => (hidden = Object.fromEntries(base.map((i) => [i.id, false])))}
		onclose={() => (shown = false)}
	/>
{/if}
