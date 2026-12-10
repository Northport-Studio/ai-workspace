<script lang="ts">
	import { investigationHref } from "@yard/web/lib/workspace/investigations.ts";
	import { copyText } from "@yard/web/lib/format/nav.ts";
	/*
	 * Monitors: the checks that run on the runner against any address. The one line about drafts, the list of checks
	 * (each with its last runs, its state, what the last run said and one next step: "Fix with an agent" on a failing
	 * one, else "Open"; a failing flow unfolds to its steps) and, folded at the foot, alerts, status pages and
	 * incidents. "Environments" opens the environment editor at the right (under the checks when the window is
	 * narrower). Drafts are made in the workspace's documents and in projects; "Review drafts" lists where they wait.
	 * "New check" has the three ways in: by hand or from an OpenAPI file, live at once, or drafted by the agent from
	 * the repositories (the same dialog the docs and canvases have).
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { FlowListItem } from "@yard/shared/contract";
	import { Banner, Button, CheckRow, EmptyState, Icon, IconButton, ListSection, Menu, MenuItem, MonitorRow, Segmented, Select, StepRow, PageHeader } from "@yard/shared/ui";
	import { api, unwrap } from "@yard/web/lib/api.ts";
	import AlertsSection from "@yard/web/lib/monitors/AlertsSection.svelte";
	import { askAgentToCheck } from "@yard/web/lib/monitors/changed.ts";
	import { checkKind, checkSource, ChecksState, cronCheckLine, cronResult, cronRuns, draftsSource, failingLine, flowLine, flowRuns } from "@yard/web/lib/monitors/checks.svelte.ts";
	import { kindCounts } from "@yard/web/lib/monitors/draft-text.ts";
	import EnvironmentEditor from "@yard/web/lib/monitors/EnvironmentEditor.svelte";
	import { plural } from "@yard/shared";
	import IncidentsSection from "@yard/web/lib/monitors/IncidentsSection.svelte";
	import MonitorDialogs from "@yard/web/lib/monitors/MonitorDialogs.svelte";
	import StatusPagesSection from "@yard/web/lib/monitors/StatusPagesSection.svelte";
	import { monitorsOf } from "@yard/web/lib/monitors/store.svelte.ts";
	import { monitorUi } from "@yard/web/lib/monitors/ui.svelte.ts";
	import { groupOf, MonitorsViewState, type MonitorFilter } from "@yard/web/lib/monitors/view.svelte.ts";
	import { placeName } from "@yard/web/lib/state/sheets.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { tabHref } from "@yard/web/lib/workspace/places.ts";
	import { useShell } from "@yard/web/lib/workspace/shell.ts";

	const shell = useShell();
	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const store = $derived(monitorsOf(shell.workspace.id));
	const toast = (text: string, tone?: "error") => shell.toast(text, tone);
	const view = $derived(new MonitorsViewState(store, toast));
	const checks = $derived(
		new ChecksState(store, {
			toast,
			// The new investigation is in the sidebar's list before its doc opens.
			onInvestigation: async (made) => {
				await session.sheets?.load();
				await goto(investigationHref(base, made, session.sheets));
			},
		}),
	);
	// Monitors live in the API: editing them does not wait for the runner, only running them does.
	const canEdit = $derived(shell.workspace.role !== "viewer");

	$effect(() => untrack(() => shell.setView("monitors")));
	$effect(() => store.use(["flows", "cron", "environments", "channels", "pages", "incidents", "waiting"]));
	// New commits to a linked file are what raises "N linked files changed": ask for the repositories to be fetched.
	$effect(() => {
		if (store.loaded.has("flows") && store.loaded.has("cron") && store.loaded.has("environments")) untrack(() => store.checkLinkedFiles());
	});
	// A one-step flow is read whole for its request, a failing one for its steps.
	$effect(() => {
		const key = checks.followKey;
		return untrack(() => checks.follow(key));
	});
	// The environment "New" just made is the one the editor shows.
	$effect(() => {
		const made = view.madeEnvironment;
		if (made) untrack(() => (checks.environmentId = made));
	});

	// ── What is listed ──────────────────────────────────────────────────
	const flows = $derived(checks.flows);
	const crons = $derived(checks.crons);
	const failing = $derived(checks.failing);
	const waiting = $derived(store.waiting);
	const draftCount = $derived(waiting?.count ?? 0);
	/** Every draft of the workspace: what kinds a tab or a project has, and what they were written from. */
	const drafts = $derived([
		...store.flows.filter((m) => !m.liveAt).map((m) => ({ kind: "flow" as const, docId: m.docId, containerId: m.containerId, sources: m.sources })),
		...store.cron.filter((m) => !m.liveAt).map((m) => ({ kind: "cron" as const, docId: m.docId, containerId: m.containerId, sources: m.sources })),
		...store.environments.filter((m) => !m.liveAt).map((m) => ({ kind: "environment" as const, docId: m.docId, containerId: m.containerId, sources: m.sources })),
	]);
	const draftsFrom = $derived(draftsSource(drafts));
	const waitingLine = (kinds: string, total: number, ready: number) => {
		const need = total - ready;
		return `${kinds || plural(total, "draft")}. ${[ready ? `${ready} ready` : "", need ? `${need} ${need === 1 ? "needs" : "need"} values` : ""].filter(Boolean).join(", ")}.`;
	};

	// ── Filter and the folded foot ──────────────────────────────────────
	let filter = $state<MonitorFilter>("running");
	let alertsOpen = $state(false);
	/** The environment editor: beside the list (under it when narrow) while "Environments" is pressed. */
	let envOpen = $state(false);
	/** The two lists of drafts, each folded by its heading. */
	let foldedDrafts = $state.raw<ReadonlySet<"drafts" | "projects">>(new Set());
	const foldDrafts = (group: "drafts" | "projects") => (foldedDrafts = new Set(foldedDrafts.has(group) ? [...foldedDrafts].filter((g) => g !== group) : [...foldedDrafts, group]));
	let listEl = $state<HTMLElement>();
	let editorEl = $state<HTMLElement>();
	// An old `?section=` address: flows and cron are the list itself, environments the editor, the rest the foot.
	$effect(() => {
		const target = groupOf(page.url.searchParams);
		if (!target) return;
		untrack(() => {
			filter = "running";
			if (target.group === "alerts") {
				alertsOpen = true;
				void view.loadAlerts();
				requestAnimationFrame(() => listEl?.querySelector(`[data-monitors-part="${target.section}"]`)?.scrollIntoView({ block: "start" }));
			} else if (target.group === "environments") {
				envOpen = true;
				requestAnimationFrame(() => editorEl?.scrollIntoView({ block: "start" }));
			}
		});
	});
	// Databases are on Insights now: their old address here leads there.
	$effect(() => {
		if (page.url.searchParams.get("section") === "insights") untrack(() => void goto(`${base}/insights`, { replaceState: true }));
	});
	function toggleAlerts() {
		alertsOpen = !alertsOpen;
		if (alertsOpen) void view.loadAlerts();
	}
	const shownFlows = $derived(filter === "failing" ? flows.filter(checks.failingFlow) : flows);
	const shownCrons = $derived(filter === "failing" ? crons.filter(checks.failingCron) : crons);

	const loaded = $derived(store.loaded.has("flows") && store.loaded.has("cron") && store.loaded.has("waiting"));
	const error = $derived(store.errors.flows ?? store.errors.cron ?? store.errors.waiting ?? null);
	const nothing = $derived(loaded && !error && flows.length + crons.length + checks.environments.length + draftCount === 0);
	const lead = $derived(`Checks run on your computer against any address.${loaded && !error && flows.length + crons.length + draftCount ? ` ${[`${checks.passing} passing`, `${failing} failing`, draftCount ? plural(draftCount, "draft") : ""].filter(Boolean).join(", ")}.` : ""}`);
	const alertsSummary = $derived([store.channels.length ? plural(store.channels.length, "channel") : "", store.pages.length ? plural(store.pages.length, "page") : "", store.incidents.filter((i) => i.status !== "resolved").length ? plural(store.incidents.filter((i) => i.status !== "resolved").length, "open incident") : ""].filter(Boolean).join(", "));
	const runnerNote = $derived(shell.runnerOnline ? "" : "The computer is offline: nothing runs until it is back.");
	const filters = $derived([
		{ value: "running", label: `Running ${flows.length + crons.length}` },
		{ value: "failing", label: `Failing ${failing}` },
		{ value: "drafts", label: `Drafts ${draftCount}` },
	]);
	const runWithName = $derived(checks.runWithId ? (store.environment(checks.runWithId)?.name ?? "another environment") : null);

	// ── Actions ─────────────────────────────────────────────────────────
	let busy = $state<string | null>(null);
	/** "New check" is open: the ways a check is written. */
	let newAnchor = $state<HTMLElement | null>(null);
	/** A row's "More" menu: the flow or cron monitor it is for. */
	type RowMenu = { kind: "flow"; flow: FlowListItem } | { kind: "cron"; id: string; pingUrl: string | null };
	let rowMenu = $state<(RowMenu & { anchor: HTMLElement }) | null>(null);
	const openRowMenu = (event: MouseEvent, menu: RowMenu) => {
		const anchor = event.currentTarget as HTMLElement;
		rowMenu = rowMenu?.anchor === anchor ? null : { anchor, ...menu };
	};
	const FIX_TIP = "Starts a project that reads the failing run and the flow";

	/** The three ways a check can be written. */
	const WAYS = [
		{ id: "hand", icon: "pencil", menu: "Write one by hand", run: () => view.open("hand") },
		{ id: "openapi", icon: "file-text", menu: "Write from an OpenAPI file", run: () => view.open("import", { format: "openapi" }) },
		{ id: "repository", icon: "repo", menu: "Draft from the repositories", run: () => monitorUi.draftMonitors() },
	] as const;

	async function turnOnTab(row: { sheetId: string | null; docId: string; name: string }) {
		busy = row.docId;
		try {
			const n = (await store.turnOnReady({ sheetId: row.sheetId })).turnedOn.length;
			shell.toast(n ? `Turned on ${plural(n, "monitor")} in ${placeOf(row)}.` : "Nothing was ready to turn on.");
		} catch (err) {
			shell.toast(`The drafts were not turned on: ${(err as Error).message}`, "error");
		} finally {
			busy = null;
		}
	}

	async function mergeProject(project: { id: string; title: string }) {
		busy = project.id;
		try {
			// Without ids the API merges the ready ones, into the document the project was made from.
			const result = await unwrap(api.POST("/v1/containers/{id}/merge-outputs", { params: { path: { id: project.id } }, body: {} }));
			shell.toast(result.merged.length ? `Merged ${plural(result.merged.length, "monitor")} from "${project.title}" into ${placeOf(result.target)}.` : "Nothing was ready to merge.");
			void store.load("waiting");
		} catch (err) {
			shell.toast(`The monitors were not merged: ${(err as Error).message}`, "error");
		} finally {
			busy = null;
		}
	}

	function created(kind: "health" | "flow" | "cron" | "page" | "incident", id: string) {
		// A health check runs already: it shows in the list. A flow made by hand has no steps yet: its editor is where they are added.
		if (kind === "health") return shell.toast("The health check is on. Its first run is within its interval.");
		const path = { flow: "flows", cron: "cron", page: "status", incident: "incidents" } as const;
		void goto(`${base}/monitors/${path[kind]}/${id}${kind === "flow" ? "/edit" : ""}`);
	}

	const runWith = (value: string) => void checks.runWith(value || null, shownFlows);

	/** A document as the rest of the app names it: "the docs", or "the canvas Monitoring". */
	const placeOf = (row: { sheetId: string | null; docId: string; name: string }) => {
		const sheet = session.sheets?.byDoc(row.docId);
		return sheet ? placeName(sheet) : row.sheetId ? `the canvas ${row.name}` : "the docs";
	};
	const flowHref = (flow: FlowListItem) => `${base}/monitors/flows/${flow.id}`;
