<script lang="ts">
	/*
	 * The workspace's Monitors: one list. What waits for a person first (drafts on boards, monitors projects have not
	 * merged), then what runs, the environments, the databases stats ask, and alerts, status pages and incidents under one heading. Drafts are
	 * made on boards ("Set up monitors" opens the same dialog the boards have), so this page is where they are found and
	 * turned on. "New monitor" is the other way in: one flow, cron monitor or environment made by hand, live at once.
	 */
	import { tick, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { CronMonitor, FlowListItem } from "@yard/shared/contract";
	import { Button, EmptyState, Icon, ListSection, Menu, MenuItem, MonitorRow, Segmented } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import AlertsSection from "#lib/monitors/AlertsSection.svelte";
	import DatabasesSection from "#lib/monitors/DatabasesSection.svelte";
	import { askAgentToCheck } from "#lib/monitors/changed.ts";
	import { kindCounts, lastRanLine } from "#lib/monitors/draft-text.ts";
	import EnvironmentsSection from "#lib/monitors/EnvironmentsSection.svelte";
	import { barTone, count, cronLine, cronStatus, durationText, flowStatus, runStatus, scheduleLabel } from "#lib/monitors/format.ts";
	import IncidentsSection from "#lib/monitors/IncidentsSection.svelte";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import MonitorsRow from "#lib/monitors/MonitorsRow.svelte";
	import StatusPagesSection from "#lib/monitors/StatusPagesSection.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { monitorUi } from "#lib/monitors/ui.svelte.ts";
	import { groupOf, MonitorsViewState, type MonitorFilter, type MonitorGroup } from "#lib/monitors/view.svelte.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const shell = useShell();
	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const store = $derived(monitorsOf(shell.workspace.id));
	const view = $derived(new MonitorsViewState(store, (text, tone) => shell.toast(text, tone)));
	// Monitors live in the API: editing them does not wait for the runner, only running them does.
	const canEdit = $derived(shell.workspace.role !== "viewer");

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.use(["flows", "cron", "environments", "channels", "pages", "incidents", "waiting"]));
	// New commits to a linked file are what raises "N linked files changed": ask for the repositories to be fetched.
	$effect(() => {
		if (store.loaded.has("flows") && store.loaded.has("cron") && store.loaded.has("environments")) untrack(() => store.checkLinkedFiles());
	});

	// ── What is listed ──────────────────────────────────────────────────
	/** Running: turned on, and not a project's own. A paused one is still listed here, with "Paused". */
	const flows = $derived(store.flows.filter((flow) => flow.liveAt && !flow.containerId));
	const crons = $derived(store.cron.filter((monitor) => monitor.liveAt && !monitor.containerId));
	const environments = $derived(store.environments.filter((env) => env.liveAt && !env.containerId));
	const failingFlow = (flow: FlowListItem) => flowStatus(flow).tone === "danger";
	const failingCron = (monitor: CronMonitor) => monitor.active && (monitor.status === "late" || monitor.status === "failed" || monitor.status === "stuck");
	const failing = $derived(flows.filter(failingFlow).length + crons.filter(failingCron).length);
	const waiting = $derived(store.waiting);
	const draftCount = $derived(waiting?.count ?? 0);
	/** Every draft of the workspace, to say what kinds a tab or a project has. */
	const drafts = $derived([
		...store.flows.filter((m) => !m.liveAt).map((m) => ({ kind: "flow" as const, docId: m.docId, containerId: m.containerId })),
		...store.cron.filter((m) => !m.liveAt).map((m) => ({ kind: "cron" as const, docId: m.docId, containerId: m.containerId })),
		...store.environments.filter((m) => !m.liveAt).map((m) => ({ kind: "environment" as const, docId: m.docId, containerId: m.containerId })),
	]);
	const waitingLine = (kinds: string, total: number, ready: number) => {
		const need = total - ready;
		return `${kinds || count(total, "draft")}. ${[ready ? `${ready} ready` : "", need ? `${need} ${need === 1 ? "needs" : "need"} values` : ""].filter(Boolean).join(", ")}.`;
	};

	// ── Filter and sections ─────────────────────────────────────────────
	let filter = $state<MonitorFilter>("running");
	const asked = $derived(groupOf(page.url.searchParams));
	/** Environments, databases and alerts start folded: the page is about what runs and what waits. An address that names one opens it. */
	let folded = $state.raw<ReadonlySet<MonitorGroup>>(new Set(["environments", "databases", "alerts"]));
	let listEl = $state<HTMLElement>();
	$effect(() => {
		const target = asked;
		if (!target) return;
		untrack(() => {
			filter = "running";
			folded = new Set([...folded].filter((group) => group !== target.group));
			if (target.group === "alerts") void view.loadAlerts();
			// The old address of a section: its heading is brought into view.
			void tick().then(() => (listEl?.querySelector(`[data-monitors-part="${target.section}"]`) ?? listEl?.querySelector(`[data-monitors-group="${target.group}"]`))?.scrollIntoView({ block: "start" }));
		});
	});
	// Insight boards became stats on boards (an old board's own address leads to its tab). What is left of the old
	// Insights section here is its databases: `?section=insights` opens them.
	$effect(() => {
		if (page.url.searchParams.get("section") !== "insights") return;
		untrack(() => {
			filter = "running";
			folded = new Set([...folded].filter((group) => group !== "databases"));
			void view.loadSources();
			void tick().then(() => listEl?.querySelector('[data-monitors-group="databases"]')?.scrollIntoView({ block: "start" }));
		});
	});
	// How many databases there are is said on the folded heading.
	$effect(() => {
		void view;
		untrack(() => void view.loadSources());
	});
	const open = (group: MonitorGroup) => !folded.has(group);
	function toggle(group: MonitorGroup) {
		const next = new Set(folded);
		if (next.has(group)) next.delete(group);
		else next.add(group);
		folded = next;
		if (group === "alerts" && !next.has("alerts")) void view.loadAlerts();
		if (group === "databases" && !next.has("databases")) void view.loadSources();
	}
	const shows = (group: MonitorGroup) => (filter === "running" ? true : filter === "failing" ? group === "running" : group === "drafts" || group === "projects");
	const shownFlows = $derived(filter === "failing" ? flows.filter(failingFlow) : flows);
	const shownCrons = $derived(filter === "failing" ? crons.filter(failingCron) : crons);

	const loaded = $derived(store.loaded.has("flows") && store.loaded.has("cron") && store.loaded.has("waiting"));
	const error = $derived(store.errors.flows ?? store.errors.cron ?? store.errors.waiting ?? null);
	const nothing = $derived(loaded && !error && flows.length + crons.length + environments.length + draftCount === 0);
	const alertsSummary = $derived([store.channels.length ? count(store.channels.length, "channel") : "", store.pages.length ? count(store.pages.length, "page") : "", store.incidents.filter((i) => i.status !== "resolved").length ? count(store.incidents.filter((i) => i.status !== "resolved").length, "open incident") : ""].filter(Boolean).join(", "));
	const runnerNote = $derived(shell.runnerOnline ? "" : "The runner is offline: nothing runs until it is back.");

	// ── Actions ─────────────────────────────────────────────────────────
	let busy = $state<string | null>(null);
	/** "New monitor" is open: the kinds that are made by hand. */
	let newAnchor = $state<HTMLElement | null>(null);

	function byHand(kind: "flow" | "import" | "cron" | "environment") {
		newAnchor = null;
		view.open(kind);
	}

	async function run(flow: FlowListItem) {
		try {
			const result = await store.runFlow(flow.id);
			shell.toast(result.status === "passed" ? `${flow.name} passed.` : `${flow.name}: ${result.status === "inconclusive" ? "inconclusive" : "failed"}.`, result.status === "passed" || result.status === "inconclusive" ? undefined : "error");
		} catch (err) {
			shell.toast(`${flow.name} could not run: ${(err as Error).message}`, "error");
		}
	}

	async function turnOnTab(row: { sheetId: string | null; docId: string; boardName: string; tabName: string }) {
		busy = row.docId;
		try {
			const n = (await store.turnOnReady({ sheetId: row.sheetId })).turnedOn.length;
			shell.toast(n ? `Turned on ${count(n, "monitor")} on ${placeOf(row)}.` : "Nothing was ready to turn on.");
		} catch (err) {
			shell.toast(`The drafts were not turned on: ${(err as Error).message}`, "error");
		} finally {
			busy = null;
		}
	}

	async function mergeProject(project: { id: string; title: string }) {
		busy = project.id;
		try {
			// Without ids the API merges the ready ones, onto the tab the project was made from.
			const result = await unwrap(api.POST("/v1/containers/{id}/merge-outputs", { params: { path: { id: project.id } }, body: {} }));
			shell.toast(result.merged.length ? `Merged ${count(result.merged.length, "monitor")} from "${project.title}" onto ${placeOf(result.target)}.` : "Nothing was ready to merge.");
			void store.load("waiting");
		} catch (err) {
			shell.toast(`The monitors were not merged: ${(err as Error).message}`, "error");
		} finally {
			busy = null;
		}
	}

	function created(kind: "flow" | "cron" | "page" | "incident", id: string) {
		// A flow made by hand has no steps yet: its editor is where they are added.
		const path = { flow: "flows", cron: "cron", page: "status", incident: "incidents" } as const;
		void goto(`${base}/monitors/${path[kind]}/${id}${kind === "flow" ? "/edit" : ""}`);
	}

	const bars = (flow: FlowListItem) => flow.recent.slice(-10).map((r) => ({ tone: barTone(r.status), label: `${runStatus(r.status).label}, ${durationText(r.responseTimeMs)}, ${relativeTime(r.at)}` }));
	const envName = (id: string | null) => store.environment(id)?.name;
	const flowDetail = (flow: FlowListItem) => [scheduleLabel(flow.schedule), envName(flow.environmentId)].filter(Boolean).join(", ");
	const flowNote = (flow: FlowListItem) => (flow.lastRun ? `Last run ${relativeTime(flow.lastRun.startedAt)}, ${durationText(flow.lastRun.durationMs)}` : "Has not run yet");
	/** A tab as the rest of the app names it: its board, then the tab. */
	const placeOf = (row: { sheetId: string | null; docId: string; boardName: string; tabName: string }) => {
		const sheet = session.sheets?.byDoc(row.docId);
		return sheet ? `${session.sheets?.boardOf(sheet.id)?.name ?? row.boardName}, tab ${tabName(sheet)}` : `${row.boardName}, tab ${row.tabName}`;
	};
