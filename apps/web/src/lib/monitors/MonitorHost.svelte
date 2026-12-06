<script lang="ts">
	/*
	 * What any page of a workspace can ask the monitors for (`monitorUi`): the "Set up monitors" dialog and a draft opened
	 * with "Needs you" beside it. Mounted once by the workspace layout. It also keeps what the sidebar's Monitors row
	 * says: how many checks fail, else how many wait for a person, and its hover card of every monitor's state.
	 */
	import type { NavCard } from "@yard/shared/ui";
	import { cronStatus, flowStatus } from "./format.ts";
	import { untrack } from "svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import DraftMonitorsDialog from "./DraftMonitorsDialog.svelte";
	import MonitorDraftPanel from "./MonitorDraftPanel.svelte";
	import { monitorsOf } from "./store.svelte.ts";
	import { monitorUi } from "./ui.svelte.ts";

	interface Props {
		session: WorkspaceSession;
	}

	let { session }: Props = $props();

	const workspaceId = $derived(session.workspace?.id ?? null);
	const store = $derived(workspaceId ? monitorsOf(workspaceId) : null);

	// The sidebar's Monitors row: "N failing", else "healthy" when a live monitor has passed and nothing waits, else "unconfigured".
	$effect(() => store?.use(["waiting", "flows", "cron"]));
	const failing = $derived(store ? store.flows.filter((flow) => !!flow.liveAt && flow.active && flow.health === "failing").length + store.cron.filter((monitor) => !!monitor.liveAt && (monitor.status === "failed" || monitor.status === "late" || monitor.status === "stuck")).length : 0);
	// Only a monitor that is on and has reported a good result counts as healthy: paused flows and cron monitors still
	// waiting for a first ping say nothing about health.
	const passing = $derived(store ? store.flows.filter((flow) => !!flow.liveAt && flowStatus(flow).tone === "ok").length + store.cron.filter((monitor) => !!monitor.liveAt && monitor.active && monitor.status === "healthy").length : 0);
	const loaded = $derived(!!store && store.loaded.has("flows") && store.loaded.has("cron") && store.loaded.has("waiting"));
	// The row's hover card: each monitor with its state, failing first.
	const card = $derived.by<NavCard>(() => {
		const rank = { danger: 0, warn: 1, info: 2, ok: 3, neutral: 4 } as const;
		const facts = [
			...(store?.flows ?? []).map((flow) => ({ name: flow.name, state: flowStatus(flow) })),
			...(store?.cron ?? []).map((monitor) => ({ name: monitor.name, state: cronStatus(monitor.status) })),
		]
			.sort((a, b) => rank[a.state.tone ?? "neutral"] - rank[b.state.tone ?? "neutral"])
			.map(({ name, state }) => ({ label: name, value: state.label, tone: state.tone ?? ("neutral" as const) }));
		const waiting = store?.waiting?.count ?? 0;
		return { kind: "Monitors", title: facts.length ? `${facts.length} ${facts.length === 1 ? "monitor" : "monitors"}` : "No monitors yet", facts: facts.slice(0, 10), empty: "Set up checks on the Monitors page.", ...(waiting ? { text: `${waiting} waiting for you` } : {}) };
	});
	$effect(() => {
		const waiting = store?.waiting?.count ?? 0;
		const failed = failing;
		const live = passing;
		const ready = loaded;
		const states = card;
		untrack(() => {
			if (!ready) session.monitorsNav = null;
			else if (failed > 0) session.monitorsNav = { note: { label: `${failed} failing`, tone: "danger" }, card: states };
			else if (live > 0 && waiting === 0) session.monitorsNav = { note: { label: "healthy", tone: "ok" }, card: states };
			else session.monitorsNav = { note: { label: "unconfigured", tone: "warn" }, card: states };
		});
	});
	// Another workspace: nothing of this one stays open.
	$effect(() => {
		void workspaceId;
		return () => monitorUi.close();
	});
</script>

{#if store}
	{#if monitorUi.dialog}
		<DraftMonitorsDialog {session} request={monitorUi.dialog} onclose={() => (monitorUi.dialog = null)} />
	{/if}
	{#if monitorUi.draft}
		{#key `${monitorUi.draft.kind}:${monitorUi.draft.id}`}
			<MonitorDraftPanel {session} kind={monitorUi.draft.kind} id={monitorUi.draft.id} onclose={() => (monitorUi.draft = null)} />
		{/key}
	{/if}
{/if}
