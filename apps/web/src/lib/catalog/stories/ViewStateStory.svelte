<script lang="ts">
	import { Button, ViewState, type ViewStateName } from "@yard/shared/ui";

	let { viewState = "ready", runner = "" }: { viewState?: ViewStateName; runner?: string } = $props();
</script>

<div class="w-full max-w-xl">
	<ViewState {viewState} runnerName={runner || undefined} lastSynced={runner ? "4 min ago" : undefined} emptyTitle="No projects yet" emptyText="Start one from Home." onretry={() => {}}>
		{#snippet children({ offline })}
			<div class="flex items-center justify-between gap-3 rounded-panel border border-line bg-surface p-3 text-small text-fg">
				<span>Resumable uploads, 3 repos</span>
				<Button size="sm" disabled={offline}>Run tests</Button>
			</div>
		{/snippet}
	</ViewState>
</div>
