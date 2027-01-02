<script lang="ts">
	/*
	 * Hosted apps (A68, A69): `/[org]/[scope]/apps` lists the scope's hosted apps (one project's, or with `all`
	 * every project's), the org's runners as tiles, and the Deploy panel beside the list (`?deploy=1` opens it).
	 * The page makes the systems (`#lib/apps/hosted.svelte.ts`, `deploy.svelte.ts`) and hands their fields to the views.
	 * A72: a selected app opens its panel (Restart, Start, Move, logs: `#lib/apps/app-logs.svelte.ts`) when Deploy is
	 * closed; Move opens a dialog; the page provides the app commands to ⌘K while it is open.
	 * A71: an app's title opens its own page (`apps/[app]`); `?app=<id>` selects one (the way back from its page).
	 * A73: on a phone the list is rows, and the Deploy panel and the app's panel open in a BottomSheet.
	 */
	import { onDestroy } from "svelte";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { BottomSheet, Button, ConfirmDelete, EmptyState, Icon, Menu, MenuItem, PageShell, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import AppLogs from "#lib/apps/AppLogs.svelte";
	import AppPanel from "#lib/apps/AppPanel.svelte";
	import AppsList from "#lib/apps/AppsList.svelte";
	import MoveDialog from "#lib/apps/MoveDialog.svelte";
	import RecentDeploys from "#lib/apps/RecentDeploys.svelte";
	import type { HostedApp } from "@yard/shared/contract";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { appsChrome } from "#lib/apps/apps-chrome.ts";
	import { hueOfColour } from "#lib/project-home/project-home.ts";
	import { AppLogsState } from "#lib/apps/app-logs.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import DeployPanel from "#lib/apps/DeployPanel.svelte";
	import RunnerTiles from "#lib/apps/RunnerTiles.svelte";
	import { wakeMachine } from "#lib/machines/wake.ts";
	import { DeployState, STOP_AFTER_DAYS } from "#lib/apps/deploy.svelte.ts";
	import { HostedAppsState } from "#lib/apps/hosted.svelte.ts";
	import type { Notice } from "#lib/files/folder.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const notify: Notice = (text, tone = "default") => toasts.show(text, tone);

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));

	const hosted = new HostedAppsState(() => ({ org: org.org?.id ?? null, project: project?.id ?? null }), { notify });
	const deploy = new DeployState(() => ({ org: org.org?.id ?? null, project: project?.id ?? null, domain: hosted.domain, runners: hosted.runners }), {
		notify,
		ondeployed: (app) => hosted.put(app),
	});

	const logs = new AppLogsState();
	const panelApp = $derived(deploy.open ? null : hosted.selectedApp);
	const panel = getPanelState();

	const ready = $derived(scopes.loaded && project !== undefined);
	const phone = $derived(viewport.phone);
	const appHref = (app: { id: string }) => `/${page.params.org}/${scope}/apps/${encodeURIComponent(app.id)}`;
	const hostingRunners = $derived(hosted.runners.filter((r) => r.hosting));
	/**
	 * Whose log shows: the open panel's app, else (the Logs card under the list) the selected app or the first one
	 * running. On a phone the card is not drawn; an app's sheet has its log.
	 */
	const cardApp = $derived(phone || panelApp ? null : (hosted.selectedApp ?? hosted.shown.find((a) => a.status === "crashing") ?? hosted.shown.find((a) => a.status === "live") ?? null));
	const logApp = $derived(panelApp ?? cardApp);
	const canMove = (app: HostedApp) => hostingRunners.some((r) => r.id !== app.runsOn?.id);

	// The "Add runner" menu's button while it is open; "Use this computer" only in the desktop app.
	let addAnchor = $state<HTMLElement | null>(null); // ui-state: the Add runner menu's button while it is open
	const desktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
	const addRunnerHref = $derived(`/${page.params.org}/settings/machines?connect`);

	// The sidebar's one list (all apps, by status, by project), the CPU foot row and "2 live · 1 crashing" (round-3).
	const chrome = $derived(
		appsChrome({
			apps: hosted.apps,
			runners: hosted.runners,
			groups: hosted.groups,
			group: hosted.groupFilter,
			runner: hosted.runnerFilter,
			projects: project === null ? scopes.projects.filter((p) => p.key).map((p) => ({ id: p.id, href: `/${page.params.org}/${p.key}/apps`, hue: hueOfColour(p.colour) })) : null,
			onAll: () => {
				if (hosted.groupFilter) hosted.filterGroup(hosted.groupFilter);
				if (hosted.runnerFilter) hosted.filterRunner(hosted.runnerFilter);
			},
			onGroup: (g) => hosted.filterGroup(g),
			onRunner: (id) => hosted.filterRunner(id),
		}),
	);
	pageChrome("apps", () => ({ side: viewport.phone ? null : side, foot: chrome.foot, items: chrome.items }));
	const copyLink = (app: HostedApp) => void copyText(app.url ?? new URL(appHref(app), location.origin).href).then((ok) => notify(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error"));

	function askWhy(app: HostedApp) {
		const where = app.runsOn ? ` on ${app.runsOn.name}` : "";
		const why = app.error ? ` Its last error: ${app.error}` : "";
		panel?.askAbout(`Why did the hosted app ${app.title} (${app.url ?? app.subdomain})${where} restart?${why}`);
	}
	function askWhyDeploy(app: HostedApp, error: string | null) {
		panel?.askAbout(`Why did the last deploy of ${app.title} (${app.url ?? app.subdomain}) fail?${error ? ` It said: ${error}` : ""}`);
	}
	function showLogs(app: HostedApp) {
		hosted.select(app.id);
		logs.setView("app");
	}

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!ready) return;
		void project;
		void hosted.load();
	});
	$effect(() => logs.open(logApp?.id ?? null));
	// After a restart, start or move the app changes: read its log again so new lines show at once.
	$effect(() => {
		void logApp?.status;
		void logApp?.runsOn?.id;
		void logs.refresh();
	});
	// "Recent deploys · all apps": read again when the list is read or an app in it changes.
	$effect(() => {
		if (!hosted.loaded) return;
		void hosted.apps;
		void hosted.loadRecent();
	});
	onDestroy(() => logs.destroy());

	// ⌘K: Deploy demo in a project, and the selected app's actions, while this page is open.
	$effect(() => {
		if (!project) return;
		return commands.provide("apps.deploy", () => deploy.start());
	});
	$effect(() => {
		const app = panelApp;
		if (!app) return;
		const offs = [
			commands.provide("apps.restart", () => void hosted.restart(app)),
			commands.provide("apps.logs", () => logs.setView("app")),
			commands.provide("apps.move", () => hosted.openMove(app)),
		];
		return () => offs.forEach((off) => off());
	});

	function download() {
		const app = logApp;
		if (!app) return;
		const url = URL.createObjectURL(new Blob([logs.text()], { type: "text/plain" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = `${app.name}-${logs.view}.log`;
		a.click();
		URL.revokeObjectURL(url);
	}

	// `?app=<id>` selects that app once the list is read (coming back from its page), then leaves the address.
	$effect(() => {
		const want = page.url.searchParams.get("app");
		if (!hosted.loaded || !want) return;
		if (hosted.shown.some((a) => a.id === want)) hosted.select(want);
		const url = new URL(page.url.href);
		url.searchParams.delete("app");
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	});

	// `?deploy=1` opens the panel once the runners are known.
	$effect(() => {
		if (hosted.loaded && page.url.searchParams.get("deploy") === "1" && !deploy.open && project) deploy.start();
	});

	function openDeploy() {
		deploy.start();
	}
	function closeDeploy() {
		deploy.close();
		if (page.url.searchParams.has("deploy")) {
			const url = new URL(page.url.href);
			url.searchParams.delete("deploy");
			void goto(`${url.pathname}${url.search}`, { replaceState: true });
		}
	}
</script>

{#snippet side()}
	{#each chrome.sections ?? [] as g, i (g.key)}
		<SidebarGroup label={i ? g.label : undefined} aria-label={g.label}>
			{#each g.rows as r (r.key)}
				<SidebarItem label={r.label} icon={r.icon} href={r.href} onpress={r.onpress} count={r.count || undefined} active={r.current} dot={r.hue ? (r.hue as 1) : undefined} data-apps-view={r.key} />
			{/each}
		</SidebarGroup>
	{/each}
{/snippet}

<div class="apps-page" class:with-panel={!phone && (deploy.open || panelApp)} class:phone data-apps-page>
	<PageShell title="Hosted apps">
		{#snippet actions()}
			{#if !phone}<span class="p-c3 subtitle">Demos and previews, served by your own runners.</span>{/if}
			<Button variant="ghost" icon="server" haspopup="menu" expanded={!!addAnchor} onclick={(e: MouseEvent) => (addAnchor = addAnchor ? null : (e.currentTarget as HTMLElement))} data-runner-add>{phone ? "Runner" : "Add runner"}</Button>
			{#if project}
				<Button variant="primary" icon="rocket" onclick={openDeploy} disabled={deploy.open} data-deploy-open>{phone ? "Deploy" : "Deploy demo"}</Button>
			{/if}
		{/snippet}

		{#if scopes.error}
			<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else}
			<div class="stack">
				<RunnerTiles runners={hosted.runners} selected={hosted.runnerFilter} counts={(id) => hosted.counts(id)} onpick={(id) => hosted.filterRunner(id)} onwake={(r) => org.org && void wakeMachine(r.id, org.org.id)} />
				<AppsList
					apps={hosted.shown}
					selected={hosted.selected}
					loading={!hosted.loaded}
					error={hosted.error}
					busy={hosted.busy}
					noRunner={hosted.loaded && !hostingRunners.length}
					filtered={hosted.runnerFilter !== null || hosted.groupFilter !== null}
					showProject={project === null}
					href={appHref}
					compact={phone}
					onselect={(id) => hosted.select(id)}
					onredeploy={(app) => deploy.start(app)}
					onstop={(app) => void hosted.stop(app)}
					ondeploy={project ? openDeploy : undefined}
					onlogs={showLogs}
					onrestart={(app) => void hosted.restart(app)}
					{canMove}
					onmove={(app) => hosted.openMove(app)}
					onask={panel ? askWhy : undefined}
					ondelete={(app) => hosted.askDelete(app)}
					oncopylink={copyLink}
				/>
				{#if project === null && hosted.loaded}
					<p class="p-c3">Open a project to deploy a demo of it.</p>
				{/if}
				{#if cardApp}
					<div class="p-card" data-apps-logs-card>
						<div class="p-card-head">
							<Icon name="scroll-text" />Logs
							<span class="p-c3">{cardApp.title}{#if cardApp.runsOn} · <span class="p-where remote" class:off={!cardApp.runsOn.online}><Icon name="server" size="sm" />{cardApp.runsOn.name}</span>{/if}</span>
						</div>
						<div class="card-body">
							<AppLogs view={logs.view} lines={logs.shown} deploys={logs.deploys} online={logs.online} loading={logs.loading} error={logs.error} follow={logs.follow} query={logs.query} onview={(v) => logs.setView(v)} onfollow={(on) => logs.setFollow(on)} onquery={(q) => logs.setQuery(q)} ondownload={download} />
						</div>
					</div>
				{/if}
				{#if hosted.loaded && hosted.apps.length}
					<RecentDeploys deploys={hosted.recent} loading={hosted.recentLoading} onselect={(id) => hosted.select(id)} onask={panel ? (row) => askWhyDeploy(row.app, row.entry.error) : undefined} />
				{/if}
			</div>
		{/if}
	</PageShell>

	{#if deploy.open}
		{#if phone}
			<BottomSheet label="Deploy demo" onclose={closeDeploy} class="apps-sheet">
				{@render deployPanel()}
			</BottomSheet>
		{:else}
			{@render deployPanel()}
		{/if}
	{:else if panelApp}
		{#if phone}
			<BottomSheet label={panelApp.title} title={panelApp.title} onclose={() => hosted.select(null)} class="apps-sheet">
				{@render appPanel(panelApp, true)}
			</BottomSheet>
		{:else}
			{@render appPanel(panelApp, false)}
		{/if}
	{/if}
</div>

{#snippet deployPanel()}
		<DeployPanel
			app={deploy.app}
			projectName={project?.name ?? null}
			domain={hosted.domain}
			runners={deploy.runners}
			title={deploy.title}
			runsOn={deploy.runsOn}
			subdomain={deploy.subdomain}
			access={deploy.access}
			password={deploy.password}
			persistence={deploy.persistence}
			stopAfter={deploy.stopAfter}
			stopAfterDays={STOP_AFTER_DAYS}
			availability={deploy.availability}
			checking={deploy.checking}
			address={deploy.address}
			busy={deploy.busy}
			ready={deploy.ready}
			blocker={deploy.blocker}
			steps={deploy.steps}
			result={deploy.result}
			error={deploy.error}
			fix={deploy.outdated ? { label: "Open Computers", href: `/${page.params.org}/settings/machines` } : null}
			ontitle={(v) => deploy.setTitle(v)}
			onrunner={(id) => deploy.setRunner(id)}
			onsubdomain={(v) => deploy.setSubdomain(v)}
			onaccess={(v) => deploy.setAccess(v)}
			onpassword={(v) => deploy.setPassword(v)}
			onpersistence={(v) => deploy.setPersistence(v)}
			onstopafter={(on) => deploy.setStopAfter(on)}
			onsubmit={() => void deploy.submit()}
			onclose={closeDeploy}
			repos={deploy.repos.map((r) => r.slug)}
			repo={deploy.repo}
			branches={deploy.branches}
			branch={deploy.ref}
			build={deploy.build}
			keepsSource={!!deploy.app && !deploy.sourceTouched}
			sourceLoading={deploy.sourceLoading}
			onrepo={(slug) => void deploy.setRepo(slug)}
			onbranch={(name) => deploy.setRef(name)}
		/>
{/snippet}

{#snippet appPanel(panelApp: NonNullable<typeof hosted.selectedApp>, sheet: boolean)}
		<AppPanel
			app={panelApp}
			busy={hosted.busy === panelApp.id}
			view={logs.view}
			lines={logs.shown}
			deploys={logs.deploys}
			online={logs.online}
			loading={logs.loading}
			error={logs.error}
			follow={logs.follow}
			query={logs.query}
			canMove={hostingRunners.some((r) => r.id !== panelApp.runsOn?.id)}
			href={appHref(panelApp)}
			{sheet}
			onview={(v) => logs.setView(v)}
			onfollow={(on) => logs.setFollow(on)}
			onquery={(q) => logs.setQuery(q)}
			ondownload={download}
			onrestart={() => void hosted.restart(panelApp)}
			onwake={() => void hosted.wake(panelApp)}
			onstop={() => void hosted.stop(panelApp)}
			onredeploy={() => deploy.start(panelApp)}
			onmove={() => hosted.openMove(panelApp)}
			onclose={() => hosted.select(null)}
		/>
{/snippet}

{#if addAnchor}
	<Menu anchor={addAnchor} label="Add runner" placement="bottom-end" onclose={() => (addAnchor = null)} data={{ "data-runner-add-menu": "" }}>
		<MenuItem icon="terminal" onselect={() => ((addAnchor = null), void goto(addRunnerHref))}>Install the host runner on a machine…</MenuItem>
		{#if desktop}<MenuItem icon="laptop" onselect={() => ((addAnchor = null), void goto(addRunnerHref))}>Use this computer</MenuItem>{/if}
	</Menu>
{/if}

<ConfirmDelete
	open={!!hosted.deleting}
	name={hosted.deleting?.title ?? ""}
	detail="It stops, its address is freed and its saves go with it. The app goes to the trash; Restore brings back its settings."
	busy={!!hosted.deleting && hosted.busy === hosted.deleting.id}
	onconfirm={() => void hosted.remove()}
	oncancel={() => hosted.askDelete(null)}
/>

{#if hosted.moving}
	<MoveDialog app={hosted.moving} runners={hosted.moveTargets} value={hosted.moveTo} busy={hosted.busy === hosted.moving.id} onpick={(id) => hosted.pickMove(id)} onmove={() => void hosted.move()} onclose={() => hosted.closeMove()} />
{/if}

<style>
	.apps-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.apps-page.with-panel {
		grid-template-columns: minmax(0, 1fr) 372px;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the first column. */
	.apps-page > :global(.p-main) {
		grid-area: auto;
	}
	/* A phone's sheet: the panel's own ground gives way to the sheet's. */
	:global(.apps-sheet .p-deploy) {
		background: transparent;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 20px 24px;
	}
	.phone .stack {
		padding: 12px 16px;
	}
	.card-body {
		padding: 10px 14px 12px;
	}
	/* Tablet: the subtitle gives way before the buttons do. */
	@media (max-width: 900px) {
		.subtitle {
			display: none;
		}
	}
</style>
