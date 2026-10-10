<script lang="ts">
	/*
	 * The workspace's Monitors view: flows, cron monitors, insight boards, environments and alerts, one section at a
	 * time (`?section=`). Everything here runs on the workspace's runner.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { FlowListItem } from "@yard/shared/contract";
	import { Button, Icon } from "@yard/shared/ui";
	import AlertsSection from "#lib/monitors/AlertsSection.svelte";
	import CronSection from "#lib/monitors/CronSection.svelte";
	import EnvironmentsSection from "#lib/monitors/EnvironmentsSection.svelte";
	import FlowsSection from "#lib/monitors/FlowsSection.svelte";
	import IncidentsSection from "#lib/monitors/IncidentsSection.svelte";
	import InsightsSection from "#lib/monitors/InsightsSection.svelte";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import MonitorsRow from "#lib/monitors/MonitorsRow.svelte";
	import StatusPagesSection from "#lib/monitors/StatusPagesSection.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState, SECTIONS, sectionOf } from "#lib/monitors/view.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";

	const shell = useShell();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const section = $derived(sectionOf(page.url.searchParams));
	const current = $derived(SECTIONS.find((s) => s.id === section)!);
	const store = $derived(monitorsOf(shell.workspace.id));
	const view = $derived(new MonitorsViewState(store, (text, tone) => shell.toast(text, tone)));
	// Monitors live in the API: editing them does not wait for the runner, only running them does.
	const canEdit = $derived(shell.workspace.role !== "viewer");

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.use(["flows", "cron", "environments", "boards", "channels"]));
	$effect(() => (section === "status" || section === "incidents" ? store.use(["pages", "incidents"]) : undefined));
	$effect(() => {
		if (section === "insights") untrack(() => void view.loadSources());
		if (section === "alerts") untrack(() => void view.loadAlerts());
	});

	const runnerNote = $derived(shell.runnerOnline ? "" : " The runner is offline: nothing runs until it is back.");
	const counts = $derived.by(() => {
		const failing = store.flows.filter((f) => f.health === "failing").length + store.cron.filter((c) => c.status === "late" || c.status === "failed" || c.status === "stuck").length;
		const total = store.flows.length + store.cron.length;
		return total ? `${total} ${total === 1 ? "monitor" : "monitors"}, ${failing ? `${failing} failing` : "none failing"}.` : "";
	});

	function create() {
		const kind = { flows: "flow", cron: "cron", insights: "board", environments: "environment", alerts: "channel", status: "page", incidents: "incident" } as const;
		if (section === "insights") void view.loadSources();
		view.open(kind[section]);
	}

	async function run(flow: FlowListItem) {
		try {
			const result = await store.runFlow(flow.id);
			shell.toast(result.status === "passed" ? `${flow.name} passed.` : `${flow.name}: ${result.status === "inconclusive" ? "inconclusive" : "failed"}.`, result.status === "passed" || result.status === "inconclusive" ? undefined : "error");
		} catch (err) {
			shell.toast(`${flow.name} could not run: ${(err as Error).message}`, "error");
		}
	}

	async function resume(flow: FlowListItem) {
		try {
			await store.patchFlow(flow.id, { active: true });
		} catch (err) {
			shell.toast((err as Error).message, "error");
		}
	}

	function created(kind: "flow" | "cron" | "board" | "page" | "incident", id: string) {
		const path = { flow: "flows", cron: "cron", board: "insights", page: "status", incident: "incidents" } as const;
		void goto(`${base}/monitors/${path[kind]}/${id}`);
	}
</script>

<svelte:head><title>Monitors · {shell.workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="monitors" data-monitors-section-open={section}>
	<MonitorsRow {base} {section}>
		{#if canEdit}
			<span class="ml-auto flex flex-none items-center gap-2">
				{#if section === "flows"}<Button variant="secondary" size="sm" class="max-sm:hidden" onclick={() => view.open("import")}>Import</Button>{/if}
				<Button variant="primary" size="sm" onclick={create}><Icon name="plus" size={16} /><span class="max-sm:sr-only">{current.create}</span></Button>
			</span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1240px] flex-col gap-6 px-6 pb-16 pt-6 max-sm:px-4 max-sm:pt-4">
			<header class="flex flex-col gap-1">
				<h1 class="m-0 text-h2 font-semibold">{current.label}</h1>
				<p class="m-0 text-body text-fg-muted">
					Checks run on <span class="font-mono text-small">{shell.workspace.runner?.name ?? "this workspace's runner"}</span>, the runner of this workspace. {counts}{runnerNote}
				</p>
			</header>
			{#if section === "flows"}
				<FlowsSection {view} {base} {canEdit} onrun={run} onresume={resume} />
			{:else if section === "cron"}
				<CronSection {store} {base} />
			{:else if section === "insights"}
				<InsightsSection {view} {base} {canEdit} />
			{:else if section === "environments"}
				<EnvironmentsSection {store} {canEdit} toast={(text, tone) => shell.toast(text, tone)} />
			{:else if section === "alerts"}
				<AlertsSection {view} {canEdit} />
			{:else if section === "status"}
				<StatusPagesSection {store} {base} />
			{:else}
				<IncidentsSection {store} {base} />
			{/if}
		</div>
	</div>
</div>

<MonitorDialogs {view} oncreated={created} />
