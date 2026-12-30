<script lang="ts">
	/*
	 * History (W25): `/[org]/[KEY]/history`, a project's commits with DiffView, and reverting a commit, one file of it
	 * or one hunk (`?commit=<sha>&path=<file>` is what is open). The page makes `ProjectHistory`
	 * (`#lib/history/history.svelte.ts` on `history-api.ts`); `HistoryPageView` draws it. In `all` there is no one
	 * history: it asks for a project.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState, PageShell } from "@yard/shared/ui";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import HistoryPageView from "#lib/history/HistoryPageView.svelte";
	import { ProjectHistory } from "#lib/history/history.svelte.ts";
	import { httpHistory } from "#lib/history/history-api.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const history = new ProjectHistory(httpHistory((text, tone) => void toasts.show(text, tone)), () => project?.id ?? null);
	const commit = $derived(page.url.searchParams.get("commit"));
	const path = $derived(page.url.searchParams.get("path"));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!project?.id) return;
		untrack(() => void history.load());
	});
	// The address says what is open: a commit, and one of its files.
	$effect(() => {
		if (!project?.id) return;
		const sha = commit;
		const file = path;
		untrack(() => {
			if (!sha) history.close();
			else if (history.open !== sha || (file && history.diff?.path !== file)) void history.show(sha, file);
		});
	});

	function setOpen(sha: string | null, file: string | null = null) {
		const url = new URL(page.url.href);
		if (sha) url.searchParams.set("commit", sha);
		else url.searchParams.delete("commit");
		if (file) url.searchParams.set("path", file);
		else url.searchParams.delete("path");
		void goto(`${url.pathname}${url.search}`, { replace: !!sha && sha === commit, reset: false });
	}
	async function confirmRevert() {
		if (await history.confirm()) setOpen(null);
	}
</script>

<svelte:head><title>History · {project?.name ?? "Yard"}</title></svelte:head>

<PageShell title="History">
	<div class="page" data-history-route>
		{#if scopes.error}
			<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else if scopes.loaded && project === null}
			<EmptyState title="Pick a project" icon="history">Each project keeps its own history. Open one from the sidebar to see its commits.</EmptyState>
		{:else if project}
			<HistoryPageView
				commits={history.commits}
				open={history.open}
				diff={history.diff}
				files={history.files}
				diffLoading={history.diffLoading}
				diffError={history.diffError}
				loading={history.loading}
				loaded={history.loaded}
				error={history.error}
				filter={history.filter}
				busy={history.busy}
				ask={history.ask}
				phone={viewport.phone}
				runHref={(run) => `/${slug}/${scope}/runs/${run}`}
				onopen={(sha) => setOpen(sha)}
				onfile={(sha, file) => setOpen(sha, file)}
				onclose={() => setOpen(null)}
				onfilter={(text) => (history.filter = text)}
				onrevert={(ask) => history.askRevert(ask)}
				onconfirm={() => void confirmRevert()}
				oncancel={() => history.cancel()}
			/>
		{/if}
	</div>
</PageShell>

<style>
	.page {
		height: 100%;
		min-height: 0;
	}
</style>
