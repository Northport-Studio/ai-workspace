<script lang="ts">
	/*
	 * The research library (wave 17): a project's (its own research, what other projects shared with it, the org's),
	 * or in the `all` scope the org's (made at org level, shared by projects, each project's part). Filters live in
	 * the address (`?layer`, `?category`, `?via`, `?stale`, `?view=category`, the org's `?project`). A phone gets the
	 * library as one page (the place under More). The Docs layout makes the systems; this page works out the views.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Breadcrumbs, Button, PageShell, Segmented } from "@yard/shared/ui";
	import FeatureOff from "#lib/features/FeatureOff.svelte";
	import OrgResearchView, { type OrgProjectCard } from "#lib/research/OrgResearchView.svelte";
	import ResearchLibraryView from "#lib/research/ResearchLibraryView.svelte";
	import ResearchPhone from "#lib/research/ResearchPhone.svelte";
	import { getResearchApp } from "#lib/research/research.svelte.ts";
	import { shownRows, type ResearchRow, type ScopeMode, type Viewer } from "#lib/research/research.ts";
	import { filterChips, libraryGroups, libraryStats, orgRows, readQuery, rowView, withQuery } from "#lib/research/views.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const app = getResearchApp()!;
	const shell = getShellState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const off = $derived(!!shell?.frame.featuresOff.has("research"));
	const settingsHref = $derived(scope === "all" ? `/${slug}/settings/features` : `/${slug}/${scope}/settings/features`);
	const q = $derived(readQuery(page.url.searchParams));
	const projectFilter = $derived(page.url.searchParams.get("project"));
	const library = $derived(app.library);
	const project = $derived(app.project);
	const orgData = $derived(app.org.data);
	const now = Date.now();

	const viewer = $derived<Viewer>({ projectId: project?.id ?? null, projectName: project?.name ?? "", orgName: app.orgName });
	const all = $derived<ResearchRow[]>(library ? library.shown : orgRows(orgData));
	const rows = $derived(
		shownRows(all, { layer: q.layer, category: q.category, via: q.via, stale: q.stale }).filter(
			(r) => !projectFilter || r.homeProjectId === projectFilter || !!r.sharedWith?.some((s) => s.project.id === projectFilter),
		),
	);
	const counts = $derived(library ? library.counts : (orgData?.counts ?? null));
	const loaded = $derived(library ? library.loaded : app.org.loaded);
	const error = $derived(library ? library.error : app.org.error);
	const filtered = $derived(!!(q.layer || q.category || q.via || q.stale || projectFilter));
	const href = (query: string) => app.pageHref(query);
	const filters = $derived(filterChips(all, counts, q.category, (category) => href(withQuery(q, { category }))));

	const hue = (id: string) => app.projectHue(id);
	const views = $derived(rows.map((r) => rowView(r, { viewer, href: app.href, now, hueOf: (p) => hue(p.id) })));
	const groups = $derived(libraryGroups(views, q.view, project?.name ?? app.orgName));
	const stale = $derived(all.filter((r) => r.stale && !r.refreshing && r.canEdit !== false));

	const MODES = $derived([
		{ value: "withShared", label: `${project?.name ?? ""} + shared` },
		{ value: "mine", label: `Only ${project?.name ?? ""}` },
		{ value: "all", label: `All ${app.orgName}` },
	]);

	const title = $derived(project ? "Research library" : `${app.orgName} research`);
	const where = $derived(project ? project.name : "All projects");

	// The org's view: a card per project, the week's shares, every doc with who uses it.
	const cards = $derived.by((): OrgProjectCard[] => {
		const ps = orgData?.projects ?? [];
		const most = Math.max(1, ...ps.map((p) => p.uses));
		return ps.map((p) => ({ id: p.project.id, name: p.project.name, key: p.project.key, hue: hue(p.project.id), uses: p.uses, made: p.made, shared: p.shared, share: p.uses / most, href: href(`?project=${encodeURIComponent(p.project.id)}`) }));
	});
	const WEEK = 7 * 86_400_000;
	const week = $derived(
		filtered
			? []
			: views
					.filter((v) => now - Date.parse(v.row.updatedAt) < WEEK)
					.sort((a, b) => b.row.updatedAt.localeCompare(a.row.updatedAt))
					.slice(0, 3)
					.map((v) => ({ ...v, from: v.row.madeIn ? `From ${v.row.madeIn.name}` : undefined })),
	);
	const orgStats = $derived([
		{ n: counts?.total ?? all.length, label: (counts?.total ?? all.length) === 1 ? "doc" : "docs" },
		{ n: orgData?.org.length ?? 0, label: `made in ${app.orgName}` },
		{ n: orgData?.shared.length ?? 0, label: "shared by projects" },
		{ n: orgData?.projects.filter((p) => p.uses > 0).length ?? 0, label: "projects use it" },
		{ n: counts?.stale ?? 0, label: "need a refresh" },
	]);

	const phoneLine = $derived(
		/* The phone line keeps docs, what is shared in and what needs a refresh (the prototype's round 2). */
		libraryStats(all, counts, project?.name ?? app.orgName)
			.filter((s, i) => i === 0 || s.label.startsWith("shared with") || s.label.startsWith("need"))
			.map((s) => `${s.n} ${s.label}`)
			.join(" · "),
	);

	function setView(view: string) {
		void goto(href(withQuery(q, { view: view === "category" ? "category" : null })), { replace: true, reset: false });
	}

	async function refreshStale() {
		if (!library || !stale.length) return;
		const { started, failed } = await library.refresh(stale);
		if (failed) toasts.show(`Some research could not be refreshed: ${failed}`, "error");
		else toasts.show(started === 1 ? "An agent is refreshing 1 doc" : `Agents are refreshing ${started} docs`);
	}

	const request = () => app.request.show();
