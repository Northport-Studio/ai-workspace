<script lang="ts">
	import { Button, Popover } from "@yard/shared/ui";
	let { open = false, width = 280, padding = 12 }: { open?: boolean; width?: number; padding?: number | string } = $props();
	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	$effect(() => {
		shown = open;
	});
</script>

<span bind:this={anchor} class="inline-flex"><Button variant="secondary" onclick={() => (shown = !shown)}>Open the popover</Button></span>
{#if shown}
	<Popover {anchor} {width} padding={Number(padding) as 0 | 8 | 12} label="Details" onclose={() => (shown = false)}>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Popover content, closed by Escape or a press outside.</span>
	</Popover>
{/if}
