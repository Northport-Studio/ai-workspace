<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import type { ProjectHomeWorktree } from "@yard/shared/contract";
	import { Count, Icon } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { wakeMachine } from "#lib/machines/wake.ts";

	import PlaytestSheet from "#lib/project-home/PlaytestSheet.svelte";
	import ProjectHome from "#lib/project-home/ProjectHome.svelte";
	import { homeLinks, runMenu, type RunChoice, type TreeAction } from "#lib/project-home/project-home.ts";
	import { ProjectHomeState } from "#lib/project-home/project-home.svelte.ts";
	import { StartWorkState, agentSettingsHrefs, menuChoices } from "#lib/patterns/start-work.svelte.ts";
	import { httpStartWork } from "#lib/patterns/start-work-api.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { StartWork } from "@yard/shared/ui";
	import { PLACES } from "#lib/shell/places.ts";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import OrgHome from "#lib/org-home/OrgHome.svelte";
	import RecoverDialog from "#lib/org-home/RecoverDialog.svelte";
	import { newHref, type NewChoice } from "#lib/org-home/org-home.ts";
	import { OrgHomeState } from "#lib/org-home/org-home.svelte.ts";
	import NewProjectDialog from "#lib/project-new/NewProjectDialog.svelte";
	import { NewProjectState } from "#lib/project-new/new-project.svelte.ts";
	import DuplicateProjectDialog from "#lib/projects/DuplicateProjectDialog.svelte";
	import { DuplicateProject, type DuplicateSource } from "#lib/projects/duplicate.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { undo } from "#lib/undo/undo.svelte.ts";

	// The scope's Home (plan F37). All projects' Home is the org home (plan O3); a project's is its home (plan O7).
	const shell = getShellState();
	const places = $derived(PLACES.filter((p) => p.id !== "home" && !shell?.frame.hiddenRail.includes(p.id)));
	const orgHome = new OrgHomeState(page.params.org!, { undo, notify: (text, tone) => toasts.show(text, tone) });
	$effect(() => {
		if (page.params.scope === "all") void orgHome.load();
	});
	$effect(() => () => orgHome.dispose());

	// New project (plan O5): the dialog over any scope's Home; `?new=project` (or `?new=<template slug>`) opens it,
	// and so does the palette's "New project".
	let newProject = $state<NewProjectState | null>(null);
	const orgId = $derived(shell?.org?.id ?? orgHome.home?.org.id);
	function openNew(choice: NewChoice = "project", from?: { name: string }, template?: string) {
		const href = newHref(page.params.org!, choice);
		if (href) return void goto(href);
		const flow = new NewProjectState(() => orgId);
		newProject = flow;
		void flow.load(template).then(() => {
			if (from) flow.setName(`${from.name} copy`);
			if (choice === "template" && !template && flow.sources.templates[0]) flow.setTemplate(flow.sources.templates[0].id);
			if (choice === "repos") flow.go("repos");
		});
	}
	function closeNew() {
		newProject = null;
		if (!page.url.searchParams.has("new")) return;
		const url = new URL(page.url.href);
		url.searchParams.delete("new");
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false } as never);
	}
	async function createProject() {
		const result = await newProject?.create();
		if (!result) return;
		newProject = null;
		void shell?.loadProjects();
		void goto(result.project.key ? `/${page.params.org}/${result.project.key}` : `/${page.params.org}/all`);
	}
	// Duplicate project: the card's ⋯ on the org home and the head's ⋯ on a project's home.
	let duplicating = $state<DuplicateProject | null>(null);
	function openDuplicate(source: DuplicateSource) {
		duplicating = new DuplicateProject(source);
	}
	async function duplicate() {
		const result = await duplicating?.submit();
		if (!result) return;
		duplicating = null;
		void shell?.loadProjects();
		void goto(result.project.key ? `/${page.params.org}/${result.project.key}` : `/${page.params.org}/all`);
	}
	$effect(() => {
		const wanted = page.url.searchParams.get("new");
		if (wanted && !untrack(() => newProject)) untrack(() => openNew("project", undefined, wanted === "project" ? undefined : wanted));
	});
	// `project.new` (defaults.ts) opens the dialog here; elsewhere the shell brings you here with `?new=project`.
	$effect(() => commands.provide("project.new", () => openNew("project")));

	const org = $derived(page.params.org!);
	const scope = $derived(page.params.scope!);
	const project = $derived(scope === "all" ? null : (shell?.projects.find((p) => p.key === scope) ?? null));
	let home = $state<ProjectHomeState | null>(null);
	$effect(() => {
		const id = project?.id;
		if (!id) return;
		if (!home) {
			home = new ProjectHomeState(id);
			void home.load();
		} else home.use(id);
	});
	const links = $derived(homeLinks(org, home?.home?.project.key ?? scope));
	// The head's Comments open the right panel on the project; Start work on the Items card's untaken rows.
	const panel = getPanelState();
	$effect(() => {
		const p = home?.home?.project;
		if (!panel || !p || !project) return;
		return panel.setObject({ id: p.objectId, kind: "project", title: p.name, href: page.url.pathname, comments: true });
	});
	const start = new StartWorkState(httpStartWork);
	$effect(() => {
		if (project?.id) untrack(() => void start.load());
	});
	async function startOn(itemId: string) {
		const done = await start.start(itemId);
		if (done) void home?.load();
		else if (start.error) toasts.show(start.error, "error");
	}

	// A chat run card's Playtest (`?playtest=<run>`): once the home is read, the sheet opens on the live app, starting
	// it on the box when it is not running; the address drops the parameter so a reload does not start it again.
	$effect(() => {
		if (!page.url.searchParams.has("playtest") || !home?.home || home.loading || home.home.project.id !== project?.id) return;
		untrack(() => {
			void home?.openPlaytest();
			const url = new URL(page.url.href);
			url.searchParams.delete("playtest");
			void goto(`${url.pathname}${url.search}`, { replace: true });
		});
	});

	function choose(choice: RunChoice) {
		if (!home) return;
		if (choice === "local" || choice === "box") void home.run(choice);
		else if (choice === "playtest") home.playtest = true;
		else void goto(links.deploy);
	}

	function tree(t: ProjectHomeWorktree, action: TreeAction) {
		if (action === "open") void goto(links.code(t));
		else if (action === "pr" && t.pr?.url) window.open(t.pr.url, "_blank", "noopener");
		// Renaming, removing and handing over are the item's: its page has them.
		else if (t.itemRef) void goto(links.item(t.itemRef));
	}

	// "New" (C) is a new item here, and Deploy demo deploys this project's app.
	$effect(() => {
		if (!project) return;
		const offs = [commands.provide("compose", () => void goto(links.newItem)), commands.provide("apps.deploy", () => void goto(links.deploy))];
		return () => offs.forEach((off) => off());
	});

	// ⌘R runs the project on this computer (stops it when it runs there), ⌥⌘R on the box (`run.local`, `run.box` in
	// the commands table); the browser's reload stays on the other pages.
	function runKey(where: "local" | "box"): boolean {
		const h = home;
		if (!h?.home) return false;
		const choice = runMenu(h.home).find((i) => i.id === where);
		if (!choice || choice.disabled) return false;
		void (where === "local" && h.runningLocally ? h.stop() : h.run(where));
		return true;
	}
	$effect(() => {
		if (!project) return;
		const offs = [commands.provide("run.local", () => runKey("local")), commands.provide("run.box", () => runKey("box"))];
		return () => offs.forEach((off) => off());
	});

	// "Machine offline"'s Wake: another machine on its network sends Wake-on-LAN; the toast says which, or why not.
	let waking = $state(false); // ui-state: the Wake button's call is out
	async function wakeHome() {
		const machine = home?.home?.machine;
		if (!machine || !orgId || waking) return;
		waking = true;
		if (await wakeMachine(machine.id, orgId)) void home?.load();
		waking = false;
	}