</script>

<svelte:head><title>Monitors · {shell.workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="monitors" data-monitors-filter={filter}>
	<MonitorsRow {base}>
		<h1 class="m-0 flex-none px-2 text-body font-semibold">Monitors</h1>
		<span class="flex min-w-0 flex-none max-sm:hidden" data-monitors-filters>
			<Segmented
				items={[
					{ value: "running", label: `Running ${flows.length + crons.length}` },
					{ value: "failing", label: `Failing ${failing}` },
					{ value: "drafts", label: `Drafts ${draftCount}` },
				]}
				value={filter}
				onchange={(value) => (filter = value as MonitorFilter)}
				label="Show"
			/>
		</span>
		{#if canEdit}
			<span class="ml-auto flex flex-none items-center gap-2">
				<Button variant="secondary" size="sm" onclick={(event) => (newAnchor = newAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="plus" size={16} /><span>New<span class="max-sm:sr-only">&nbsp;monitor</span></span></Button>
				<Button variant="primary" size="sm" onclick={() => monitorUi.draftMonitors()}>Set up monitors</Button>
			</span>
		{/if}
	</MonitorsRow>
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div bind:this={listEl} class="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-6 pb-16 pt-5 max-sm:px-4 max-sm:pt-4" data-monitors-list>
			<!-- A phone has no room for the filter in the row. -->
			<div class="sm:hidden" data-monitors-filters="phone">
				<Segmented
					items={[
						{ value: "running", label: `Running ${flows.length + crons.length}` },
						{ value: "failing", label: `Failing ${failing}` },
						{ value: "drafts", label: `Drafts ${draftCount}` },
					]}
					value={filter}
					onchange={(value) => (filter = value as MonitorFilter)}
					label="Show"
				/>
			</div>
			{#if runnerNote}<p class="m-0 text-small text-fg-muted" role="status">{runnerNote}</p>{/if}
			{#if !loaded}
				<p class="m-0 text-body text-fg-muted" role="status" data-monitors-state="loading">Loading the monitors.</p>
			{:else if error}
				<p class="m-0 text-body text-danger-text" role="alert" data-monitors-state="error">The monitors could not be read: {error}</p>
			{:else}
				{#if nothing}
					<EmptyState title="No monitors yet" size="page">
						<span data-monitors-state="empty">A flow checks an API with a few HTTP requests, a cron monitor waits for a job to report, and an environment holds the values they use. "Set up monitors" has the agent draft them from your repositories onto a board for you to review; nothing runs until you turn a draft on. "New monitor" makes one by hand.</span>
					</EmptyState>
				{/if}

				{#if shows("drafts") && (waiting?.boards.length || filter === "drafts")}
					<ListSection label="Drafts on boards" count={waiting?.boards.reduce((sum, row) => sum + row.count, 0) ?? 0} open={open("drafts")} ontoggle={() => toggle("drafts")} data={{ "data-monitors-group": "drafts" }}>
						{#each waiting?.boards ?? [] as row (row.docId)}
							<MonitorRow icon="grid" name={placeOf(row)} detail={waitingLine(kindCounts(drafts.filter((d) => d.docId === row.docId && !d.containerId)), row.count, row.ready)} data={{ "data-drafts-tab": row.sheetId ?? "first" }}>
								{#snippet actions()}
									<Button variant="secondary" size="sm" href={tabHref(base, row.sheetId)}>Open board</Button>
									{#if canEdit && row.ready > 0}<Button variant="secondary" size="sm" loading={busy === row.docId} disabled={busy !== null} onclick={() => void turnOnTab(row)}>Turn on {row.ready}</Button>{/if}
								{/snippet}
							</MonitorRow>
						{:else}
							<p class="m-0 px-3 py-3 text-small text-fg-muted" data-monitors-none="drafts">No drafts on a board. "Set up monitors" has the agent draft some from your repositories.</p>
						{/each}
					</ListSection>
				{/if}

				{#if shows("projects") && (waiting?.projects.length || filter === "drafts")}
					<ListSection label="Waiting in projects" count={waiting?.projects.reduce((sum, row) => sum + row.count, 0) ?? 0} open={open("projects")} ontoggle={() => toggle("projects")} data={{ "data-monitors-group": "projects" }}>
						{#each waiting?.projects ?? [] as row (row.id)}
							<MonitorRow icon="branch" name={row.title} detail={waitingLine(kindCounts(drafts.filter((d) => d.containerId === row.id)), row.count, row.ready)} data={{ "data-waiting-project": row.slug }}>
								{#snippet actions()}
									<Button variant="secondary" size="sm" href="{base}/c/{row.slug}">Open project</Button>
									{#if canEdit && row.ready > 0}<Button variant="secondary" size="sm" loading={busy === row.id} disabled={busy !== null} onclick={() => void mergeProject(row)}><Icon name="merge" size={16} />Merge {row.ready}</Button>{/if}
								{/snippet}
							</MonitorRow>
						{:else}
							<p class="m-0 px-3 py-3 text-small text-fg-muted" data-monitors-none="projects">No project has monitors waiting to be merged.</p>
						{/each}
					</ListSection>
				{/if}

				{#if shows("running") && !nothing}
					<ListSection label={filter === "failing" ? "Failing" : "Running"} count={shownFlows.length + shownCrons.length} open={open("running")} ontoggle={() => toggle("running")} data={{ "data-monitors-group": "running" }}>
						<span class="hidden" data-monitors-part="flows"></span>
						{#each shownFlows as flow (flow.id)}
							{@const running = store.live.has(flow.id)}
							<MonitorRow kind="Flow" name={flow.name} href="{base}/monitors/flows/{flow.id}" detail={flowDetail(flow)} note={flowNote(flow)} changed={flow.changedCount} bars={bars(flow)} status={flowStatus(flow, running)} data={{ "data-flow-row": flow.id, "data-flow-name": flow.name }}>
								{#snippet actions()}
									{#if canEdit}<Button variant="secondary" size="sm" loading={running} disabled={running || flow.stepCount === 0} onclick={() => void run(flow)}>Run now</Button>{/if}
								{/snippet}
							</MonitorRow>
						{/each}
						<span class="hidden" data-monitors-part="cron"></span>
						{#each shownCrons as monitor (monitor.id)}
							<MonitorRow kind="Cron" name={monitor.name} href="{base}/monitors/cron/{monitor.id}" detail={cronLine(monitor)} note={lastRanLine(monitor.lastPingAt, monitor.lastDurationMs)} changed={monitor.changedCount} status={cronStatus(monitor.active ? monitor.status : "paused")} data={{ "data-cron-row": monitor.id, "data-cron-name": monitor.name }} />
						{/each}
						{#if shownFlows.length + shownCrons.length === 0}
							<p class="m-0 px-3 py-3 text-small text-fg-muted" data-monitors-none="running">{filter === "failing" ? "Nothing is failing." : "Nothing runs yet. Turn on a draft, or make a monitor by hand with \"New monitor\"."}</p>
						{/if}
					</ListSection>
				{/if}

				{#if shows("environments") && !nothing}
					<ListSection label="Environments" count={environments.length} open={open("environments")} ontoggle={() => toggle("environments")} data={{ "data-monitors-group": "environments" }}>
						{#snippet action()}{#if canEdit && open("environments")}<Button variant="ghost" size="sm" onclick={() => view.open("environment")}>New environment</Button>{/if}{/snippet}
						<span class="hidden" data-monitors-part="environments"></span>
						<EnvironmentsSection {store} {canEdit} toast={(text, tone) => shell.toast(text, tone)} onask={(env) => askAgentToCheck(session, "environment", env)} />
					</ListSection>
				{/if}

				{#if shows("databases")}
					<ListSection label="Databases" count={view.sourcesLoaded ? view.sources.length : ""} open={open("databases")} ontoggle={() => toggle("databases")} data={{ "data-monitors-group": "databases" }}>
						{#snippet action()}{#if canEdit && open("databases")}<Button variant="ghost" size="sm" onclick={() => view.open("source")}>Connect a database</Button>{/if}{/snippet}
						<DatabasesSection sources={view.sources} loaded={view.sourcesLoaded} {canEdit} runnerOnline={shell.runnerOnline} toast={(text, tone) => shell.toast(text, tone)} onchanged={() => void view.loadSources()} />
					</ListSection>
				{/if}

				{#if shows("alerts")}
					<ListSection label="Alerts, status pages and incidents" count={alertsSummary} open={open("alerts")} ontoggle={() => toggle("alerts")} data={{ "data-monitors-group": "alerts" }}>
						<div class="flex flex-col gap-10 p-4">
							<section class="flex flex-col gap-3" data-monitors-part="alerts">
								<div class="flex flex-wrap items-center justify-between gap-2"><h2 class="m-0 text-h3 font-semibold">Alerts</h2>{#if canEdit}<Button variant="secondary" size="sm" onclick={() => view.open("channel")}>Add alert channel</Button>{/if}</div>
								<AlertsSection {view} {canEdit} />
							</section>
							<section class="flex flex-col gap-3" data-monitors-part="status">
								<div class="flex flex-wrap items-center justify-between gap-2"><h2 class="m-0 text-h3 font-semibold">Status pages</h2>{#if canEdit}<Button variant="secondary" size="sm" onclick={() => view.open("page")}>New status page</Button>{/if}</div>
								<StatusPagesSection {store} {base} />
							</section>
							<section class="flex flex-col gap-3" data-monitors-part="incidents">
								<div class="flex flex-wrap items-center justify-between gap-2"><h2 class="m-0 text-h3 font-semibold">Incidents</h2>{#if canEdit}<Button variant="secondary" size="sm" onclick={() => view.open("incident")}>Report incident</Button>{/if}</div>
								<IncidentsSection {store} {base} />
							</section>
						</div>
					</ListSection>
				{/if}
			{/if}
		</div>
	</div>
</div>

{#if newAnchor}
	<Menu anchor={newAnchor} placement="bottom-end" width={260} label="New monitor" onclose={() => (newAnchor = null)}>
		<MenuItem onselect={() => byHand("flow")}><span data-by-hand="flow">Flow</span></MenuItem>
		<MenuItem onselect={() => byHand("import")}><span data-by-hand="import">Flow, imported from curl or OpenAPI</span></MenuItem>
		<MenuItem onselect={() => byHand("cron")}><span data-by-hand="cron">Cron monitor</span></MenuItem>
		<MenuItem onselect={() => byHand("environment")}><span data-by-hand="environment">Environment</span></MenuItem>
	</Menu>
{/if}

<MonitorDialogs {view} oncreated={created} />
