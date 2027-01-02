<script lang="ts">
	import { Breadcrumbs, Button, PageShell, Segmented } from "@yard/shared/ui";
	import type { DocRow } from "#lib/library/docs.svelte.ts";
	import DocsSidebar from "#lib/library/DocsSidebar.svelte";
	import OrgResearchView, { type OrgProjectCard } from "#lib/research/OrgResearchView.svelte";
	import ResearchAside from "#lib/research/ResearchAside.svelte";
	import ResearchLibraryView from "#lib/research/ResearchLibraryView.svelte";
	import ResearchPhone from "#lib/research/ResearchPhone.svelte";
	import ResearchReader from "#lib/research/ResearchReader.svelte";
	import ResearchRequestDialog from "#lib/research/ResearchRequestDialog.svelte";
	import ShareResearchDialog from "#lib/research/ShareResearchDialog.svelte";
	import { RequestFlow, ShareFlow } from "#lib/research/research.svelte.ts";
	import type { ReadDepth, ResearchRow } from "#lib/research/research.ts";
	import { asideView, bylineOf, filterChips, libraryGroups, libraryStats, orgRows, orgSide, projectSide, rowView } from "#lib/research/views.ts";
	import { COUNTS, DETAIL, HUES, LTN, NAMES, NOW, ORG, ROWS, STILL_IO } from "../research-demo.ts";

	/* Fixtures for the research library (wave 17): Lantern's library, a research doc with its Research tab, the Share research and Research a topic dialogs, Northport's research and the phone page. */
	let { screen = "home", empty = false }: { screen?: "home" | "doc" | "share" | "request" | "org" | "phone"; empty?: boolean } = $props();

	const noop = () => {};
	const rows = $derived(empty ? [] : ROWS);
	const counts = $derived(empty ? null : COUNTS);
	const viewer = { projectId: LTN.id, projectName: "Lantern", orgName: "Northport" };
	const href = (r: Pick<ResearchRow, "docId">) => `#${r.docId}`;
	const page = (q: string) => `#research${q}`;
	const views = $derived(rows.map((r) => rowView(r, { viewer, href, now: NOW, hueOf: (p) => HUES[p.id] ?? 1 })));
	const filters = $derived(filterChips(rows, counts, null, (c) => page(c ? `?category=${c}` : "")));
	const MODES = [
		{ value: "withShared", label: "Lantern + shared" },
		{ value: "mine", label: "Only Lantern" },
		{ value: "all", label: "All Northport" },
	];
	const nameOf = (id: string | null) => (id ? (NAMES[id] ?? null) : null);

	const docSide = ["Game design doc", "Renderer decision record", "Art bible"].map((title, i): DocRow => ({ id: `d${i}`, docId: `d${i}`, title, slug: `d${i}`, folder: "", path: "", projectId: LTN.id, updatedAt: "", madeBy: null, author: null, excerpt: null, research: false, broken: false, bundled: true, archived: false, movedTo: null }));
	const projectResearch = $derived(
		projectSide({ rows, counts, projectName: "Lantern", orgName: "Northport", pageHref: page, docHref: href, active: screen === "doc" || screen === "share" ? `doc:${DETAIL.docId}` : "library", openCategory: screen === "doc" || screen === "share" ? "Rendering pipeline" : null, onrequest: noop }),
	);
	const orgView = orgSide({ data: ORG, orgName: "Northport", pageHref: page, docHref: href, active: "library", openCategory: null, hueOf: (p) => HUES[p.id] ?? 1, onrequest: noop });

	let depth = $state<ReadDepth>("details"); // ui-state: the reader's depth in the story

	const share = new ShareFlow(STILL_IO);
	const request = new RequestFlow(() => LTN.id, STILL_IO);
	$effect(() => {
		if (screen === "share") share.show(DETAIL);
		if (screen === "request") {
			request.show("Order-independent transparency for lanterns", "Rendering pipeline / Transparency");
			request.purpose = "Lantern's glass and paper lanterns sort badly at night. Compare OIT methods we could ship on mobile.";
		}
	});

	const orgViews = orgRows(ORG).map((r) => rowView(r, { viewer: { projectId: null, projectName: "", orgName: "Northport" }, href, now: NOW, hueOf: (p) => HUES[p.id] ?? 1 }));
	const week = orgViews.filter((v) => v.row.via === "shared").slice(0, 2).map((v) => ({ ...v, from: v.row.madeIn ? `From ${v.row.madeIn.name}` : undefined }));
	const cards: OrgProjectCard[] = ORG.projects.map((p) => ({ id: p.project.id, name: p.project.name, key: p.project.key, hue: HUES[p.project.id] ?? 1, uses: p.uses, made: p.made, shared: p.shared, share: p.uses / 25, href: `#${p.project.id}` }));
</script>

