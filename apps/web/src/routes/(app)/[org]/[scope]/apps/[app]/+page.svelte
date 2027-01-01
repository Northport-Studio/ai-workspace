<script lang="ts">
	/*
	 * One hosted app's page (A71): `/[org]/[scope]/apps/[app]?tab=overview|logs|config|ports|data`. The page makes
	 * `AppPageState` (the app, its app.yaml, starts and bundle files) and `AppLogsState` (the Logs tab) and hands
	 * their fields to `AppPage`. The tab is in the address, so a link opens it and Back goes to the tab before.
	 * w8: the header's Deploy opens the Deploy panel beside the page (a BottomSheet on a phone; `DeployState`, as on the
	 * Apps list), which asks before it starts and shows each step; Move… opens `MoveDialog` (`HostedAppsState`'s move,
	 * A72) to pick another runner and confirm. Both hand the app they leave back to `AppPageState`.
	 * Move… is a menu: to another runner, or to another project (`MoveProjectDialog`, the org's projects from
	 * `WorkspacesState`); after that the page follows the app to its new project's address.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { BottomSheet } from "@yard/shared/ui";
	import AppPage from "#lib/apps/AppPage.svelte";
	import DeployPanel from "#lib/apps/DeployPanel.svelte";
	import MoveDialog from "#lib/apps/MoveDialog.svelte";
	import MoveProjectDialog from "#lib/apps/MoveProjectDialog.svelte";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
	import { AppLogsState } from "#lib/apps/app-logs.svelte.ts";
	import { AppPageState, tabOf, type AppTab } from "#lib/apps/app-page.svelte.ts";
	import { DeployState, STOP_AFTER_DAYS } from "#lib/apps/deploy.svelte.ts";
	import { HostedAppsState } from "#lib/apps/hosted.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const id = $derived(page.params.app ?? null);
	const tab = $derived(tabOf(page.url.searchParams.get("tab")));
	const backHref = $derived(`/${page.params.org}/${page.params.scope ?? "all"}/apps?app=${encodeURIComponent(id ?? "")}`);

	const notify = (text: string, tone: "default" | "error" = "default") => toasts.show(text, tone);
	const org = getOrgState();
	const one = new AppPageState({ notify });
	const logs = new AppLogsState();
	// The app's project: its runners (for Move and the Deploy panel) and the org's hosting domain.
	const hosted = new HostedAppsState(() => ({ org: org.org?.id ?? null, project: one.app?.projectId ?? null }), { notify });
	const deploy = new DeployState(() => ({ org: org.org?.id ?? null, project: one.app?.projectId ?? null, domain: hosted.domain, runners: hosted.runners }), {
		notify,
		ondeployed: (app) => one.put(app),
	});
	const canMove = $derived(hosted.runners.some((r) => r.hosting && r.id !== one.app?.runsOn?.id));

	$effect(() => {
		if (one.app?.projectId) void hosted.load();
	});
	// A move ends with the app as the API left it (the dialog closes on success): the page shows it at once.
	async function move() {
		await hosted.move();
		const moved = hosted.moving ? null : hosted.apps.find((a) => a.id === one.app?.id);
		if (moved) one.put(moved);
	}

	// Move to another project: the org's projects are read when the dialog opens.
	const projects = new WorkspacesState(() => org.org?.id);
	function openMoveProject() {
		if (!one.app) return;
		hosted.openMoveProject(one.app);
		void projects.load();
	}
	async function moveProject() {
		const name = projects.workspaces.find((w) => w.id === hosted.projectTo)?.name ?? "the project";
		const moved = await hosted.moveProject(name);
		if (!moved) return;
		one.put(moved);
		// In a one-project scope the address names the old project: follow the app to its new one.
		const scope = page.params.scope && page.params.scope !== "all" ? (moved.projectKey ?? "all") : null;
		if (scope) void goto(`/${page.params.org}/${scope}/apps/${encodeURIComponent(moved.id)}${page.url.search}`, { replaceState: true });
	}

	$effect(() => void one.open(id));
	// The log follows only while its tab is open.
	$effect(() => logs.open(tab === "logs" ? id : null));
	// After a restart or start the app changes: read its starts and log again.
	$effect(() => {
		void one.app?.status;
		if (tab === "logs") void logs.refresh();
	});
	onDestroy(() => logs.destroy());

	$effect(() => {
		const app = one.app;
		if (!app) return;
		const offs = [
			commands.provide("apps.restart", () => void one.restart()),
			commands.provide("apps.logs", () => setTab("logs")),
			commands.provide("apps.deploy", () => deploy.start(app)),
			commands.provide("apps.move", () => hosted.openMove(app)),
		];
		return () => offs.forEach((off) => off());
	});

	function setTab(next: AppTab) {
		const url = new URL(page.url.href);
		if (next === "overview") url.searchParams.delete("tab");
		else url.searchParams.set("tab", next);
		void goto(`${url.pathname}${url.search}`);
	}

	function download() {
		const app = one.app;
		if (!app) return;
		const url = URL.createObjectURL(new Blob([logs.text()], { type: "text/plain" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = `${app.name}-${logs.view}.log`;
		a.click();
		URL.revokeObjectURL(url);
	}

	// Leaving with an unsaved app.yaml asks first.
	$effect(() => {
		if (!one.dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	});
	pageChrome("app-page", () => ({ title: one.app?.name ?? null }));
</script>

<div class="app-route" class:with-panel={!viewport.phone && deploy.open} data-app-route>
<AppPage
	app={one.app}
	{tab}
	loading={one.loading}
	error={one.error}
	busy={one.busy}
	{backHref}
	phone={viewport.phone}
	deploys={one.deploys}
	logs={{ view: logs.view, lines: logs.shown, deploys: logs.deploys, online: logs.online, loading: logs.loading, error: logs.error, follow: logs.follow, query: logs.query }}
	config={one.config}
	draft={one.draft}
	dirty={one.dirty}
	saving={one.saving}
	saveErrors={one.saveErrors}
	seedFiles={one.data.seed}
	metaFiles={one.data.meta}
	ontab={setTab}
	onrestart={() => void one.restart()}
	onwake={() => void one.wake()}
	onstop={() => void one.stop()}
	onredeploy={() => one.app && deploy.start(one.app)}
	onmove={() => one.app && hosted.openMove(one.app)}
	onmoveproject={openMoveProject}
	{canMove}
	deploying={deploy.busy}
	moving={!!one.app && hosted.busy === one.app.id}
	onview={(v) => logs.setView(v)}
	onfollow={(on) => logs.setFollow(on)}
	onquery={(q) => logs.setQuery(q)}
	ondownload={download}
	ondraft={(text) => one.setDraft(text)}
	onsave={() => void one.save()}
	onrevert={() => one.revert()}
/>

{#if deploy.open}
	{#if viewport.phone}
		<BottomSheet label="Deploy" onclose={() => deploy.close()} class="apps-sheet">
			{@render deployPanel()}
		</BottomSheet>
	{:else}
		{@render deployPanel()}
	{/if}
{/if}
</div>

{#snippet deployPanel()}
	<DeployPanel
		app={deploy.app}
		projectName={one.app?.projectName ?? null}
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
		onclose={() => deploy.close()}
	/>
{/snippet}

{#if hosted.moving}
	<MoveDialog app={hosted.moving} runners={hosted.moveTargets} value={hosted.moveTo} busy={hosted.busy === hosted.moving.id} onpick={(id) => hosted.pickMove(id)} onmove={() => void move()} onclose={() => hosted.closeMove()} />
{/if}

{#if hosted.movingProject}
	<MoveProjectDialog app={hosted.movingProject} projects={projects.workspaces} value={hosted.projectTo} busy={hosted.busy === hosted.movingProject.id} onpick={(id) => hosted.pickProject(id)} onmove={() => void moveProject()} onclose={() => hosted.closeMoveProject()} />
{/if}

<style>
	.app-route {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.app-route.with-panel {
		grid-template-columns: minmax(0, 1fr) 372px;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the first column. */
	.app-route > :global(.p-main) {
		grid-area: auto;
	}
	:global(.apps-sheet .p-deploy) {
		background: transparent;
	}
</style>
