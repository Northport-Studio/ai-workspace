<script lang="ts">
	/*
	 * Insights (core since spec D5; it was a mod): `/[org]/[scope]/insights` is one project's stats and the databases
	 * they read (pick a project in the `all` scope). The page makes the `InsightsState` and the sources' model and says
	 * what the person may do; `InsightsPage` draws them. Off in Settings › Features, the page says so and keeps the data.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState, PageShell } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import FeatureOff from "#lib/features/FeatureOff.svelte";
	import { blockChatId } from "#lib/library/doc-chats.svelte.ts";
	import InsightsPage from "#lib/insights/InsightsPage.svelte";
	import { InsightsState } from "#lib/insights/insights.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const shell = getShellState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const role = $derived(org.org?.role ?? "viewer");
	const canEdit = $derived(role !== "viewer" && role !== "guest");
	const off = $derived(!!shell?.frame.featuresOff.has("insights"));
	const settingsHref = $derived(scope === "all" ? `/${slug}/settings/features` : `/${slug}/${scope}/settings/features`);
	const toast = (text: string, tone?: "default" | "error") => toasts.show(text, tone);
	/** "Open its log": the stat's own agent chat (the same one every time), opened in Chat. */
	const openLog = (ws: string) => (blockId: string, sheetId: string | null, title: string) =>
		void blockChatId(ws, blockId, sheetId, title)
			.then((chat) => goto(`/${slug}/chat/agent/${encodeURIComponent(chat)}`))
			.catch((err: unknown) => toast(`The log did not open: ${(err as Error).message}`, "error"));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});

	/** The project's stats and its databases; new ones when the project changes. */
	let models = $state.raw<{ insights: InsightsState; sources: MonitorsViewState } | null>(null);
	/** "Read tables again" runs on the project's computer: whether it is online, read with the project. */
	let runnerOnline = $state(false);
	$effect(() => {
		const p = project;
		if (!p || off) return;
		const made = untrack(() => ({
			insights: new InsightsState({ workspaceId: p.id, canEdit: () => canEdit, toast, openLog: openLog(p.id) }),
			sources: new MonitorsViewState(monitorsOf(p.id), toast),
		}));
		models = made;
		const stop = made.insights.start();
		let live = true;
		void unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws: p.id } } }))
			.then((ws) => {
				if (live) runnerOnline = ws.runner?.online ?? false;
			})
			.catch(() => {});
		return () => {
			live = false;
			stop();
			if (models === made) models = null;
		};
	});
</script>

<svelte:head><title>Insights{project ? ` · ${project.name}` : ""} · Yard</title></svelte:head>

{#if off}
	<PageShell title="Insights"><FeatureOff feature="insights" {settingsHref} icon="table" /></PageShell>
{:else if project === null}
	<PageShell title="Insights">
		<EmptyState size="page" icon="table" title="Pick a project" data={{ "data-insights-pick": "" }}>Stats are kept per project: pick one in the project switcher to see its insights.</EmptyState>
	</PageShell>
{:else if scopes.loaded && project === undefined}
	<PageShell title="Insights">
		<EmptyState size="page" icon="table" title="No such project">No project here has the key {scope}.</EmptyState>
	</PageShell>
{:else if models}
	<InsightsPage insights={models.insights} sources={models.sources} canManage={canEdit} {runnerOnline} {toast} />
{/if}
