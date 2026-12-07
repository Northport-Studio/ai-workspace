<script lang="ts">
	/*
	 * The confirms the projects' selection bar waits on, wherever the projects are selected (the sidebar, the Projects
	 * page): Queue for merge, Close, and Start when it starts more than a few agents at once.
	 */
	import { CloseProjectsDialog, ConfirmDialog, QueueMergeDialog } from "@yard/shared/ui";
	import type { ProjectBulk } from "./project-bulk.svelte.ts";

	interface Props {
		bulk: ProjectBulk;
		/** The workspace waits for checks before it merges from the queue. */
		waitForChecks: boolean;
		/** The queue is being asked to take them. */
		queueBusy: boolean;
		/** "Merge queue settings": the workspace's settings, General. */
		onsettings: () => void;
	}

	let { bulk, waitForChecks, queueBusy, onsettings }: Props = $props();
</script>

{#if bulk.queueing}
	<QueueMergeDialog
		titles={bulk.queueing.items.map((container) => container.title)}
		skipped={bulk.queueing.skipped}
		held={bulk.queueing.held}
		onreview={() => (bulk.queueing = null)}
		{waitForChecks}
		busy={queueBusy}
		onconfirm={(options) => void bulk.queue(options)}
		oncancel={() => (bulk.queueing = null)}
		onsettings={() => {
			bulk.queueing = null;
			onsettings();
		}}
	/>
{/if}

{#if bulk.starting}
	<ConfirmDialog
		title={`Start ${bulk.starting.length} projects?`}
		body={`That is ${bulk.starting.length} agents at work at once, each in its own box, on its own account's usage. They wait in the computer's queue when it is busy.`}
		confirmLabel={`Start ${bulk.starting.length}`}
		busy={bulk.running === "start"}
		onconfirm={() => void bulk.start()}
		oncancel={() => (bulk.starting = null)}
		data-dialog="start-projects"
	/>
{/if}

{#if bulk.closing}
	<CloseProjectsDialog titles={bulk.closing.map((container) => container.title)} busy={bulk.running === "close"} onconfirm={() => void bulk.close()} oncancel={() => (bulk.closing = null)} />
{/if}
