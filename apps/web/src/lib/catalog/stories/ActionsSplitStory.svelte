<script lang="ts">
	import { SplitButton } from "@yard/shared/ui";

	let { label = "Run", variant = "primary", size = "md", disabled = false, loading = false }: { label?: string; variant?: "primary" | "secondary" | "danger"; size?: "sm" | "md"; disabled?: boolean; loading?: boolean } = $props();

	// ui-state: what the story last did, to show the press reached it.
	let last = $state("");
	const items = [
		{ id: "new", label: "Run in a new container", icon: "box" as const },
		{ id: "debug", label: "Run with the debugger", icon: "bug" as const, hint: "F5" },
		{ id: "clear", label: "Clear the last run", danger: true },
	];
</script>

<div style="display:flex;align-items:center;gap:12px">
	<SplitButton {label} {variant} {size} {disabled} {loading} {items} icon="play" onclick={() => (last = "main")} onselect={(id) => (last = id)} />
	{#if last}<span class="p-label">Chose: {last}</span>{/if}
</div>
