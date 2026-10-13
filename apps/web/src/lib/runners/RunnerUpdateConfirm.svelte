<script lang="ts">
	/* "Update now?" while something runs on the runner: what stops, and "Stop and update". Shown while `runners.confirmUpdate` is set. */
	import { ConfirmDialog, RunnerBusyList } from "@yard/shared/ui";
	import { busyRows, type RunnersState } from "#lib/state/runners.svelte.ts";
	import { updateRunner } from "./update.ts";

	let { runners }: { runners: RunnersState } = $props();
</script>

{#if runners.confirmUpdate}
	{@const pending = runners.confirmUpdate}
	{@const target = runners.runners.find((r) => r.id === pending.id)}
	<ConfirmDialog
		title={`Update "${target?.name ?? "the runner"}" now?`}
		body={pending.busy.work.some((item) => item.kind === "turn") ? "This stops what runs on it. These turns resume after the update; terminals and background work do not." : "This stops what runs on it. Terminals and background work do not start again by themselves."}
		confirmLabel="Stop and update"
		busy={runners.updateBusy === pending.id}
		onconfirm={() => target && void updateRunner(runners, target, true)}
		oncancel={() => (runners.confirmUpdate = null)}
	>
		<RunnerBusyList rows={busyRows(pending.busy)} hidden={pending.busy.hidden} />
	</ConfirmDialog>
{/if}