</script>

<svelte:head><title>Research · {where}</title></svelte:head>

{#if off}
	<PageShell title="Research"><FeatureOff feature="research" {settingsHref} icon="library" /></PageShell>
{:else if viewport.phone}
	<PageShell>
		{#snippet lead()}<Breadcrumbs items={[{ label: "Docs", href: `/${slug}/${scope}/docs` }, { label: "Research" }]} label="Location" />{/snippet}
		<ResearchPhone {title} line={phoneLine} {filters} groups={libraryGroups(views, "layer", project?.name ?? app.orgName)} {loaded} {error} onrequest={request} />
	</PageShell>
{:else}
	<PageShell>
		{#snippet lead()}
			<Breadcrumbs items={[{ label: where, href: `/${slug}/${scope}` }, { label: "Docs", href: `/${slug}/${scope}/docs` }, { label: "Research" }]} label="Location" />
		{/snippet}
		{#snippet actions()}
			{#if library}
				<Segmented size="sm" role="tabs" label="Group by" value={q.view} onchange={setView} items={[{ value: "layer", label: "By layer", icon: "layers" }, { value: "category", label: "By category", icon: "list-tree" }]} />
				{#if stale.length}<Button size="sm" icon="refresh-cw" onclick={() => void refreshStale()} data-refresh-stale>Refresh {stale.length} stale</Button>{/if}
			{/if}
			<Button variant="primary" size="sm" icon="telescope" onclick={request} data-research-request>Research a topic</Button>
		{/snippet}
		{#if library}
			<ResearchLibraryView
				{title}
				stats={libraryStats(all, counts, project?.name ?? "")}
				{filters}
				modes={MODES}
				mode={library.mode}
				onmode={(mode) => library.setMode(mode as ScopeMode)}
				{groups}
				{loaded}
				{error}
				{filtered}
				onrequest={request}
			/>
		{:else}
			<OrgResearchView
				{title}
				stats={orgStats}
				projects={cards}
				{filters}
				{week}
				weekTotal={orgData?.sharedThisWeek ?? 0}
				rows={views}
				{loaded}
				{error}
				onseeweek={() => void goto(href("?via=shared"))}
				onrequest={request}
			/>
		{/if}
	</PageShell>
{/if}
