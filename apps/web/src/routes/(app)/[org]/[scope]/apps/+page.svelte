<script lang="ts">
	/*
	 * Hosted apps (A68, A69): `/[org]/[scope]/apps` lists the scope's hosted apps (one project's, or with `all`
	 * every project's), the org's runners as tiles, and the Deploy panel beside the list (`?deploy=1` opens it).
	 * The page makes the systems (`#lib/apps/hosted.svelte.ts`, `deploy.svelte.ts`) and hands their fields to the views.
	 */
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { Button, EmptyState, PageShell } from "@yard/shared/ui";
	import AppsList from "#lib/apps/AppsList.svelte";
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

<div class="apps-page" class:with-panel={deploy.open} data-apps-page>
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
	{/if}
</div>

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
