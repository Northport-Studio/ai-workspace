<script lang="ts">
	/* "Update now?" while something runs on the runner: what stops, "Update when idle" and "Stop and update". Shown while `runners.confirmUpdate` is set. */
	import { RunnerUpdateDialog } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { busyRows } from "#lib/format/runners.ts";
	import type { RunnersState } from "#lib/state/runners.svelte.ts";
	import { updateRunner } from "./update.ts";

	let { runners }: { runners: RunnersState } = $props();
</script>

{#if runners.confirmUpdate}
	{@const pending = runners.confirmUpdate}
	{@const target = runners.runners.find((r) => r.id === pending.id)}
	<RunnerUpdateDialog
		runner={target?.name ?? "the computer"}
		version={pending.busy.version ?? target?.version}
		rows={busyRows(pending.busy, Date.now(), page.params.org)}
		hidden={pending.busy.hidden}
		listed={pending.busy.listed}
		whenIdle={pending.busy.whenIdle}
		turns={pending.busy.work.some((item) => item.kind === "turn")}
		busy={runners.updateBusy === pending.id ? runners.updateMode : null}
		onidle={() => target && void updateRunner(runners, target, "idle")}
		onforce={() => target && void updateRunner(runners, target, "force")}
		oncancel={() => (runners.confirmUpdate = null)}
	/>
{/if}
