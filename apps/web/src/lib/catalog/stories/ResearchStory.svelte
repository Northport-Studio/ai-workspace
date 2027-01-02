<script lang="ts">
	import { Breadcrumbs, Button, PageShell } from "@yard/shared/ui";
	import type { DocRow } from "#lib/library/docs.svelte.ts";
	import DocsSidebar from "#lib/library/DocsSidebar.svelte";
	import ResearchAside from "#lib/research/ResearchAside.svelte";
	import ResearchHome from "#lib/research/ResearchHome.svelte";
	import ResearchReader from "#lib/research/ResearchReader.svelte";
	import ShareResearchDialog from "#lib/research/ShareResearchDialog.svelte";
	import { ShareFlow } from "#lib/research/research.svelte.ts";
	import { shownRows, type ResearchRow } from "#lib/research/research.ts";
	import { asideView, askedViews, bylineOf, neighbours, researchGroups, researchSide } from "#lib/research/views.ts";
	import { ASKED, DETAIL, LTN, NAMES, NOW, ROWS, STILL_IO } from "../research-demo.ts";

	/* Fixtures for the research library (wave 17): Lantern's Research page, a research doc with its Research tab, the Share research dialog and the phone page. */
	let { screen = "home", empty = false, failed = false }: { screen?: "home" | "doc" | "share" | "phone"; empty?: boolean; failed?: boolean } = $props();

	const noop = () => {};
	const rows = $derived(empty ? [] : ROWS);
	const viewer = { projectId: LTN.id, orgName: "Northport" };
	const href = (r: Pick<ResearchRow, "docId">) => `#${r.docId}`;
	const nameOf = (id: string | null) => (id ? (NAMES[id] ?? null) : null);
	let topic = $state(""); // ui-state: the ask box's text in the story
	let query = $state(""); // ui-state: the search's text in the story

	const reading = $derived(screen === "doc" || screen === "share");
	const docSide = ["Game design doc", "Renderer decision record", "Art bible"].map((title, i): DocRow => ({ id: `d${i}`, docId: `d${i}`, title, slug: `d${i}`, folder: "", path: "", projectId: LTN.id, updatedAt: "", madeBy: null, author: null, excerpt: null, research: false, broken: false, bundled: true, archived: false, movedTo: null }));
	const research = $derived(researchSide({ rows, pageHref: (q) => `#research${q}`, docHref: href, active: reading ? `doc:${DETAIL.docId}` : "library", openCategory: reading ? "Rendering pipeline" : null }));
	const near = neighbours(DETAIL, href);

	const share = new ShareFlow(STILL_IO);
	$effect(() => {
		if (screen === "share") share.show(DETAIL);
	});
</script>

{#snippet home()}
	<PageShell>
		{#snippet lead()}<Breadcrumbs items={[{ label: "Docs", href: "#" }, { label: "Research" }]} label="Location" />{/snippet}
		<ResearchHome
			ask={{ topic: failed && !topic ? "Order-independent transparency" : topic, sending: false, error: failed ? "No agent is signed in. Sign one in under Account › Agents." : null }}
			ontopic={(t) => (topic = t)}
			onask={noop}
			asked={empty || failed ? [] : askedViews(ASKED, { meId: "usr_alex", href: (id) => `#${id}` })}
			groups={researchGroups(shownRows(rows, { q: query }), { viewer, href, now: NOW })}
			total={rows.length}
			{query}
			onquery={(q) => (query = q)}
			loaded
		/>
	</PageShell>
{/snippet}

{#if screen === "phone"}
	<div class="phone">{@render home()}</div>
{:else}
	<div class="app">
		<DocsSidebar places={[{ key: "all", label: "All docs", icon: "file-text", href: "#", count: 41, active: false }]} groups={[{ key: "lantern", label: "Docs", folders: [], docs: docSide }]} href={() => "#"} onfold={noop} {research} researchOpen onnew={noop} />
		{#if reading}
			<div class="doc">
				<PageShell>
					{#snippet lead()}<Breadcrumbs items={[{ label: "Research", href: "#" }, { label: "Rendering pipeline", href: "#" }, { label: DETAIL.title }]} label="Location" />{/snippet}
					{#snippet actions()}
						<Button size="sm" variant="ghost" icon="pencil">Edit</Button>
						<Button size="sm" icon="refresh-cw">Refresh research</Button>
						<Button size="sm" variant="primary" icon="play">Start work</Button>
					{/snippet}
					<div class="read">
						<ResearchReader title={DETAIL.title} category={DETAIL.category} byline={bylineOf(DETAIL, nameOf, NOW)} summary={DETAIL.summary} markdown={DETAIL.markdown} sources={DETAIL.sources} linked={near.linked} near={near.near} categoryHref="#" />
					</div>
				</PageShell>
				<aside class="aside">
					<ResearchAside view={asideView(DETAIL, { orgName: "Northport", nameOf, exampleHref: (id) => `#${id}`, now: NOW })} onshare={noop} />
				</aside>
			</div>
		{:else}
			{@render home()}
		{/if}
	</div>
	{#if screen === "share" && share.open}
		<ShareResearchDialog flow={share} home="Lantern" orgName="Northport" projects={[{ id: "prj_drw", name: "Driftwood", hue: 1, note: "DRF-31 already links it" }, { id: "prj_tdp", name: "Tidepool", hue: 8 }, { id: "prj_hrb", name: "Harbour tools", hue: 5, note: "new" }]} onsave={noop} oncopylink={noop} />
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
		overflow: hidden;
	}
</style>
