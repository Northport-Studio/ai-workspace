<script lang="ts">
	/*
	 * Hosted apps (A68, A69): `/[org]/[scope]/apps` lists the scope's hosted apps (one project's, or with `all`
	 * every project's), the org's runners as tiles, and the Deploy panel beside the list (`?deploy=1` opens it).
	 * The page makes the systems (`#lib/apps/hosted.svelte.ts`, `deploy.svelte.ts`) and hands their fields to the views.
	 * A72: a selected app opens its panel (Restart, Start, Move, logs: `#lib/apps/app-logs.svelte.ts`) when Deploy is
	 * closed; Move opens a dialog; the page provides the app commands to ⌘K while it is open.
	 */
	import { onDestroy } from "svelte";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { Button, EmptyState, PageShell } from "@yard/shared/ui";
	import AppPanel from "#lib/apps/AppPanel.svelte";
	import AppsList from "#lib/apps/AppsList.svelte";
	import MoveDialog from "#lib/apps/MoveDialog.svelte";
	import { AppLogsState } from "#lib/apps/app-logs.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import DeployPanel from "#lib/apps/DeployPanel.svelte";
	import RunnerTiles from "#lib/apps/RunnerTiles.svelte";
	import { DeployState, STOP_AFTER_DAYS } from "#lib/apps/deploy.svelte.ts";
	import { HostedAppsState } from "#lib/apps/hosted.svelte.ts";
	import type { Notice } from "#lib/files/folder.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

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

	const ready = $derived(scopes.loaded && project !== undefined);
	const hostingRunners = $derived(hosted.runners.filter((r) => r.hosting));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!ready) return;
		void project;
		void hosted.load();
	});
	$effect(() => logs.open(panelApp?.id ?? null));
	// After a restart, start or move the app changes: read its log again so new lines show at once.
	$effect(() => {
		void panelApp?.status;
		void panelApp?.runsOn?.id;
		void logs.refresh();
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
		const app = panelApp;
		if (!app) return;
		const url = URL.createObjectURL(new Blob([logs.text()], { type: "text/plain" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = `${app.name}-${logs.view}.log`;
		a.click();
		URL.revokeObjectURL(url);
	}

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

<div class="apps-page" class:with-panel={deploy.open || panelApp} data-apps-page>
	<PageShell title="Hosted apps">
		{#snippet actions()}
			<span class="p-c3">demos and previews, served by your own runners</span>
			{#if project}
				<Button variant="primary" icon="rocket" onclick={openDeploy} disabled={deploy.open} data-deploy-open>Deploy demo</Button>
			{/if}
		{/snippet}

		{#if scopes.error}
			<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else}
			<div class="stack">
				<RunnerTiles runners={hosted.runners} selected={hosted.runnerFilter} counts={(id) => hosted.counts(id)} onpick={(id) => hosted.filterRunner(id)} />
				<AppsList
					apps={hosted.shown}
					selected={hosted.selected}
					loading={hosted.loading || !hosted.loaded}
					error={hosted.error}
					busy={hosted.busy}
					noRunner={hosted.loaded && !hostingRunners.length}
					filtered={hosted.runnerFilter !== null}
					showProject={project === null}
					onselect={(id) => hosted.select(id)}
					onredeploy={(app) => deploy.start(app)}
					onstop={(app) => void hosted.stop(app)}
					ondeploy={project ? openDeploy : undefined}
				/>
				{#if project === null && hosted.loaded}
					<p class="p-c3">Open a project to deploy a demo of it.</p>
				{/if}
			</div>
		{/if}
	</PageShell>

	{#if deploy.open}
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
			ontitle={(v) => deploy.setTitle(v)}
			onrunner={(id) => deploy.setRunner(id)}
			onsubdomain={(v) => deploy.setSubdomain(v)}
			onaccess={(v) => deploy.setAccess(v)}
			onpassword={(v) => deploy.setPassword(v)}
			onpersistence={(v) => deploy.setPersistence(v)}
			onstopafter={(on) => deploy.setStopAfter(on)}
			onsubmit={() => void deploy.submit()}
			onclose={closeDeploy}
		/>
	{:else if panelApp}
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
	{/if}
</div>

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
	.stack {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
</style>
