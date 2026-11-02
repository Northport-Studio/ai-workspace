<script lang="ts">
	import { PaneOverlay } from "@yard/shared/ui";

	let { depth = 2, expand = true }: { depth?: number; expand?: boolean } = $props();
	const NAMES = ["Rollout plan", "src/grid.ts", "Bulk select"];
	const crumbs = $derived(NAMES.slice(0, depth).map((label) => ({ key: label, label })));
</script>

<div class="relative h-[320px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line bg-surface">
	<p class="m-0 p-4 text-body text-fg-muted">The view under it stays mounted.</p>
	<PaneOverlay {crumbs} onback={() => {}} onclose={() => {}} onexpand={expand ? () => {} : undefined} onjump={() => {}}>
		<p class="m-0 p-4 text-body text-fg">What was opened, in the pane it was clicked in.</p>
	</PaneOverlay>
</div>
