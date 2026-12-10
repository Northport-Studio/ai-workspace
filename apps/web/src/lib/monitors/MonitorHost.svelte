<script lang="ts">
	/*
	 * What any page of a workspace can ask the monitors for (`monitorUi`): the "Set up monitors" dialog and a draft opened
	 * with "Needs you" beside it. Mounted once by the workspace layout. What the sidebar's Monitors row says is the
	 * Health checks mod's (`mods/health-checks/lib/Nav.svelte`).
	 */
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import DraftMonitorsDialog from "./DraftMonitorsDialog.svelte";
	import MonitorDraftPanel from "./MonitorDraftPanel.svelte";
	import type { MonitorUi } from "./ui.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** What pages asked the monitors for (`monitorUi`): the dialog and the draft open. */
		monitorUi: MonitorUi;
	}

	let { session, monitorUi }: Props = $props();

	const workspaceId = $derived(session.workspace?.id ?? null);

	// Another workspace: nothing of this one stays open.
	$effect(() => {
		void workspaceId;
		return () => monitorUi.close();
	});
</script>

{#if workspaceId}
	{#if monitorUi.dialog}
		<DraftMonitorsDialog {session} request={monitorUi.dialog} onclose={() => (monitorUi.dialog = null)} />
	{/if}
	{#if monitorUi.draft}
		{#key `${monitorUi.draft.kind}:${monitorUi.draft.id}`}
			<MonitorDraftPanel {session} kind={monitorUi.draft.kind} id={monitorUi.draft.id} onclose={() => (monitorUi.draft = null)} />
		{/key}
	{/if}
{/if}
