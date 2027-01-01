<script lang="ts">
	import { UseInMenu } from "@yard/shared/ui";
	let { count = 3, compact = false, busy = false }: { count?: number; compact?: boolean; busy?: boolean } = $props();
	const all = [
		{ id: "p1", title: "Checkout redesign" },
		{ id: "p2", title: "Menu prices" },
		{ id: "p3", title: "Onboarding emails" },
		{ id: "p4", title: "Launch page" },
		{ id: "p5", title: "A project with a long name that does not fit the menu" },
	];
	const projects = $derived(all.slice(0, count));
	let last = $state("");
</script>

<div class="flex items-center gap-3">
	<UseInMenu {projects} {compact} {busy} name="brief.pdf" onpick={(id) => (last = all.find((p) => p.id === id)?.title ?? id)} />
	{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Added brief.pdf to {last}</span>{/if}
</div>
