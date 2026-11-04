<script lang="ts">
	import { Button, BulkMenu, type SelectionAction } from "@yard/shared/ui";
	let { open = false, count = 3, running = false }: { open?: boolean; count?: number; running?: boolean } = $props();
	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	$effect(() => {
		shown = open;
	});
	const actions = $derived<SelectionAction[]>([
		{ id: "queue", label: `Queue ${count} for merge`, count },
		{ id: "push", label: `Push 2 of ${count}`, count: 2 },
		{ id: "stop", label: `Stop 1 of ${count}`, count: 1 },
		{ id: "close", label: `Close ${count}`, count, danger: true },
	]);
</script>

<span bind:this={anchor} class="inline-flex"><Button variant="secondary" onclick={() => (shown = !shown)}>Right-click a selected row</Button></span>
{#if shown}
	<BulkMenu {anchor} {count} text={`${count} projects selected`} label={`Actions for ${count} selected projects`} {actions} running={running ? "queue" : null} onaction={() => (shown = false)} onclear={() => (shown = false)} onclose={() => (shown = false)} />
{/if}
