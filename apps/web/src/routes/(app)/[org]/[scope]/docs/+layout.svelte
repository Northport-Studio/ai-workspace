<script lang="ts">
	/*
	 * The Docs app (plan A27, §2.2): the column (New doc, search, the places, the project's docs) beside the list
	 * (`docs`) or one doc (`docs/<doc>`). The layout makes the systems the column and the pages share.
	 */
	import { type Snippet, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import DocsSidebar, { type DocsSideGroup } from "#lib/library/DocsSidebar.svelte";
	import { createDoc, type DocRow, type DocsPlace, DocsState, setDocsApp } from "#lib/library/docs.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import ResearchRequestDialog from "#lib/research/ResearchRequestDialog.svelte";
	import ShareResearchDialog from "#lib/research/ShareResearchDialog.svelte";
	import { OrgResearchState, RequestFlow, ResearchLibrary, setResearchApp, ShareFlow } from "#lib/research/research.svelte.ts";
	import { researchHref, type ResearchRow } from "#lib/research/research.ts";
	import { orgRows, orgSide, projectSide, readQuery, sideActive } from "#lib/research/views.ts";
	import type { ResearchSide } from "#lib/research/ResearchSideSection.svelte";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";

	let { children }: { children: Snippet } = $props();

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const docs = new DocsState(() => (project ? [project] : project === null ? scopes.projects : []));
	const PLACES: DocsPlace[] = ["all", "recent", "agents"];
	/** The research library's pages (`docs/research`, its examples). */
	const onResearch = $derived(!!page.route.id?.includes("/docs/research"));
	const place = $derived.by((): DocsPlace | null => {
		if (page.params.doc || onResearch) return null;
		const asked = page.url.searchParams.get("place") as DocsPlace | null;
		return asked && PLACES.includes(asked) ? asked : "all";
	});

	const base = $derived(`/${slug}/${scope}/docs`);
	const href = (doc: DocRow | string) => `${base}/${encodeURIComponent(typeof doc === "string" ? doc : doc.docId || doc.slug)}`;
	let making = false;
	/** A `?new=1` being handled: the address is forgetting it, then the doc is made. */
	let asked = false;

	async function newDoc() {
		if (!project || making) return;
		making = true;
		try {
			const id = await createDoc(project.id, { by: auth.user?.name ?? undefined, byId: auth.user?.id ?? undefined });
			await goto(href(id));
			void docs.load();
		} catch (err) {
			toasts.show(`The doc could not be made: ${errorText(err)}`, "error");
		} finally {
			making = false;
		}
	}

	setDocsApp({
		docs,
		get project() {
			return project;
		},
		projectOf: (id) => scopes.projects.find((p) => p.id === id) ?? null,
		get newDoc() {
			return project ? () => void newDoc() : null;
		},
		href,
	});

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (project === undefined) return;
		void project?.id;
		void docs.load();
	});
	// New in Files opens `docs?new=1`: make the doc once the project is known. The address forgets `new` first (in
	// place, not as a history step), so going back, or the pane tab that keeps this address, never makes a second one.
	$effect(() => {
		if (!project || page.url.searchParams.get("new") !== "1") return;
		untrack(() => {
			if (asked) return;
			asked = true;
			const url = new URL(page.url.href);
			url.searchParams.delete("new");
			url.searchParams.delete("in");
			void goto(`${url.pathname}${url.search}`, { replace: true, reset: false })
				.then(() => newDoc())
				.finally(() => (asked = false));
		});
	});
	// C (New in this app) makes a doc here.
	$effect(() => (project ? commands.provide("compose", () => void newDoc()) : undefined));

	// ── The research library (wave 17): its systems, shared with the research pages and the doc page ──
	const shell = getShellState();
	const researchOff = $derived(!!shell?.frame.featuresOff.has("research"));
	const orgName = $derived(org.org?.name ?? "");
	const library = new ResearchLibrary(() => project?.id ?? null);
	const orgResearch = new OrgResearchState(() => org.org?.id);
	const share = new ShareFlow();
	// The org view files requests in the org's research library project.
	const request = new RequestFlow(() => project?.id ?? orgResearch.data?.libraryProjectId ?? null);
	const keyOf = (id: string) => scopes.projects.find((p) => p.id === id)?.key ?? null;
	const researchDocHref = (r: Pick<ResearchRow, "docId" | "homeProjectId">) => researchHref(r, { org: slug, scope, projectId: project?.id ?? null, keyOf });
	const pageHref = (query = "") => `${base}/research${query}`;
	const projectHue = (id: string) => hueOf(scopes.projects.find((p) => p.id === id)?.colour) ?? 1;

	setResearchApp({
		get library() {
			return project ? library : null;
		},
		org: orgResearch,
		share,
		request,
		get project() {
			return project;
		},
		get orgName() {
			return orgName;
		},
		href: researchDocHref,
		pageHref,
		projectHue,
	});

	$effect(() => {
		if (researchOff || !project) return;
		void project.id;
		untrack(() => void library.load());
	});
	$effect(() => {
		if (researchOff || project !== null || !org.org?.id) return;
		untrack(() => void orgResearch.load());
	});

	/** Every research row this scope knows, to find the open doc's. */
	const researchRows = $derived(project ? library.rows : orgRows(orgResearch.data));
	const openResearch = $derived(page.params.doc ? researchRows.find((r) => r.docId === page.params.doc) : undefined);
	const research = $derived.by((): ResearchSide | null => {
		if (researchOff || project === undefined) return null;
		const q = onResearch ? readQuery(page.url.searchParams) : null;
		const active = q ? sideActive(q, null) : openResearch ? sideActive(null, openResearch.docId) : null;
		const openCategory = q?.category ?? openResearch?.category.split("/").map((p) => p.trim()).join("/") ?? null;
		const onrequest = () => request.show();
		if (project) return projectSide({ rows: library.rows, counts: library.counts, projectName: project.name, orgName, pageHref, docHref: researchDocHref, active, openCategory, onrequest });
		return orgSide({ data: orgResearch.data, orgName, pageHref, docHref: researchDocHref, active, openCategory, hueOf: (p) => projectHue(p.id), onrequest });
	});

	async function sendRequest() {
		const topic = request.topic.trim();
		const result = await request.send();
		if (!result) return;
		if (result.error) toasts.show(`The research could not be started: ${result.error}`, "error");
		else toasts.show(result.outcome === "queued" ? `Research queued: ${topic}` : `Research started: ${topic}`);
		void (project ? library.load() : orgResearch.load());
	}

	async function saveShare() {
		const detail = await share.save();
		if (!detail) return;
		toasts.show(`Sharing saved for ${detail.title}`);
		void (project ? library.load() : orgResearch.load());
	}

	const shareProjects = $derived(
		scopes.projects
			.filter((p) => p.id !== share.target?.homeProjectId)
			.map((p) => {
				const shared = share.target?.shares.find((s) => s.project.id === p.id);
				return { id: p.id, name: p.name, hue: hueOf(p.colour) ?? 1, note: shared ? `Since ${new Date(shared.addedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : undefined };
			}),
	);

	const groups = $derived.by((): DocsSideGroup[] => {
		const side = (rows: DocRow[]) => rows.map((r) => ({ docId: r.docId || r.slug, title: r.title, href: href(r), folder: r.folder, agent: !!r.madeBy }));
		if (project) return [{ label: `Docs in ${project.name}`, docs: side(docs.shown("all")) }];
		return docs.byProject("all").map((g) => ({ label: g.project.name, docs: side(g.rows) }));
	});
</script>

<div class="docs-app" class:phone={viewport.phone} class:open={!!page.params.doc || onResearch} data-docs-app>
	<DocsSidebar
		{research}
		{place}
		placeHref={(p) => (p === "all" ? base : `${base}?place=${p}`)}
		counts={{ all: docs.count("all"), agents: docs.count("agents") }}
		{groups}
		active={page.params.doc ?? null}
		query={docs.query}
		onquery={(value) => (docs.query = value)}
		searchLabel={project ? `Search docs in ${project.name}` : "Search docs"}
		onnew={project ? () => void newDoc() : undefined}
		trashHref={project ? `/${slug}/${scope}/files/~trash` : null}
	/>
	{@render children()}
</div>

{#if request.open}
	<ResearchRequestDialog flow={request} projectName={project?.name ?? `${orgName} research`} {orgName} onsend={() => void sendRequest()} />
{/if}
{#if share.open && share.target}
	<ShareResearchDialog flow={share} home={share.target.madeIn?.name ?? `${orgName} research`} {orgName} projects={shareProjects} onsave={() => void saveShare()} oncopylink={() => void navigator.clipboard?.writeText(new URL(researchDocHref(share.target!), page.url.href).href).then(() => toasts.show("Link copied"))} />
{/if}

<style>
	.docs-app {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.docs-app > :global(.p-main) {
		grid-area: auto;
		min-height: 0;
	}
	/* A phone has room for one column: an open doc has the screen (Back returns to the list); the list has the column
	   above it, its places and docs, and the two scroll as one. */
	.docs-app.phone {
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto auto;
		overflow: auto;
	}
	.docs-app.phone.open {
		grid-template-rows: minmax(0, 1fr);
		overflow: visible;
	}
	.docs-app.phone.open > :global([data-docs-sidebar]) {
		display: none;
	}
	.docs-app.phone:not(.open) > :global([data-docs-sidebar]) {
		overflow: visible;
		border-right: 0;
		border-bottom: 1px solid var(--line);
	}
</style>
