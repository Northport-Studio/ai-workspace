<script lang="ts">
	/*
	 * Automations (A57, A61, A62, round 3): `/[org]/[scope]/automations` lists a project's automations, or at All
	 * projects every project's grouped by project, with the selected one's inspector beside the list; Trigger, Owner,
	 * Group by and + Filter narrow it, and the sort orders it. `?tab=health` shows a project's health checks and
	 * heartbeats. Run now asks for the automation's inputs first; each automation's button is a "Run <label>…"
	 * command in ⌘K on every page. The page makes the systems (`#lib/automations/automations.svelte.ts`,
	 * `checks.svelte.ts`) and hands their fields to the stateless views.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { BottomSheet, Button, EmptyState, Icon, Menu, MenuDivider, MenuItem, PageShell, SearchField, Segmented, SidebarGroup, SidebarItem, SplitButton } from "@yard/shared/ui";
	import AutomationInspector from "#lib/automations/AutomationInspector.svelte";
	import AutomationsList from "#lib/automations/AutomationsList.svelte";
	import ChecksView from "#lib/automations/ChecksView.svelte";
	import HealthSummary from "#lib/automations/HealthSummary.svelte";
	import HeartbeatsView from "#lib/automations/HeartbeatsView.svelte";
	import MoveAutomationDialog from "#lib/automations/MoveAutomationDialog.svelte";
	import RunInputsForm from "#lib/automations/RunInputsForm.svelte";
	import TestRunBanner from "#lib/automations/TestRunBanner.svelte";
	import AgentChanges from "#lib/automations/AgentChanges.svelte";
	import { AutomationChat } from "#lib/automations/automation-chat.svelte.ts";
	import AgentDm from "#lib/chat-web/AgentDm.svelte";
	import { composerModel } from "#lib/composer/sources.svelte.ts";
	import DraftComposer from "#lib/automations/DraftComposer.svelte";
	import { AutomationDraftState } from "#lib/automations/draft.svelte.ts";
	import { TestRunState } from "#lib/automations/test-run.svelte.ts";
	import { AutomationsState, FLAG_WORDS, KIND_WORDS, OWNER_FILTERS, TRIGGER_FILTERS, type FlagFilter, type SortBy } from "#lib/automations/automations.svelte.ts";
	import { AutomationHealthState } from "#lib/automations/checks.svelte.ts";
	import { AgentWorkState, type MakingRow } from "#lib/automations/agent-work.svelte.ts";
	import BeingMade from "#lib/automations/BeingMade.svelte";
	import SecretsNeeded from "#lib/automations/SecretsNeeded.svelte";
	import TurnOnDialog from "#lib/automations/TurnOnDialog.svelte";
	import { untrack } from "svelte";
	import { RUN_PARAM } from "#lib/commands/automation-buttons.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { hueOf } from "#lib/shell/shell.svelte.ts";
	import { pageChrome, type SidebarSection } from "#lib/shell/panel/slots.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const tab = $derived(page.url.searchParams.get("tab") === "health" ? "health" : "list");
	const notify = (text: string, tone: "default" | "error" = "default") => void toasts.show(text, tone);

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	/** At All projects: every project, read in turn and grouped. */
	const allProjects = $derived(project === null);
	const projectById = (id: string | null) => (id ? scopes.projects.find((p) => p.id === id) : undefined);
	/** Where New automation and the draft composer write at All projects: the first project. */
	const home = $derived(project ?? scopes.projects[0] ?? null);
	const homeScope = $derived(project ? scope : home ? scopeOf(home) : scope);

	const testRun = new TestRunState({ notify });
	// ui-state: the automation the test run belongs to, for the banner's runner
	let testOf = $state.raw<string | null>(null);
	const autos = new AutomationsState(() => ({ project: project?.id ?? null, org: org.org?.id ?? null, ...(project === null ? { projects: scopes.projects.map((p) => p.id) } : {}) }), {
		notify: (text, tone = "default", action) => toasts.show(text, tone, action),
		isPerson: (id) => org.members.some((m) => m.userId === id),
		me: () => auth.user?.id ?? null,
		ontestrun: (run, a) => {
			testOf = a.runsOn;
			testRun.follow(run, a.steps);
		},
	});
	/** The scope an automation's own pages are under: its project's at All projects. */
	const scopeOfAuto = (id: string) => {
		const p = project ?? projectById(autos.projectOf[id] ?? null);
		return p ? scopeOf(p) : scope;
	};
	$effect(() => () => testRun.destroy());

	// A60: the draft composer under the list, and an agent's edits to the selected automation as diff chips.
	const drafts = new AutomationDraftState(() => ({ project: home?.id ?? null }), {
		notify: (text, tone = "default", action) => toasts.show(text, tone, action),
		ondrafted: (made) => void showDraft(made.automationId),
		onkept: () => void autos.load(),
	});
	/** A draft just asked for: on the list, selected, with its agent's chat open. */
	async function showDraft(id: string) {
		autos.clearFilters();
		await autos.load();
		autos.select(id);
		talk.open = true;
	}
	// The chat with the agent that wrote, or writes, the selected automation.
	const talk = new AutomationChat({
		org: () => (org.org ? { id: org.org.id, slug: org.org.slug } : null),
		me: () => (auth.user ? { id: auth.user.id, name: auth.user.name } : null),
		projects: () => scopes.projects.map((p) => ({ id: p.id, key: scopeOf(p), name: p.name, hue: hueOf(p.colour) })),
		goto: (href) => void goto(href),
		notify,
		choice: (agent) => composerModel().choiceFor(agent),
	});
	$effect(() => {
		const a = autos.selectedAutomation;
		const ref = a?.indexed ? { id: a.id, empty: a.draft && !a.steps.length } : null;
		untrack(() => void talk.show(ref));
	});
	$effect(() => () => talk.dispose());
	const health = new AutomationHealthState(() => project?.id ?? null);
	// ui-state: which filter menu is open, and its button
	let filterMenu = $state<{ which: "trigger" | "owner" | "group" | "more"; anchor: HTMLElement } | null>(null);
	const openFilter = (which: NonNullable<typeof filterMenu>["which"], e: MouseEvent) => {
		filterMenu = filterMenu?.which === which ? null : { which, anchor: e.currentTarget as HTMLElement };
	};
	const selected = $derived(autos.selectedAutomation);
	// A draft's row follows its file: there is nothing of the agent's to keep apart from it.
	const selectedId = $derived(selected?.indexed && !selected.draft ? selected.id : null);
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
		if (!scopes.loaded || project === undefined) return;
		if (project) void health.load();
		// Read, and read again behind it when a flow or the work on one changes.
		return autos.follow();
	});
	/** The projects shown; the same list again is no change (the live rows would subscribe anew). */
	const shownProjects = $derived(scopes.loaded && project !== undefined ? (project ? [project.id] : scopes.projects.map((p) => p.id)) : []);
	const making = new AgentWorkState("automation", () => shownProjects);
	$effect(() => making.follow());
	const makingHref = (r: MakingRow) => {
		const p = projectById(r.project);
		return r.key ? `/${page.params.org}/${p ? scopeOf(p) : scope}/items/${r.key}` : r.chatId ? `/${page.params.org}/chat/agent/${r.chatId}` : null;
	};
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

	const KINDS = ["workflow", "healthcheck", "heartbeat"] as const;
	const FLAGS: FlagFilter[] = ["failing", "paused", "drafts"];
	const SORTS: { value: SortBy; label: string }[] = [
		{ value: "next", label: "Next run" },
		{ value: "last", label: "Last run" },
		{ value: "name", label: "Name" },
	];
	const NEW_ITEMS = [
		{ id: "schedule", label: "On a schedule", icon: "clock" as const },
		{ id: "webhook", label: "From a webhook", icon: "webhook" as const },
		{ id: "event", label: "When something happens", icon: "zap" as const },
		{ id: "manual", label: "Run by hand", icon: "hand" as const },
		{ id: "ask", label: "Ask an agent…", icon: "bot" as const },
	];
	const newHref = (trigger?: string) => `/${page.params.org}/${homeScope}/automations/new${trigger ? `?trigger=${trigger}` : ""}`;
	function newFrom(id: string) {
		if (id !== "ask") return void goto(newHref(id));
		// The draft composer under the list: an agent writes the flow.
		const field = document.querySelector<HTMLElement>("[data-automation-draft] [contenteditable], [data-automation-draft] textarea");
		field?.scrollIntoView({ block: "center", behavior: "smooth" });
		field?.focus();
	}
	const summary = $derived(autos.summary);
	const summaryText = $derived([`${summary.total}`, ...(summary.failing ? [`${summary.failing} failing`] : []), ...(summary.warning ? [`${summary.warning} warning`] : [])].join(" · "));
	const extraFilters = $derived([...(autos.kind !== "all" ? [KIND_WORDS[autos.kind]] : []), ...autos.flags.map((f) => FLAG_WORDS[f])]);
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
	const owner = (id: string | null) => {
		const name = ownerName(id);
		const person = org.members.find((m) => m.userId === id)?.name ?? (id === auth.user?.id ? auth.user?.name : undefined);
		return name ? { name, person: person ?? name, agent: false } : null;
	};
	/** A group's head: the project's name, folder key and dot. */
	const groupProject = (id: string | null) => {
		const p = projectById(id);
		return p ? { name: p.name, key: scopeOf(p), hue: hueOf(p.colour) } : { name: "Org-wide", key: org.org?.slug ?? "", hue: null };
	};
	/** The automation's folder in Files (`.yard/automations/<name>.flow`). */
	const flowFolder = (id: string, path: string) => (page.params.org ? filesHref(page.params.org, scopeOfAuto(id), path) : null);
	const folderText = (id: string, path: string) => {
		const p = project ?? projectById(autos.projectOf[id] ?? null);
		return `${p ? (p.slug ?? p.name) : ""}/${path}`;
	};

	/* The sidebar's groups and the status bar's next run (cross-screen gaps 1 and 2): each row sets the list's filters. */
	$effect(() => {
		if (autos.automations.some((a) => a.runsOn)) void autos.loadRunners();
	});
	const clockText = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	const only = (set: () => void) => () => {
		autos.clearFilters();
		set();
		if (tab !== "list") void goto(`/${page.params.org}/${scope}/automations`);
	};
	const automationHref = (a: { id: string }) => `/${page.params.org}/${scopeOfAuto(a.id)}/automations/${a.id}`;
	const madeByHref = (a: { id: string; madeBy: { key: string } | null }) => (a.madeBy ? `/${page.params.org}/${scopeOfAuto(a.id)}/items/${a.madeBy.key}` : null);
	const copyLink = (a: { id: string }) => void copyText(new URL(automationHref(a), location.origin).href).then((ok) => (ok ? notify("Link copied") : notify("Could not copy the link", "error")));
	/** The sidebar's one list: what the automations are, where they run, and at All projects each project's. */
	const sideGroups = $derived.by(() => {
		const all = autos.automations;
		const clean = !autos.filtered;
		const failing = all.filter((a) => a.health === "down" || a.health === "degraded").length;
		const runsOn = [...new Set(all.map((a) => a.runsOn ?? ""))];
		const projectRows = allProjects
			? scopes.projects.map((p) => ({ key: p.id, label: p.name, icon: undefined, status: undefined, hue: hueOf(p.colour), href: `/${page.params.org}/${scopeOf(p)}/automations`, current: false, onpress: undefined, count: all.filter((a) => autos.projectOf[a.id] === p.id).length }))
			: [];
		const drafts = all.filter((a) => a.draft).length;
		const groups: SidebarSection[] = [
				{
					key: "automations-views",
					label: "Automations",
					rows: [
						{ key: "all", label: "All automations", icon: "workflow", count: all.length, current: clean && tab === "list", onpress: only(() => {}) },
						{ key: "mine", label: "Mine", icon: "user", count: all.filter((a) => autos.ownedBy(a, "mine")).length, current: autos.owner === "mine", onpress: only(() => autos.setOwner("mine")) },
						{ key: "agents", label: "Run by agents", icon: "bot", count: all.filter((a) => autos.ownedBy(a, "agents")).length, current: autos.owner === "agents", onpress: only(() => autos.setOwner("agents")) },
						{ key: "failing", label: "Failing", status: failing ? "danger" : "ok", count: failing, current: autos.flags.includes("failing"), onpress: only(() => autos.toggleFlag("failing")) },
						{ key: "drafts", label: "Drafts", icon: "pen-line", count: drafts, current: autos.flags.includes("drafts"), onpress: only(() => autos.toggleFlag("drafts")) },
						{ key: "integrations", label: "Integrations", icon: "puzzle", href: `/${page.params.org}/automations/integrations` },
					],
				},
				...(projectRows.length ? [{ key: "automations-projects", label: "By project", rows: projectRows }] : []),
				...(runsOn.length > 1
					? [
							{
								key: "automations-runners",
								label: "Runs on",
								rows: runsOn.map((r) => ({ key: r || "project", label: autos.runnerName(r || null), icon: "server" as const, count: all.filter((a) => (a.runsOn ?? "") === r).length, current: autos.runner === r, onpress: only(() => autos.setRunner(r)) })),
							},
						]
					: []),
		];
		return groups;
	});
	pageChrome("automations", () => ({
		side: viewport.phone ? null : side,
		items: autos.nextRun ? [{ key: "automations-next", label: `next ${clockText(autos.nextRun)}`, icon: "clock" }] : [],
	}));