</script>

<svelte:head><title>Monitors · {shell.workspace.name} · Yard</title></svelte:head>

<!-- Two columns from a 1150px window: the page itself (beside the 232px sidebar, and beside the chat when that is open) is then 900px wide. -->
<div class="@container flex min-h-0 min-w-0 flex-1 flex-col" data-view="monitors" data-monitors-filter={filter}>
<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto @min-[900px]:flex-row @min-[900px]:overflow-hidden" data-scroll>
	<div class="min-w-0 flex-none @min-[900px]:min-h-0 @min-[900px]:flex-1 @min-[900px]:overflow-y-auto" data-scroll>
		<div bind:this={listEl} class="flex w-full max-w-[1064px] flex-col gap-4 px-6 pb-10 pt-6 max-sm:px-4 max-sm:pt-5" data-monitors-list>
			<PageHeader bold title="Monitors" description={lead} leadData={{ "data-monitors-lead": "" }} action={monitorActions} />
			{#snippet monitorActions()}
				<span class="flex flex-none" data-environments-toggle><Button variant="secondary" size="lg" pressed={envOpen} onclick={() => (envOpen = !envOpen)}>Environments</Button></span>
				{#if canEdit}
					<span class="flex flex-none" data-add-check><Button variant="primary" size="lg" haspopup="menu" expanded={!!newAnchor} onclick={(event) => (newAnchor = newAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="plus" size={16} />New check</Button></span>
				{/if}
			{/snippet}

			{#if runnerNote}<p class="m-0 text-small text-fg-muted" role="status">{runnerNote}</p>{/if}
			{#if !loaded}
				<p class="m-0 text-body text-fg-muted" role="status" data-monitors-state="loading">Loading the monitors.</p>
			{:else if error}
				<p class="m-0 text-body text-danger-text" role="alert" data-monitors-state="error">The monitors could not be read: {error}</p>
			{:else}
				{#if draftCount > 0 && filter !== "drafts"}
					<div data-drafts-banner={draftCount}>
						<Banner tone="info">
							<span class="text-fg">The agent wrote {plural(draftCount, "draft check")}{#if draftsFrom}{" "}from <span class={draftsFrom.mono ? "font-mono text-small" : ""}>{draftsFrom.label}</span>{/if}. {draftCount === 1 ? "It does" : "They do"} not run until you turn {draftCount === 1 ? "it" : "them"} on.</span>
							{#snippet action()}<Button variant="secondary" size="sm" onclick={() => (filter = "drafts")}>Review drafts</Button>{/snippet}
						</Banner>
					</div>
				{/if}

				{#if nothing}
					<EmptyState title="No checks yet" size="page">
						<span data-monitors-state="empty">A health check asks one address and expects an answer, an API flow makes several requests in a row, and a cron monitor waits for a job to report. "New check" writes one by hand, reads one from an OpenAPI file, or has the agent draft some from your repositories for you to review: a draft does not run until you turn it on.</span>
					</EmptyState>
				{/if}

				{#if !nothing}
				<section class="flex min-w-0 flex-col" aria-labelledby="monitors-checks">
					<div class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2 pb-2">
						<h2 id="monitors-checks" class="m-0 text-body font-bold">{filter === "drafts" ? "Drafts" : "Checks"}</h2>
						<span class="flex min-w-0 flex-none" data-monitors-filters><Segmented items={filters} value={filter} onchange={(value) => (filter = value as MonitorFilter)} label="Show" /></span>
						{#if filter !== "drafts" && canEdit && checks.environments.length > 0 && flows.length > 0}
							<span class="ml-auto flex flex-none items-center gap-2" data-run-with={checks.runWithId ?? ""}>
								<span class="text-small text-fg-muted">Run with</span>
								<Select value={checks.runWithId ?? ""} options={checks.runWithOptions} label="Run the checks with" hideLabel size="sm" disabled={!shell.runnerOnline || checks.trying.size > 0} onchange={runWith} />
							</span>
						{/if}
					</div>

					{#if filter === "drafts"}
						<div class="flex flex-col gap-4">
							<ListSection label="Drafts" count={waiting?.sheets.reduce((sum, row) => sum + row.count, 0) ?? 0} open={!foldedDrafts.has("drafts")} ontoggle={() => foldDrafts("drafts")} data={{ "data-monitors-group": "drafts" }}>
								{#each waiting?.sheets ?? [] as row (row.docId)}
									<MonitorRow icon="grid" name={placeOf(row)} detail={waitingLine(kindCounts(drafts.filter((d) => d.docId === row.docId && !d.containerId)), row.count, row.ready)} data={{ "data-drafts-tab": row.sheetId ?? "first" }}>
										{#snippet actions()}
											<Button variant="secondary" size="sm" href={tabHref(base, row.sheetId)}>{row.sheetId ? "Open canvas" : "Open docs"}</Button>
											{#if canEdit && row.ready > 0}<Button variant="secondary" size="sm" loading={busy === row.docId} disabled={busy !== null} onclick={() => void turnOnTab(row)}>Turn on {row.ready}</Button>{/if}
										{/snippet}
									</MonitorRow>
								{:else}
									<p class="m-0 px-3 py-3 text-small text-fg-muted" data-monitors-none="drafts">No drafts. "New check" can have the agent draft some from your repositories.</p>
								{/each}
							</ListSection>
							<ListSection label="Waiting in projects" count={waiting?.projects.reduce((sum, row) => sum + row.count, 0) ?? 0} open={!foldedDrafts.has("projects")} ontoggle={() => foldDrafts("projects")} data={{ "data-monitors-group": "projects" }}>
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
						</div>
					{:else}
						{#if runWithName}
							<p class="m-0 pb-2 text-small text-fg-muted" role="status" data-run-with-note>
								{checks.trying.size ? `Running ${plural(checks.trying.size, "check")} once with ${runWithName}.` : `These are the results of one run with ${runWithName}.`} The checks keep their own environment; choose "{checks.runWithOptions[0]?.label}" to see how they do in it.
							</p>
						{/if}
						<div class="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-monitors-group="running" data-open="true" data-checks>
							<span class="hidden" data-monitors-part="flows"></span>
							{#each shownFlows as flow (flow.id)}
								{@const state = checks.flowState(flow)}
								{@const step = checks.step(flow)}
								{@const problem = checks.tryOutError(flow.id)}
								<CheckRow
									ref={{ kind: "monitor", id: flow.id, label: flow.name }}
									kind={checkKind(flow, step)}
									name={flow.name}
									href={flowHref(flow)}
									line={flowLine(flow, step)}
									source={checkSource(flow.sources)}
									changed={flow.changedCount}
									status={state.failing ? { label: "Failing", tone: "danger" } : state.status}
									statusKey={state.key}
									runs={runWithName ? null : flowRuns(flow)}
									result={checks.flowResult(flow)}
									open={checks.isOpen(flow.id)}
									ontoggle={() => checks.toggle(flow.id)}
									details={state.failing || problem ? details : undefined}
									actions={flowActions}
									data={{ "data-flow-row": flow.id, "data-flow-name": flow.name, "data-check-kind": checkKind(flow, step) }}
								/>
								{#snippet flowActions()}
									{#if canEdit && state.failing && !runWithName}
										<span class="flex flex-none" data-check-investigate><Button variant="secondary" loading={checks.investigating === flow.id} disabled={checks.investigating !== null} data-tip={FIX_TIP} onclick={() => void checks.investigate(flow)}>Fix with an agent</Button></span>
									{/if}
									<Button variant="secondary" href={flowHref(flow)}>Open</Button>
									<IconButton label="More for {flow.name}" variant="outline" haspopup="menu" expanded={rowMenu?.kind === "flow" && rowMenu.flow.id === flow.id} onclick={(event) => openRowMenu(event, { kind: "flow", flow })}><Icon name="dots" size={16} /></IconButton>
								{/snippet}
								{#snippet details()}
									{@const steps = problem ? [] : checks.steps(flow)}
									{#if problem}
										<p class="m-0 text-small text-fg" role="status">{problem}</p>
									{:else if steps === null}
										<p class="m-0 text-small text-fg-muted" role="status">Loading the steps.</p>
									{:else}
										<div role="list" class="flex min-w-0 flex-col" data-check-steps>
											{#each steps as item (item.number)}<StepRow variant="line" number={item.number} method={item.method} target={item.target} status={item.status} />{/each}
										</div>
									{/if}
									<div class="flex min-w-0 flex-wrap items-center gap-2">
										<p class="m-0 min-w-0 flex-1 basis-[12rem] text-small text-fg-muted" data-check-since>{runWithName ? `One run with ${runWithName}.` : failingLine(flow)}</p>
										{#if state.run}<Button variant="secondary" size="sm" href="{base}/monitors/runs/{state.run.id}">Open last run</Button>{/if}
									</div>
								{/snippet}
							{/each}
							<span class="hidden" data-monitors-part="cron"></span>
							{#each shownCrons as monitor (monitor.id)}
								{@const state = checks.cronState(monitor)}
								<CheckRow ref={{ kind: "monitor", id: monitor.id, label: monitor.name }} kind="Cron" name={monitor.name} href="{base}/monitors/cron/{monitor.id}" line={cronCheckLine(monitor)} source={checkSource(monitor.sources)} changed={monitor.changedCount} status={state.status} statusKey={state.key} runs={cronRuns(monitor)} result={cronResult(monitor)} actions={cronActions} data={{ "data-cron-row": monitor.id, "data-cron-name": monitor.name }} />
								{#snippet cronActions()}
									<Button variant="secondary" href="{base}/monitors/cron/{monitor.id}">Open</Button>
									<IconButton label="More for {monitor.name}" variant="outline" haspopup="menu" expanded={rowMenu?.kind === "cron" && rowMenu.id === monitor.id} onclick={(event) => openRowMenu(event, { kind: "cron", id: monitor.id, pingUrl: monitor.pingUrl })}><Icon name="dots" size={16} /></IconButton>
								{/snippet}
							{/each}
							{#if shownFlows.length + shownCrons.length === 0}
								<p class="m-0 px-4 py-3 text-small text-fg-muted" data-monitors-none="running">{filter === "failing" ? "Nothing is failing." : "Nothing runs yet. Turn on a draft, or write a check by hand."}</p>
							{/if}
						</div>
					{/if}
				</section>
				{/if}

				<ListSection label="Alerts, status pages and incidents" count={alertsSummary} open={alertsOpen} ontoggle={toggleAlerts} data={{ "data-monitors-group": "alerts" }}>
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
		</div>
	</div>
	<aside bind:this={editorEl} aria-label="Environment editor" hidden={!envOpen} class="min-w-0 flex-none border-t border-line bg-surface p-4 max-sm:pb-10 @min-[900px]:min-h-0 @min-[900px]:w-[380px] @min-[900px]:overflow-y-auto @min-[900px]:border-l @min-[900px]:border-t-0" data-monitors-group="environments" data-open={envOpen ? "true" : "false"} data-scroll>
		<EnvironmentEditor {checks} {canEdit} {toast} onnew={() => view.open("environment")} onask={(env) => askAgentToCheck(session, "environment", env)} />
	</aside>
</div>
</div>

{#if newAnchor}
	<Menu anchor={newAnchor} placement="bottom-end" width={260} label="New check" onclose={() => (newAnchor = null)}>
		{#each WAYS as way (way.id)}
			<MenuItem onselect={() => ((newAnchor = null), way.run())}>{#snippet leading()}<Icon name={way.icon} size={16} class="text-fg-muted" />{/snippet}<span data-add-check-way={way.id}>{way.menu}</span></MenuItem>
		{/each}
	</Menu>
{/if}

{#if rowMenu}
	{@const menu = rowMenu}
	<Menu anchor={menu.anchor} placement="bottom-end" width={240} label="More" onclose={() => (rowMenu = null)}>
		{#if menu.kind === "flow"}
			{@const state = checks.flowState(menu.flow)}
			{#if state.failing || checks.tryOutError(menu.flow.id)}
				<MenuItem onselect={() => ((rowMenu = null), checks.toggle(menu.flow.id))}>{checks.isOpen(menu.flow.id) ? "Hide the steps" : "Show the steps"}</MenuItem>
			{/if}
			{#if menu.flow.lastRun}<MenuItem onselect={() => ((rowMenu = null), void goto(`${base}/monitors/runs/${menu.flow.lastRun!.id}`))}>Open last run</MenuItem>{/if}
			{#if canEdit}<MenuItem onselect={() => ((rowMenu = null), void goto(`${flowHref(menu.flow)}/edit`))}>Edit steps</MenuItem>{/if}
		{:else}
			{@const url = menu.pingUrl}
			{#if url}<MenuItem onselect={() => ((rowMenu = null), void copyText(url).then((ok) => ok && shell.toast("Copied the ping URL.")))}>Copy the ping URL</MenuItem>{/if}
			<MenuItem onselect={() => ((rowMenu = null), void goto(`${base}/monitors/cron/${menu.id}`))}>Open its history</MenuItem>
		{/if}
	</Menu>
{/if}

<MonitorDialogs {view} oncreated={created} />
