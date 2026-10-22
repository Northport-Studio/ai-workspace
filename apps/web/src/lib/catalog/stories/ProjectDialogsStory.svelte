<script lang="ts">
	import { Button, CloseProjectsDialog, QueueMergeDialog } from "@yard/shared/ui";

	let {
		kind = "QueueMergeDialog",
		open = false,
		count = 3,
		skipped = 0,
		waitForChecks = true,
		busy = false,
	}: { kind?: string; open?: boolean; count?: number; skipped?: number; waitForChecks?: boolean; busy?: boolean } = $props();

	const TITLES = ["Checkout: pay with saved cards", "Search results load as you scroll", "Fix the order email's totals", "Dark mode for the admin pages", "Retry webhook deliveries"];
	const titles = $derived(TITLES.slice(0, Math.max(1, count)));

	let shown = $state(false);
	let last = $state("");
	$effect(() => {
		shown = open;
	});
</script>

<div class="flex flex-col items-start gap-3">
	<Button variant="secondary" onclick={() => (shown = true)}>{kind === "CloseProjectsDialog" ? "Close the selected projects" : "Queue the selected projects for merge"}</Button>
	{#if last}<span class="text-small text-fg-muted">{last}</span>{/if}
</div>
{#if shown}
	{#if kind === "CloseProjectsDialog"}
		<CloseProjectsDialog {titles} {busy} onconfirm={() => ((last = `close ${titles.length}`), (shown = false))} oncancel={() => (shown = false)} />
	{:else}
		<QueueMergeDialog
			{titles}
			{skipped}
			{waitForChecks}
			{busy}
			onconfirm={({ method, closeAfter }) => ((last = `queue ${titles.length}, ${method}${closeAfter ? ", then close" : ""}`), (shown = false))}
			oncancel={() => (shown = false)}
			onsettings={() => (last = "open the workspace settings")}
		/>
	{/if}
{/if}
