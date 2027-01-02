<script lang="ts">
	/* The Docs home (plan A27): the docs of the scope in the place picked (All, Starred, Recent, Drafted by agents), as cards or a list. */
	import { page } from "$app/state";
	import { Breadcrumbs, Button, PageShell, SearchField, Segmented } from "@yard/shared/ui";
	import DocsHome from "#lib/library/DocsHome.svelte";
	import { homeSections, type DocsSection } from "#lib/library/docs-home.ts";
	import { type DocRow, type DocsPlace, getDocsApp } from "#lib/library/docs.svelte.ts";
	import { shortAgo } from "#lib/items/format.ts";
	import { getShareHost } from "#lib/share/share.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const app = getDocsApp();
	const share = getShareHost();
	const TITLES: Record<DocsPlace, string> = { all: "Docs", recent: "Recent", starred: "Starred", agents: "Drafted by agents" };
	const place = $derived.by((): DocsPlace => {
		const asked = page.url.searchParams.get("place");
		return asked && asked in TITLES ? (asked as DocsPlace) : "all";
	});
	const where = $derived(app.project ? app.project.name : "All projects");
	const base = $derived(`/${page.params.org}/${page.params.scope}`);

	const sections = $derived(
		homeSections({
			rows: app.docs.rows,
			place,
			query: app.docs.query,
			starred: (doc) => app.actions.starred(doc),
			research: app.researchHref !== null,
			projects: app.project ? null : app.docs.projects(),
		}),
	);

	function moreHref(section: DocsSection): string | null {
		if (section.key === "research") return app.researchHref;
		const key = section.projectId ? app.projectOf(section.projectId)?.key : null;
		if (key) return `/${page.params.org}/${key}/docs`;
		return section.key === "starred" && place !== "starred" ? `${base}/docs?place=starred` : null;
	}
	const EMPTY: Partial<Record<DocsPlace, { title: string; text: string }>> = {
		starred: { title: "No starred docs", text: "Right-click a doc and choose Star to keep it here and in the sidebar." },
		agents: { title: "Nothing drafted by agents yet", text: "Specs, plans and notes your agents write while they work on items are kept here." },
	};
	const renaming = $derived(app.actions.renaming);
	const updated = (doc: DocRow) => (doc.updatedAt ? shortAgo(doc.updatedAt) : "");

	// Share in the top bar tells who can open the project's docs.
	$effect(() => {
		const project = app.project;
		if (!share || !project) return;
		return share.provide({ noun: "project", title: project.name, projectId: project.id, projectName: project.name, href: page.url.href, membersHref: `/${page.params.org}/${page.params.scope}/settings/members` });
	});
</script>

<svelte:head><title>{TITLES[place]} · {where}</title></svelte:head>

<PageShell>
	{#snippet lead()}<Breadcrumbs items={place === "all" ? [{ label: "Docs" }] : [{ label: "Docs", href: `${base}/docs` }, { label: TITLES[place] }]} label="Location" />{/snippet}
	{#snippet actions()}
		{#if app.docs.rows.length}
			{#if !viewport.phone}<div class="find"><SearchField value={app.docs.query} onchange={(value) => (app.docs.query = value)} placeholder="Filter docs" /></div>{/if}
			<Segmented size="sm" role="radio" compact label="Show docs as" value={app.view.layout} onchange={(value) => (app.view.layout = value === "list" ? "list" : "grid")} items={[{ value: "grid", label: "Cards", icon: "layout-grid" }, { value: "list", label: "List", icon: "list" }]} data-docs-layout={app.view.layout} />
		{/if}
		{#if app.newDoc}<Button variant="primary" size={viewport.phone ? "md" : "sm"} icon="square-pen" onclick={app.newDoc}>New doc</Button>{/if}
	{/snippet}
	<DocsHome
		{sections}
		layout={app.view.layout}
		loaded={app.docs.loaded}
		error={app.docs.error}
		onretry={() => void app.docs.load()}
		where={app.project ? app.project.name : "any project"}
		query={app.docs.query}
		empty={EMPTY[place]}
		onnew={app.newDoc ?? undefined}
		href={(doc) => app.href(doc)}
		{moreHref}
		{updated}
		starred={(doc) => app.actions.starred(doc)}
		projectOf={app.project ? undefined : (doc) => app.projectOf(doc.projectId)?.name}
		menu={(doc) => app.actions.menu(doc)}
		onmenu={(id, doc, section) => app.actions.run(id, doc, section)}
		{renaming}
		onrename={(doc, title) => void app.actions.rename(doc, title)}
		oncancelrename={() => (app.actions.renaming = null)}
	/>
</PageShell>

<style>
	.find {
		width: 180px;
	}
</style>
