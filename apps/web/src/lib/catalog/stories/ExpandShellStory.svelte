<script lang="ts">
	import { Button, ExpandShell } from "@yard/shared/ui";
	let { open = false, variant = "overlay", title = "northport/atlas" }: { open?: boolean; variant?: "overlay" | "full"; title?: string } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Open the explorer</Button>
{#if shown}
	<ExpandShell kind="Repository" {title} {variant} oncollapse={() => (shown = false)}>
		<div class="p-4 text-(length:--text-sm)/(--lh) text-(--text-2)">The expanded content fills the shell. Close, Esc or a press on the scrim closes it.</div>
	</ExpandShell>
{/if}
