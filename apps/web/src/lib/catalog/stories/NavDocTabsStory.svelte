<script lang="ts">
	import { DocTabs, type DocTab } from "@yard/shared/ui";

	interface Props {
		closable: boolean;
		agent: boolean;
	}

	let { closable, agent }: Props = $props();
	// ui-state: the open documents and the active one, so close, pin and Ctrl+Tab show their effect.
	let tabs = $state<DocTab[]>([
		{ id: "readme", title: "README.md", icon: "file-text", dirty: true },
		{ id: "app", title: "app.ts", icon: "file-text", pinned: true },
		{ id: "plan", title: "Rollout plan", icon: "file-text", preview: true },
	]);
	// ui-state: see above.
	let active = $state("readme");
	const shown = $derived(agent ? tabs.map((t) => (t.id === "plan" ? { ...t, agent: { label: "Cl", bg: "var(--accent)", name: "Agent" } } : t)) : tabs);

	function close(id: string) {
		const at = tabs.findIndex((t) => t.id === id);
		tabs = tabs.filter((t) => t.id !== id);
		const next = tabs[Math.min(at, tabs.length - 1)];
		if (active === id && next) active = next.id;
	}
</script>

<DocTabs
	tabs={shown}
	{active}
	{closable}
	onselect={(id) => (active = id)}
	onclose={close}
	onpin={(id) => (tabs = tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, preview: !!t.pinned } : t)))}
/>
