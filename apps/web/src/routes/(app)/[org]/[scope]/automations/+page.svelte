<script lang="ts">
	/*
	 * Automations (A57, A61, A62): `/[org]/[scope]/automations` lists a project's automations with the selected
	 * one's inspector beside the list; `?tab=health` shows its health checks and heartbeats. Run now asks for the
	 * automation's inputs first; each automation's button is a "Run <label>…" command in ⌘K on every page.
	 * The page makes the systems (`#lib/automations/automations.svelte.ts`, `checks.svelte.ts`) and hands their
	 * fields to the stateless views.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { BottomSheet, Button, EmptyState, PageShell, SearchField, Segmented } from "@yard/shared/ui";
	import AutomationInspector from "#lib/automations/AutomationInspector.svelte";
	import AutomationsList from "#lib/automations/AutomationsList.svelte";
	import ChecksView from "#lib/automations/ChecksView.svelte";
	import HealthSummary from "#lib/automations/HealthSummary.svelte";
	import HeartbeatsView from "#lib/automations/HeartbeatsView.svelte";
	import MoveAutomationDialog from "#lib/automations/MoveAutomationDialog.svelte";
	import RunInputsForm from "#lib/automations/RunInputsForm.svelte";
	import TestRunBanner from "#lib/automations/TestRunBanner.svelte";
	import AgentChanges from "#lib/automations/AgentChanges.svelte";
	import DraftComposer from "#lib/automations/DraftComposer.svelte";
	import { AutomationDraftState } from "#lib/automations/draft.svelte.ts";
	import { TestRunState } from "#lib/automations/test-run.svelte.ts";
	import { AutomationsState, type KindFilter } from "#lib/automations/automations.svelte.ts";
	import { AutomationHealthState } from "#lib/automations/checks.svelte.ts";
	import { untrack } from "svelte";
	import { RUN_PARAM } from "#lib/commands/automation-buttons.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import type { Notice } from "#lib/files/folder.svelte.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const tab = $derived(page.url.searchParams.get("tab") === "health" ? "health" : "list");
	const notify: Notice = (text, tone = "default") => toasts.show(text, tone);

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));

	const testRun = new TestRunState({ notify });
	// ui-state: the automation the test run belongs to, for the banner's runner
	let testOf = $state.raw<string | null>(null);
	const autos = new AutomationsState(() => ({ project: project?.id ?? null, org: org.org?.id ?? null }), {
		notify,
		ontestrun: (run, a) => {
			testOf = a.runsOn;
			testRun.follow(run, a.steps);
		},
	});
	$effect(() => () => testRun.destroy());
	const itemHref = (key: string) => `/${page.params.org}/${scope}/items/${key}`;
	// A60: the draft composer under the list, and an agent's edits to the selected automation as diff chips.
	const drafts = new AutomationDraftState(() => ({ project: project?.id ?? null }), {
		notify: (text, tone = "default", action) => toasts.show(text, tone, action),
		openItem: (key) => void goto(itemHref(key)),
		onkept: () => void autos.load(),
	});
	const health = new AutomationHealthState(() => project?.id ?? null);
	const selected = $derived(autos.selectedAutomation);
	const selectedId = $derived(selected?.indexed ? selected.id : null);
	$effect(() => {
		const id = selectedId;
		untrack(() => void drafts.loadChanges(id));
	});
	// ui-state: the clock the relative times are read against, ticking once a minute
	let now = $state(Date.now());

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!scopes.loaded || !project) return;
		void autos.load();
		void health.load();
	});
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(t);
	});

	// ⌘K (A61): the selected automation's actions, and every automation's button as "Run <label>…".
	$effect(() => {
		const a = selected;
		if (!a?.indexed) return;
		const offs = [
			commands.provide("automations.runNow", () => autos.startRun(a)),
			commands.provide("automations.pause", () => void autos.setEnabled(a, !a.enabled)),
			commands.provide("automations.move", () => void autos.openMove(a)),
		];
		return () => offs.forEach((off) => off());
	});
	// Every automation's button is in ⌘K on every page (`#lib/commands/automation-buttons.svelte.ts`); one with
	// inputs comes here with `?run=<id>`: its form opens.
	$effect(() => {
		const id = page.url.searchParams.get(RUN_PARAM);
		const a = id ? autos.automations.find((x) => x.id === id) : undefined;
		if (!a) return;
		untrack(() => {
			autos.select(a.id);
			autos.startRun(a);
			const url = new URL(page.url.href);
			url.searchParams.delete(RUN_PARAM);
			void goto(`${url.pathname}${url.search}`, { replaceState: true });
		});
	});

	// `?automation=<id or slug>` (A77: where `/automations/<slug>` and old action and flow addresses land; A52: a canvas
	// monitor block's old flow or cron id): selects it.
	$effect(() => {
		const want = page.url.searchParams.get("automation");
		const a = want ? autos.automations.find((x) => x.id === want || x.slug === want || x.legacy.flow === want || x.legacy.cron === want || x.legacy.action === want) : undefined;
		if (!a) return;
		untrack(() => {
			autos.select(a.id);
			const url = new URL(page.url.href);
			url.searchParams.delete("automation");
			url.searchParams.delete("runId");
			void goto(`${url.pathname}${url.search}`, { replaceState: true });
		});
	});

	const KINDS = $derived<{ value: KindFilter; label: string }[]>([
		{ value: "all", label: `All ${autos.counts("all")}` },
		{ value: "workflow", label: `Workflows ${autos.counts("workflow")}` },
		{ value: "healthcheck", label: `Checks ${autos.counts("healthcheck")}` },
		{ value: "heartbeat", label: `Heartbeats ${autos.counts("heartbeat")}` },
	]);
	const TABS = [
		{ value: "list", label: "Automations", icon: "workflow" as const },
		{ value: "health", label: "Health", icon: "activity" as const },
		{ value: "status", label: "Status", icon: "signal" as const },
	];

	function setTab(value: string) {
		const url = new URL(page.url.href);
		// Status pages (A63) are their own route under the tab.
		if (value === "status") return void goto(`${url.pathname.replace(/\/$/, "")}/status`);
		if (value === "health") url.searchParams.set("tab", "health");
		else url.searchParams.delete("tab");
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	const ownerName = (id: string | null) => (!id ? null : id === auth.user?.id ? "You" : (org.members.find((m) => m.userId === id)?.name ?? "A former member"));
	const flowFolder = (path: string) => (page.params.org ? filesHref(page.params.org, scope, path.replace(/\/[^/]*$/, "")) : null);
</script>

<svelte:head><title>Automations · Yard</title></svelte:head>

<div class="autos-page" class:with-panel={tab === "list" && selected && !viewport.phone} class:phone={viewport.phone} data-automations-page>
	<PageShell title="Automations">
		{#snippet actions()}
			<Segmented items={TABS} value={tab} onchange={setTab} size="sm" role="tabs" label="View" />
			{#if project}<Button variant="primary" size="sm" icon="plus" href={`/${page.params.org}/${scope}/automations/new`} data-automations-new>New automation</Button>{/if}
		{/snippet}

		{#if scopes.error}
			<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else if scopes.loaded && project === null}
			<EmptyState title="Pick a project" icon="workflow">Automations live in a project's `.yard/automations` folder. Open a project to see its automations.</EmptyState>
		{:else if tab === "health"}
			<div class="stack" data-automations-health>
				<HealthSummary overall={health.overall} message={health.message} checks={health.checks.length} heartbeats={health.heartbeats.length} />
				{#if health.error}<div class="p-alert danger" role="alert"><div class="p-alert-title">{health.error}</div></div>{/if}
				<h2 class="p-field-label">Health checks</h2>
				<ChecksView checks={health.checks} {now} busy={health.busy} onrun={(c) => void health.run(c)} ontoggle={(c, on) => void health.setEnabled(c.id, on)} />
				<h2 class="p-field-label">Heartbeats</h2>
				<HeartbeatsView heartbeats={health.heartbeats} {now} busy={health.busy} oncopy={(h) => { if (h.pingUrl) void navigator.clipboard?.writeText(h.pingUrl).then(() => notify("Ping URL copied")); }} ontoggle={(h, on) => void health.setEnabled(h.id, on)} />
			</div>
		{:else}
			<div class="stack">
				{#if testRun.view}
					<TestRunBanner view={testRun.view} by="You" runner={autos.runnerName(testOf)} busy={testRun.busy} onstop={() => void testRun.stop()} ondismiss={() => testRun.dismiss()} />
				{/if}
				<div class="p-hstack gap-2 bar">
					<Segmented items={KINDS} value={autos.kind} onchange={(v) => autos.setKind(v as KindFilter)} size="sm" role="radio" label="Kind" />
					<span class="grow"></span>
					<div class="search"><SearchField value={autos.query} onchange={(q) => autos.setQuery(q)} placeholder="Search automations" /></div>
				</div>
				<AutomationsList
					automations={autos.shown}
					selected={autos.selected}
					loading={autos.loading || !autos.loaded}
					error={autos.error}
					busy={autos.busy}
					filtered={autos.kind !== "all" || autos.query.trim() !== ""}
					{now}
					compact={viewport.phone}
					onselect={(id) => autos.select(id)}
					onrun={(a) => autos.startRun(a)}
					ontoggle={(a, on) => void autos.setEnabled(a, on)}
				/>
				{#if project}
					<DraftComposer
						value={drafts.prompt}
						folder={`${project.slug ?? project.name}/.yard/automations/`}
						busy={drafts.busy}
						last={drafts.last ? { key: drafts.last.key, href: itemHref(drafts.last.key) } : null}
						oninput={(t) => drafts.setPrompt(t)}
						ondraft={() => void drafts.draft()}
					/>
				{/if}
			</div>
		{/if}
	</PageShell>

	{#if tab === "list" && selected}
		{#if viewport.phone}
			<BottomSheet label={selected.title} onclose={() => autos.select(null)} class="autos-sheet">
				{@render inspector(selected)}
			</BottomSheet>
		{:else}
			{@render inspector(selected)}
		{/if}
	{/if}
</div>

<!-- A66: beside the list on a wide screen, in a bottom sheet on a phone. -->
{#snippet inspector(selected: NonNullable<typeof autos.selectedAutomation>)}
		<AutomationInspector
			automation={selected}
			runs={autos.runs}
			runsLoading={autos.runsLoading}
			chart={autos.chart}
			busy={autos.busy === selected.id}
			ownerName={ownerName(selected.ownerId)}
			runnerName={autos.runnerName(selected.runsOn)}
			filesHref={flowFolder(selected.path)}
			editHref={`/${page.params.org}/${scope}/automations/${selected.id}/edit`}
			{now}
			onrun={() => autos.startRun(selected)}
			ontest={() => autos.startRun(selected, true)}
			ontoggle={(on) => void autos.setEnabled(selected, on)}
			onmove={() => void autos.openMove(selected)}
			onclose={() => autos.select(null)}
			runHref={(run) => `/${page.params.org}/${scope}/automations/${selected.id}/runs/${run}`}
		>
			{#snippet changes()}
				{#if drafts.changes && drafts.pending && drafts.changesOf === selected.id}
					<AgentChanges changes={drafts.changes} busy={drafts.keeping} rawHref={`/${page.params.org}/${scope}/automations/${selected.id}/edit?raw=1`} onkeep={() => void drafts.keep()} />
				{/if}
			{/snippet}
		</AutomationInspector>
{/snippet}

{#if autos.running}
	<RunInputsForm automation={autos.running} values={autos.values} test={autos.test} error={autos.formError} busy={autos.busy === autos.running.id} onvalue={(n, v) => autos.setValue(n, v)} ontest={(on) => autos.setTest(on)} onsubmit={() => void autos.submitRun()} onclose={() => autos.closeRun()} />
{/if}
{#if autos.moving}
	<MoveAutomationDialog automation={autos.moving} runners={autos.runners} value={autos.moveTo} busy={autos.busy === autos.moving.id} onpick={(id) => autos.pickMove(id)} onmove={() => void autos.move()} onclose={() => autos.closeMove()} />
{/if}

<style>
	.autos-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.autos-page.with-panel {
		grid-template-columns: minmax(0, 1fr) 380px;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the first column. */
	.autos-page > :global(.p-main) {
		grid-area: auto;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.bar {
		flex-wrap: wrap;
	}
	.grow {
		flex: 1;
	}
	.search {
		width: 260px;
	}
	/* A66: on a phone the search takes its own row and the kinds scroll. */
	.phone .search {
		width: 100%;
	}
	.phone .bar :global(.p-seg) {
		max-width: 100%;
		overflow-x: auto;
	}
	:global(.autos-sheet .p-deploy) {
		background: transparent;
		width: auto;
		border: 0;
	}
	h2 {
		margin: 4px 0 0;
	}
</style>
