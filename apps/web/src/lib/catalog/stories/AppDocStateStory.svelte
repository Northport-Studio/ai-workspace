<script lang="ts">
	import { DocStateChip, DocStateLegend, type DocState } from "@yard/shared/ui";

	let {
		kind = "DocStateChip",
		state: current = "working",
		step = "Step 2 of 4 · writing the parser",
		variant = "chip",
	}: { kind?: string; state?: DocState; step?: string; variant?: "chip" | "plain" } = $props();
	// ui-state: the story's own record of the last Stop click, to show the callback fired
	let stopped = $state(0);
</script>

{#if kind === "DocStateLegend"}
	<DocStateLegend {current} />
{:else}
	<div class="flex flex-col gap-2">
		<DocStateChip state={current} {step} {variant} onstop={() => stopped++} />
		{#if stopped}<span class="text-xs text-fg-muted">Stop clicked {stopped}×</span>{/if}
	</div>
{/if}
