<script lang="ts">
	/*
	 * Runs › Tests (W45): `/[org]/[scope]/runs/tests?tab=runs|baselines|configs`. The scope's projects (one, or all
	 * of them in `all`) feed `TestsState` (`#lib/runs/tests.svelte.ts` on `runs-api.ts`); `TestsView` draws the tabs.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { PageShell } from "@yard/shared/ui";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { rangeOf } from "#lib/runs/kpis.ts";
	import RunsTabs from "#lib/runs/RunsTabs.svelte";
	import { httpTests } from "#lib/runs/runs-api.ts";
	import TestsView from "#lib/runs/TestsView.svelte";
	import { tabOf, TestsState, type TestsTab } from "#lib/runs/tests.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const chosen = $derived(project ? [project] : project === null ? scopes.projects : []);
	const ready = $derived(!!org.org?.id && scopes.loaded && project !== undefined);

	const tab = $derived(tabOf(page.url.searchParams.get("tab")));
	const days = $derived(rangeOf(page.url.searchParams.get("range")));
	const projectKeys = $derived(new Map(scopes.projects.map((p) => [p.id, p.key ?? p.name])));

	const tests = new TestsState(httpTests(), () => ({
		org: org.org?.id ?? null,
		projects: chosen.map((p) => ({ id: p.id, key: p.key ?? p.name, name: p.name })),
		days,
	}));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!ready) return;
		void chosen;
		void days;
		untrack(() => void tests.load());
	});

	function ontab(next: TestsTab) {
		const url = new URL(page.url.href);
		if (next === "runs") url.searchParams.delete("tab");
		else url.searchParams.set("tab", next);
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}
</script>

<svelte:head><title>Tests · {project ? project.name : "All projects"}</title></svelte:head>

<PageShell title="Runs">
	{#snippet bar()}
		<RunsTabs org={slug} {scope} current="tests" range={page.url.searchParams.get("range")} />
	{/snippet}
	<TestsView {tests} {tab} projects={projectKeys} phone={viewport.phone} now={new Date()} {ontab} />
</PageShell>
