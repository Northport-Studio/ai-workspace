<script lang="ts">
	import { UsagePopover, UsageRing } from "@yard/shared/ui";

	let { open = false, context = 62, withPlans = true }: { open?: boolean; context?: number; withPlans?: boolean } = $props();

	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	$effect(() => {
		shown = open;
	});
	const subscriptions = $derived(
		withPlans
			? [
					{ label: "Claude, this 5 hours", detail: "Resets in 2 h 10 min", value: 41 },
					{ label: "Claude, this week", detail: "Resets on Monday", value: 68 },
					{ label: "Codex, this week", detail: "Resets on Thursday", value: 12 },
				]
			: [],
	);
</script>

<span bind:this={anchor} class="inline-flex"><UsageRing value={context} label="Context in this chat" onclick={() => (shown = !shown)} /></span>
{#if shown}
	<UsagePopover {anchor} placement="bottom-start" context={{ label: "Context", detail: "620k of 1M, Opus 5.5", value: context }} {subscriptions} oncompact={() => (shown = false)} onclear={() => (shown = false)} onclose={() => (shown = false)} />
{/if}