</script>

<svelte:head><title>{page.params.scope === "all" ? (orgHome.home?.org.name ?? "Home") : (shell?.currentScope.name ?? "Home")} · Yard</title></svelte:head>

{#if page.params.scope === "all"}
	<OrgHome
		org={page.params.org!}
		home={orgHome.home}
		loading={orgHome.loading}
		error={orgHome.error}
		orderError={orgHome.orderError}
		archiveError={orgHome.archiveError}
		hue={hueOf}
		phone={viewport.phone}
		archived={orgHome.archived}
		archivedLoaded={orgHome.archivedLoaded}
		archiving={orgHome.archiving}
		recovering={orgHome.recover.busyId}
		facts={orgHome.facts}
		onretry={() => void orgHome.load()}
		onmove={(id, before) => void orgHome.move(id, before)}
		onnew={(choice, template) => openNew(choice, undefined, template)}
		uploading={orgHome.uploading}
		ondropfiles={(p, files) => void orgHome.upload(p, files)}
		onarchive={(p) => void orgHome.archive(p.id)}
		onduplicate={(p) => openDuplicate({ id: p.id, name: p.name, key: p.key })}
		onarchivedopen={() => void orgHome.loadArchived()}
		onrecover={(w) => void orgHome.recover.start(w)}
	>
		{#snippet cards()}
			{#if orgHome.home && viewRegistry.forSlot("home.card").length}
				<ViewSlot registry={viewRegistry} workspaceId={orgHome.home.org.id} slot="home.card" context={{}} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
			{/if}
		{/snippet}
	</OrgHome>
	{#if orgHome.recover.target}
		{@const target = orgHome.recover.target}
		<RecoverDialog
			name={target.name}
			previousRunnerId={target.runner?.id ?? null}
			runners={orgHome.recover.runners.runners}
			loaded={orgHome.recover.runners.loaded}
			machinesHref={`/${page.params.org}/settings/machines`}
			busy={orgHome.recover.busyId !== null}
			error={orgHome.recover.error}
			onrecover={(runnerId) => void orgHome.recover.recover(target, runnerId)}
			onclose={() => orgHome.recover.close()}
		/>
	{/if}
{:else if shell && project && home}
	<ProjectHome
		{org}
		projectKey={scope}
		name={shell.currentScope.name}
		hue={shell.currentScope.hue}
		home={home.home}
		loading={home.loading}
		error={home.error}
		running={home.runningLocally}
		busy={home.busy}
		runError={home.runError}
		onretry={() => void home?.load()}
		onrun={choose}
		onstop={() => void home?.stop()}
		onask={() => commands.run("ask")}
		onplaytest={() => home && (home.playtest = true)}
		ontree={tree}
		onbranch={(repo) => void goto(`${links.newItem}&repo=${encodeURIComponent(repo)}`)}
		onduplicate={() => home?.home && openDuplicate({ id: home.home.project.id, name: home.home.project.name, key: home.home.project.key })}
		oncomments={panel ? () => panel.show("comments") : undefined}
		onwake={home.home?.machine && orgId ? () => void wakeHome() : undefined}
		{waking}
		posters={home.posters}
	>
		{#snippet startwork(i)}
			<StartWork
				agent={start.choice?.agent ?? "claude"}
				account={start.choice?.account ?? ""}
				accounts={menuChoices(start.choices)}
				planFirst={start.planFirst}
				busy={start.starting}
				onconnect={() => void goto(agentSettingsHrefs(org, scope).connect)}
				onstart={() => void startOn(i.id)}
				onpick={(c) => start.pick(c)}
				onplanfirst={(on) => (start.planFirst = on)}
			/>
		{/snippet}
		{#snippet cards()}
			<ViewSlot registry={viewRegistry} workspaceId={project.id} slot="project.overview.card" context={{ project: project.id }} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
		{/snippet}
	</ProjectHome>
	{#if home.playtest && home.home}
		<PlaytestSheet
			name={home.home.project.name}
			app={home.app}
			box={runMenu(home.home).find((i) => i.id === "box")}
			busy={home.busy === "box"}
			error={home.runError}
			copied={home.copied}
			deployHref={links.deploy}
			onrunbox={() => void home?.run("box")}
			oncopy={(url) => void home?.copy(url)}
			onclose={() => home && (home.playtest = false)}
		/>
	{/if}
{:else if shell}
	<div class="p-main-head">
		<div class="p-main-title">
			<span class={["p-pdot", shell.currentScope.hue === null ? "all" : `p-hue${shell.currentScope.hue}`]} aria-hidden="true"></span>
			{shell.currentScope.name}
		</div>
	</div>
	<div class="home">
		{#each places as place (place.id)}
			<a class="p-card place" href={shell.hrefOf(place.id)}>
				<Icon name={place.icon} class="p-i" />
				<span class="label">{place.label}</span>
				{#if place.count && shell.count(place.id)}<Count value={shell.count(place.id)} tone="muted" />{/if}
			</a>
		{/each}
	</div>
{/if}

{#if newProject}
	<NewProjectDialog flow={newProject} org={page.params.org!} orgName={orgHome.home?.org.name ?? shell?.org?.name ?? page.params.org!} phone={viewport.phone} oncreate={() => void createProject()} onclose={closeNew} />
{/if}
{#if duplicating}
	<DuplicateProjectDialog flow={duplicating} onduplicate={() => void duplicate()} onclose={() => (duplicating = null)} />
{/if}

<style>
	.home {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: var(--s3);
		padding: var(--s5);
	}
	.place {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
		color: var(--text);
		text-decoration: none;
	}
	.place:hover {
		background: var(--hover);
	}
	.label {
		flex: 1;
		font-weight: 500;
	}
</style>