{#snippet side(research: typeof projectResearch, org = false)}
	<DocsSidebar places={[{ key: "all", label: "All docs", icon: "file-text", href: "#", count: 41, active: false }]} groups={org ? [] : [{ key: "lantern", label: "Docs", folders: [], docs: docSide }]} href={() => "#"} onfold={noop} {research} researchOpen onnew={noop} />
{/snippet}

{#snippet library()}
	<PageShell>
		{#snippet lead()}<Breadcrumbs items={[{ label: "Lantern", href: "#" }, { label: "Docs", href: "#" }, { label: "Research" }]} label="Location" />{/snippet}
		{#snippet actions()}
			<Segmented size="sm" role="tabs" label="Group by" value="layer" onchange={noop} items={[{ value: "layer", label: "By layer", icon: "layers" }, { value: "category", label: "By category", icon: "list-tree" }]} />
			{#if !empty}<Button size="sm" icon="refresh-cw">Refresh 3 stale</Button>{/if}
			<Button variant="primary" size="sm" icon="telescope">Research a topic</Button>
		{/snippet}
		<ResearchLibraryView title="Research library" fold={2} stats={libraryStats(rows, counts, "Lantern")} {filters} modes={MODES} mode="withShared" onmode={noop} groups={libraryGroups(views, "layer", "Lantern")} loaded onrequest={noop} />
	</PageShell>
{/snippet}

{#if screen === "phone"}
	<div class="phone">
		<PageShell>
			{#snippet lead()}<Breadcrumbs items={[{ label: "Docs", href: "#" }, { label: "Research" }]} label="Location" />{/snippet}
			<ResearchPhone title="Research library" line="38 docs · 11 shared with Lantern · 3 need a refresh" {filters} groups={libraryGroups(views, "layer", "Lantern")} loaded onrequest={noop} />
		</PageShell>
	</div>
{:else}
	<div class="app">
		{#if screen === "org"}
			{@render side(orgView, true)}
			<PageShell>
				{#snippet lead()}<Breadcrumbs items={[{ label: "Northport", href: "#" }, { label: "Docs", href: "#" }, { label: "Research" }]} label="Location" />{/snippet}
				{#snippet actions()}<Button variant="primary" size="sm" icon="telescope">Research a topic</Button>{/snippet}
				<OrgResearchView
					title="Northport research"
					stats={[{ n: 54, label: "docs" }, { n: 14, label: "made in Northport" }, { n: 40, label: "shared by projects" }, { n: 3, label: "projects use it" }, { n: 4, label: "need a refresh" }]}
					projects={cards}
					filters={filterChips(orgRows(ORG), ORG.counts, null, () => "#")}
					{week}
					weekTotal={6}
					rows={orgViews}
					loaded
					onseeweek={noop}
					onrequest={noop}
				/>
			</PageShell>
		{:else if screen === "doc" || screen === "share"}
			{@render side(projectResearch)}
			<div class="doc">
				<PageShell>
					{#snippet lead()}<Breadcrumbs items={[{ label: "Research", href: "#" }, { label: "Rendering pipeline", href: "#" }, { label: DETAIL.title }]} label="Location" />{/snippet}
					{#snippet actions()}
						<Button size="sm" variant="ghost" icon="pencil">Edit</Button>
						<Button size="sm" icon="refresh-cw">Refresh research</Button>
						<Button size="sm" variant="primary" icon="play">Start work</Button>
					{/snippet}
					<div class="read">
						<ResearchReader title={DETAIL.title} layer={DETAIL.layer} category={DETAIL.category} byline={bylineOf(DETAIL, nameOf, NOW)} summary={DETAIL.summary} markdown={DETAIL.markdown} sources={DETAIL.sources} {depth} ondepth={(d) => (depth = d)} categoryHref="#" />
					</div>
				</PageShell>
				<aside class="aside">
					<ResearchAside view={asideView(DETAIL, { orgName: "Northport", nameOf, exampleHref: (id) => `#${id}`, researchHref: (id) => `#${id}`, now: NOW })} onshare={noop} />
				</aside>
			</div>
		{:else}
			{@render side(projectResearch)}
			{@render library()}
		{/if}
	</div>
	{#if screen === "share" && share.open}
		<ShareResearchDialog flow={share} home="Lantern" orgName="Northport" projects={[{ id: "prj_drw", name: "Driftwood", hue: 1, note: "DRF-31 already links it" }, { id: "prj_tdp", name: "Tidepool", hue: 8 }, { id: "prj_hrb", name: "Harbour tools", hue: 5, note: "new" }]} onsave={noop} oncopylink={noop} />
	{/if}
	{#if screen === "request" && request.open}
		<ResearchRequestDialog flow={request} projectName="Lantern" orgName="Northport" repoNote="lantern-engine" runsWith="Runs with Claude · Team Max" onsend={noop} />
	{/if}
{/if}

<style>
	.app {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		width: 100%;
		height: 900px;
		min-height: 0;
		background: var(--panel);
	}
	.app > :global(.p-main),
	.doc > :global(.p-main) {
		grid-area: auto;
		min-height: 0;
	}
	.doc {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		min-height: 0;
	}
	.read {
		overflow: auto;
		min-height: 0;
		height: 100%;
		padding: var(--s5) var(--s6) 80px;
	}
	.aside {
		border-left: 1px solid var(--line);
		overflow: auto;
		min-height: 0;
	}
	.phone {
		width: 100%;
		max-width: 390px;
		height: 844px;
		display: flex;
		flex-direction: column;
		position: relative;
		overflow: hidden;
		/* Anchors the fixed Research a topic button to the phone frame instead of the catalog box. */
		transform: translateZ(0);
	}
</style>
