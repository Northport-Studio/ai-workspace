<script lang="ts">
	/*
	 * What any page of a workspace can ask the monitors for (`monitorUi`): the "Draft monitors" dialog, the dialogs
	 * that set a monitor up by hand, and a draft opened with "Needs you" beside it. Mounted once by the workspace
	 * layout. It also keeps what the sidebar's Monitors row says: how many checks fail, else how many wait for a person.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import DraftMonitorsDialog from "./DraftMonitorsDialog.svelte";
	import MonitorDialogs from "./MonitorDialogs.svelte";
	import MonitorDraftPanel from "./MonitorDraftPanel.svelte";
	import { monitorsOf } from "./store.svelte.ts";
	import { monitorUi } from "./ui.svelte.ts";
	import { MonitorsViewState } from "./view.svelte.ts";

	interface Props {
		session: WorkspaceSession;
	}

	let { session }: Props = $props();

	const workspaceId = $derived(session.workspace?.id ?? null);
	const store = $derived(workspaceId ? monitorsOf(workspaceId) : null);
	const view = $derived(store ? new MonitorsViewState(store, (text, tone) => session.toast(text, tone)) : null);
	const base = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);

	// The sidebar's Monitors row: how many checks fail; with none failing, how many drafts and unmerged monitors wait.
	$effect(() => store?.use(["waiting", "flows", "cron"]));
	const failing = $derived(store ? store.flows.filter((flow) => !!flow.liveAt && flow.active && flow.health === "failing").length + store.cron.filter((monitor) => !!monitor.liveAt && (monitor.status === "failed" || monitor.status === "late" || monitor.status === "stuck")).length : 0);
	$effect(() => {
		const count = store?.waiting?.count ?? 0;
		const failed = failing;
		untrack(() => (session.monitorsNav = failed > 0 ? { note: { label: `${failed} failing`, tone: "danger" } } : count > 0 ? { note: { label: `${count} waiting`, tone: "warn" } } : null));
	});
	// Another workspace: nothing of this one stays open.
	$effect(() => {
		void workspaceId;
		return () => monitorUi.close();
	});

	function byHand(kind: "flow" | "import" | "cron" | "environment") {
		monitorUi.dialog = null;
		view?.open(kind);
	}

	function created(kind: "health" | "flow" | "cron" | "board" | "page" | "incident", id: string) {
		if (kind === "flow") void goto(`${base}/monitors/flows/${id}/edit`);
		else if (kind === "cron") void goto(`${base}/monitors/cron/${id}`);
	}
</script>

{#if store && view}
	{#if monitorUi.dialog}
		<DraftMonitorsDialog {session} request={monitorUi.dialog} onhand={byHand} onclose={() => (monitorUi.dialog = null)} />
	{/if}
	<MonitorDialogs {view} oncreated={created} />
	{#if monitorUi.draft}
		{#key `${monitorUi.draft.kind}:${monitorUi.draft.id}`}
			<MonitorDraftPanel {session} kind={monitorUi.draft.kind} id={monitorUi.draft.id} onclose={() => (monitorUi.draft = null)} />
		{/key}
	{/if}
{/if}