</script>

{#snippet side()}
	{#each sideGroups as g, i (g.key)}
		<SidebarGroup label={i ? g.label : undefined} aria-label={g.label}>
			{#each g.rows as r (r.key)}
				<SidebarItem label={r.label} icon={r.icon} href={r.href} onpress={r.onpress} count={r.count || undefined} active={r.current} status={r.status} dot={r.hue ? (r.hue as 1) : undefined} data-automations-view={r.key} />
			{/each}
		</SidebarGroup>
	{/each}
{/snippet}

<svelte:head><title>Automations · Yard</title></svelte:head>

<div class="autos-page" class:with-panel={tab === "list" && selected && !viewport.phone} class:phone={viewport.phone} data-automations-page>
	<PageShell>
		{#snippet lead()}
			<h1 class="p-ell">Automations</h1>
			{#if autos.loaded && tab === "list"}<span class="p-c3 count" data-automations-summary>{summaryText}</span>{/if}
		{/snippet}
		{#snippet actions()}
			{#if !viewport.phone}<Segmented items={TABS} value={tab} onchange={setTab} size="sm" role="tabs" label="View" />{/if}
			{#if viewport.phone}<Button size="sm" icon="puzzle" href={`/${page.params.org}/automations/integrations`} label="Integrations" data-automations-integrations>{""}</Button>{/if}
			{#if home}
				<SplitButton variant={viewport.phone ? "secondary" : "primary"} size="sm" icon="plus" label={viewport.phone ? "New" : "New automation"} menuLabel="Choose a trigger" items={NEW_ITEMS} onclick={() => void goto(newHref())} onselect={newFrom} />
			{/if}
		{/snippet}
		{#snippet bar()}
			{#if viewport.phone}<div class="tabs-row"><Segmented items={TABS} value={tab} onchange={setTab} size="sm" role="tabs" label="View" /></div>{/if}
		{/snippet}

		{#if scopes.error}
			<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else if tab === "health" && scopes.loaded && project === null}
			<EmptyState title="Pick a project" icon="activity">Health checks and heartbeats are read per project. Open a project to see its health.</EmptyState>
		{:else if tab === "health"}
			<div class="stack" data-automations-health>
				<HealthSummary overall={health.overall} message={health.message} checks={health.checks.length} heartbeats={health.heartbeats.length} />
				{#if health.error}<div class="p-alert danger" role="alert"><div class="p-alert-title">{health.error}</div></div>{/if}
				<h2 class="p-field-label">Health checks</h2>
				<ChecksView checks={health.checks} {now} busy={health.busy} onrun={(c) => void health.run(c)} ontoggle={(c, on) => void health.setEnabled(c.id, on)} />
				<h2 class="p-field-label">Heartbeats</h2>
				<HeartbeatsView heartbeats={health.heartbeats} {now} busy={health.busy} oncopy={(h) => { if (h.pingUrl) void copyText(h.pingUrl).then((ok) => (ok ? notify("Ping URL copied") : notify("Could not copy the ping URL", "error"))); }} ontoggle={(h, on) => void health.setEnabled(h.id, on)} />
			</div>
		{:else}
			<div class="stack">
				{#if testRun.view}
					<TestRunBanner view={testRun.view} by="You" runner={autos.runnerName(testOf)} busy={testRun.busy} onstop={() => void testRun.stop()} ondismiss={() => testRun.dismiss()} />
				{/if}
				<BeingMade rows={making.rows} href={makingHref} />
				<div class="bar" data-automations-filters>
					<div class="search"><SearchField value={autos.query} onchange={(q) => autos.setQuery(q)} placeholder="Filter by name or step" /></div>
					<button type="button" class="p-filter" class:on={autos.trigger !== "any"} aria-haspopup="menu" onclick={(e) => openFilter("trigger", e)} data-filter="trigger"><span class="p-c2">Trigger</span> {TRIGGER_FILTERS.find((t) => t.value === autos.trigger)?.label}<Icon name="chevron-down" size="sm" /></button>
					{#if allProjects}
						<button type="button" class="p-filter" aria-haspopup="menu" onclick={(e) => openFilter("group", e)} data-filter="group"><span class="p-c2">Group by</span> {autos.groupBy === "project" ? "Project" : "None"}<Icon name="chevron-down" size="sm" /></button>
					{/if}
					<button type="button" class="p-filter" class:on={autos.owner !== "all"} aria-haspopup="menu" onclick={(e) => openFilter("owner", e)} data-filter="owner"><span class="p-c2">Owner</span> {OWNER_FILTERS.find((o) => o.value === autos.owner)?.label}<Icon name="chevron-down" size="sm" /></button>
					{#each extraFilters as f (f)}<span class="p-filter on">{f}</span>{/each}
					<button type="button" class="p-filter add" aria-haspopup="menu" onclick={(e) => openFilter("more", e)} data-filter="more"><Icon name="plus" size="sm" />Filter</button>
					<span class="grow"></span>
					<Segmented items={SORTS} value={autos.sort} onchange={(v) => autos.setSort(v as SortBy)} size="sm" role="radio" label="Sort by" />
				</div>
				{#if filterMenu}
					<Menu anchor={filterMenu.anchor} label="Filter" onclose={() => (filterMenu = null)}>
						{#if filterMenu.which === "trigger"}
							{#each TRIGGER_FILTERS as t (t.value)}<MenuItem checked={autos.trigger === t.value} onselect={() => ((filterMenu = null), autos.setTrigger(t.value))}>{t.label}</MenuItem>{/each}
						{:else if filterMenu.which === "owner"}
							{#each OWNER_FILTERS as o (o.value)}<MenuItem checked={autos.owner === o.value} onselect={() => ((filterMenu = null), autos.setOwner(o.value))}>{o.label}</MenuItem>{/each}
						{:else if filterMenu.which === "group"}
							<MenuItem checked={autos.groupBy === "project"} onselect={() => ((filterMenu = null), autos.setGroupBy("project"))}>Project</MenuItem>
							<MenuItem checked={autos.groupBy === "none"} onselect={() => ((filterMenu = null), autos.setGroupBy("none"))}>None</MenuItem>
						{:else}
							{#each KINDS as k (k)}<MenuItem toggle checked={autos.kind === k} hint={`${autos.counts(k)}`} onselect={() => autos.setKind(autos.kind === k ? "all" : k)}>{KIND_WORDS[k]}</MenuItem>{/each}
							<MenuDivider />
							{#each FLAGS as f (f)}<MenuItem toggle checked={autos.flags.includes(f)} onselect={() => autos.toggleFlag(f)}>{FLAG_WORDS[f]}</MenuItem>{/each}
							{#if autos.filtered}
								<MenuDivider />
								<MenuItem icon="x" onselect={() => ((filterMenu = null), autos.clearFilters())}>Clear filters</MenuItem>
							{/if}
						{/if}
					</Menu>
				{/if}
				<AutomationsList
					groups={autos.groups}
					grouped={allProjects && autos.groupBy === "project"}
					project={groupProject}
					{owner}
					selected={autos.selected}
					loading={!autos.loaded}
					error={autos.error}
					busy={autos.busy}
					filtered={autos.filtered}
					{now}
					compact={viewport.phone}
					onselect={(id) => autos.select(id)}
					onrun={(a) => autos.startRun(a)}
					ontoggle={(a, on) => void autos.setEnabled(a, on)}
					editHref={(a) => `${automationHref(a)}/edit`}
					itemHref={madeByHref}
					oncopylink={copyLink}
					onremove={(a) => void autos.remove(a)}
					onclear={() => autos.clearFilters()}
				/>
				{#if home}
					<DraftComposer
						value={drafts.prompt}
						folder={`${home.slug ?? home.name}/.yard/automations/`}
						busy={drafts.busy}
						last={drafts.last ? { title: drafts.last.title, onopen: () => void showDraft(drafts.last!.automationId) } : null}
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
		{@const p = project ?? projectById(autos.projectOf[selected.id] ?? null) ?? null}
		{@const s = scopeOfAuto(selected.id)}
		<AutomationInspector
			automation={selected}
			runs={autos.runs}
			runsLoading={autos.runsLoading}
			bars={autos.bars}
			median={autos.median}
			busy={autos.busy === selected.id}
			ownerName={ownerName(selected.ownerId)}
			runnerName={autos.runnerName(selected.runsOn)}
			project={p ? { name: p.name, hue: hueOf(p.colour) } : null}
			postsTo={autos.postsTo}
			files={autos.files}
			folder={folderText(selected.id, selected.path)}
			filesHref={flowFolder(selected.id, selected.path)}
			editHref={`/${page.params.org}/${s}/automations/${selected.id}/edit`}
			itemHref={madeByHref(selected)}
			{now}
			onrun={() => autos.startRun(selected)}
			ontest={() => autos.startRun(selected, true)}
			ontoggle={(on) => void autos.setEnabled(selected, on)}
			onmove={() => void autos.openMove(selected)}
			onduplicate={() => void autos.duplicate(selected)}
			onremove={() => void autos.remove(selected)}
			onclose={() => autos.select(null)}
			runHref={(run) => `/${page.params.org}/${s}/automations/${selected.id}/runs/${run}`}
			chat={talk.of === selected.id && talk.within ? conversation : undefined}
			showChat={talk.open}
			onshowchat={(on) => (talk.open = on)}
		>
			{#snippet needs()}
				{#if selected.needs.length}<SecretsNeeded names={selected.needs} busy={autos.busy === selected.id} onsave={(name, value) => autos.saveSecret(selected, name, value)} />{/if}
			{/snippet}
			{#snippet changes()}
				{#if drafts.changes && drafts.pending && drafts.changesOf === selected.id}
					<AgentChanges changes={drafts.changes} busy={drafts.keeping} rawHref={`/${page.params.org}/${s}/automations/${selected.id}/edit?raw=1`} onkeep={() => void drafts.keep()} />
				{/if}
			{/snippet}
		</AutomationInspector>
{/snippet}

{#snippet conversation()}<AgentDm dm={talk.dm} panel within={talk.within} />{/snippet}

{#if autos.running}
	<RunInputsForm automation={autos.running} values={autos.values} test={autos.test} error={autos.formError} busy={autos.busy === autos.running.id} onvalue={(n, v) => autos.setValue(n, v)} ontest={(on) => autos.setTest(on)} onsubmit={() => void autos.submitRun()} onclose={() => autos.closeRun()} />
{/if}
{#if autos.moving}
	<MoveAutomationDialog automation={autos.moving} runners={autos.runners} value={autos.moveTo} busy={autos.busy === autos.moving.id} onpick={(id) => autos.pickMove(id)} onmove={() => void autos.move()} onclose={() => autos.closeMove()} />
{/if}
{#if autos.asking}
	<TurnOnDialog automation={autos.asking} busy={autos.busy === autos.asking.id} onsubmit={(values) => void autos.turnOnWith(values)} onclose={() => autos.closeAsk()} />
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
	/* PageShell's body has no inset of its own. */
	.autos-page > :global(.p-main > .p-main-body) {
		padding: 20px 24px;
	}
	.autos-page.phone > :global(.p-main > .p-main-body) {
		padding: 12px 16px;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.grow {
		flex: 1;
	}
	.search {
		width: 220px;
	}
	.count {
		white-space: nowrap;
		margin-left: 8px;
	}
	.tabs-row {
		padding: 0 12px 8px;
	}
	/* A66: on a phone the search takes its own row; the filters wrap and the sort takes the last row. */
	.phone .search {
		width: 100%;
	}
	.phone .grow {
		display: none;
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
