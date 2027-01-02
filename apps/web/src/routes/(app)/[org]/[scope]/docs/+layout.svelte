<script lang="ts">
	/*
	 * The Docs app (plan A27, §2.2): its navigation (the places, the docs by folder, Research) in the shell's sidebar, and
	 * the home (`docs`) or one doc (`docs/<doc>`). The layout makes the systems the navigation and the pages share, so
	 * both stay as they are while docs are switched.
	 */
	import { type Snippet, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import DocsSidebar, { type DocsSideGroup, type DocsSidePlace } from "#lib/library/DocsSidebar.svelte";
	import { DocActions } from "#lib/library/doc-actions.svelte.ts";
	import { DocsView } from "#lib/library/docs-view.svelte.ts";
	import { byAgent, docExportUrl, docTree, createDoc, type DocRow, type DocsPlace, DocsState, renameDocIn, setDocsApp, trashDoc } from "#lib/library/docs.svelte.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { ConfirmDialog } from "@yard/shared/ui";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import ShareResearchDialog from "#lib/research/ShareResearchDialog.svelte";
	import { OrgResearchState, ResearchAskState, ResearchLibrary, researchMoved, setResearchApp, ShareFlow } from "#lib/research/research.svelte.ts";
	import { categoryPath, researchHref, type ResearchRow } from "#lib/research/research.ts";
	import { orgRows, researchSide } from "#lib/research/views.ts";
	import type { ResearchSide } from "#lib/research/ResearchSideSection.svelte";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";

	let { children }: { children: Snippet } = $props();

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const docs = new DocsState(() => (project ? [project] : project === null ? scopes.projects : []));
	const view = new DocsView();
	const PLACES: DocsPlace[] = ["all", "recent", "starred", "agents"];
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
			await docs.ready();
			const { id, title } = await createDoc(project.id, { by: auth.user?.name ?? undefined, byId: auth.user?.id ?? undefined });
			docs.add(project.id, id, title, auth.user ? { kind: "person", id: auth.user.id, name: auth.user.name } : null);
			await goto(href(id));
			void docs.load();
		} catch (err) {
			toasts.show(`The doc could not be made: ${errorText(err)}`, "error");
		} finally {
			making = false;
		}
	}

	const canEdit = $derived(!["viewer", "guest"].includes(org.org?.role ?? "viewer"));
	/** Where a doc's project keeps its pages: its own scope, also from All projects. */
	const scopeOfDoc = (doc: DocRow) => scopes.projects.find((p) => p.id === doc.projectId)?.key ?? scope;
	const actions = new DocActions({
		href,
		goto: (to) => void goto(to),
		browse: (to) => void window.open(to, "_blank", "noopener"),
		copy: (to) => copyText(new URL(to, page.url.href).href),
		notify: (text, tone = "default") => void toasts.show(text, tone),
		canEdit: () => canEdit,
		pins: () => shell?.pins ?? null,
		exportHref: (doc) => docExportUrl(doc.projectId, doc.docId, "md"),
		filesHref: (doc) => (doc.bundled ? filesHref(slug, scopeOfDoc(doc), doc.path.split("/").slice(0, -1).join("/")) : null),
		rename: async (doc, title) => {
			docs.retitle(doc.docId, title);
			await renameDocIn(doc.projectId, doc.docId, title).catch((err) => {
				docs.retitle(doc.docId, doc.title);
				throw err;
			});
		},
		trash: async (doc) => {
			await trashDoc(doc.id);
			docs.remove(doc.id);
			toasts.show(`${doc.title} is in the Trash`);
			if (page.params.doc && (page.params.doc === doc.docId || page.params.doc === doc.slug)) await goto(base, { replace: true });
		},
	});

	setDocsApp({
		docs,
		actions,
		view,
		get researchHref() {
			return researchOff ? null : pageHref();
		},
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
	// Whose docs are listed, as a string: read again when that changes, not each time the projects are.
	const listed = $derived(project ? project.id : project === null && scopes.loaded ? scopes.projects.map((p) => p.id).join() : null);
	$effect(() => {
		if (listed !== null) untrack(() => void docs.load());
	});
	$effect(() => (listed ? docs.follow(listed.split(",")) : undefined));
	// Back on the home after a doc: what was written there shows on its card.
	let away = false;
	$effect(() => {
		const home = place !== null;
		if (home && away && untrack(() => docs.loaded)) untrack(() => void docs.load());
		away = !home;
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
	const projectId = $derived(project?.id ?? null);
	const library = new ResearchLibrary(() => project?.id ?? null);
	const orgResearch = new OrgResearchState(() => org.org?.id);
	const share = new ShareFlow();
	/** At All projects the agent works in one of them: the one chosen, else the first. */
	const askIn = $derived(project ? [] : scopes.projects.map((p) => ({ value: p.id, label: p.name })));
	const ask: ResearchAskState = new ResearchAskState(
		() => project?.id ?? ask.project ?? askIn[0]?.value ?? null,
		() => (auth.user ? { id: auth.user.id, name: auth.user.name } : null),
	);
	const keyOf = (id: string) => scopes.projects.find((p) => p.id === id)?.key ?? null;
	const researchDocHref = (r: Pick<ResearchRow, "docId" | "homeProjectId">) => researchHref(r, { org: slug, scope, projectId: project?.id ?? null, keyOf });
	const pageHref = (query = "") => `${base}/research${query}`;

	setResearchApp({
		get library() {
			return project ? library : null;
		},
		org: orgResearch,
		share,
		ask,
		get canAsk() {
			return canEdit && (!!project || askIn.length > 0);
		},
		get askIn() {
			return askIn;
		},
		get project() {
			return project;
		},
		get orgName() {
			return orgName;
		},
		href: researchDocHref,
		pageHref,
		chatHref: (chatId) => `/${slug}/chat/agent/${encodeURIComponent(chatId)}`,
	});

	$effect(() => {
		if (researchOff || !projectId) return;
		untrack(() => void library.load());
	});
	$effect(() => {
		if (researchOff || project !== null || !org.org?.id) return;
		untrack(() => void orgResearch.load());
	});
	const loadResearch = () => void (project ? library.load() : orgResearch.load());
	// What agents research moves on by itself: read again when research is filed or a listed chat changes, at most every
	// second (a working agent's chat changes often).
	const researching = $derived(ask.shown((project ? library.asked : orgResearch.data?.asked) ?? [], projectId));
	$effect(() => {
		if (researchOff || !listed) return;
		let waiting: ReturnType<typeof setTimeout> | undefined;
		const hear = (event: { name: string; payload?: unknown }) => {
			if (waiting || !researchMoved(event, researching)) return;
			waiting = setTimeout(() => {
				waiting = undefined;
				loadResearch();
			}, 1000);
		};
		const offs = listed.split(",").map((id) => hub.subscribe(`ws:${id}`, hear));
		return () => {
			clearTimeout(waiting);
			for (const off of offs) off();
		};
	});

	/** Every research row this scope knows, to find the open doc's. */
	const researchRows = $derived(project ? library.rows : orgRows(orgResearch.data));
	const openResearch = $derived(page.params.doc ? researchRows.find((r) => r.docId === page.params.doc) : undefined);
	const research = $derived.by((): ResearchSide | null => {
		if (researchOff || project === undefined) return null;
		const category = onResearch ? page.url.searchParams.get("category") : null;
		const active = onResearch ? (category ? `cat:${category}` : "library") : openResearch ? `doc:${openResearch.docId}` : null;
		const openCategory = category ?? (openResearch ? categoryPath(openResearch.category) : null);
		return researchSide({ rows: researchRows, pageHref, docHref: researchDocHref, active, openCategory });
	});

	async function saveShare() {
		const detail = await share.save();
		if (!detail) return;
		toasts.show(`Sharing saved for ${detail.title}`);
		loadResearch();
	}

	const shareProjects = $derived(
		scopes.projects
			.filter((p) => p.id !== share.target?.homeProjectId)
			.map((p) => {
				const shared = share.target?.shares.find((s) => s.project.id === p.id);
				return { id: p.id, name: p.name, hue: hueOf(p.colour) ?? 1, note: shared ? `Since ${new Date(shared.addedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : undefined };
			}),
	);

	// ── The navigation: the places that hold something, the docs by folder, and by project at All projects ──
	const live = $derived(docs.rows.filter((r) => !r.archived));
	/** Research is listed under its own row; with the feature off its docs are like any other. */
	const own = $derived([...live].filter((r) => researchOff || !r.research).sort((a, b) => a.title.localeCompare(b.title)));
	const places = $derived.by((): DocsSidePlace[] => {
		const starred = live.filter((r) => actions.starred(r)).length;
		const drafted = live.filter(byAgent).length;
		const at = (key: DocsPlace) => `${base}?place=${key}`;
		return [
			{ key: "all", label: "All docs", icon: "file-text", href: base, count: live.length, active: place === "all" },
			...(starred || place === "starred" ? [{ key: "starred", label: "Starred", icon: "star" as const, href: at("starred"), count: starred, active: place === "starred" }] : []),
			...(drafted || place === "agents" ? [{ key: "agents", label: "Drafted by agents", icon: "bot" as const, href: at("agents"), count: drafted, active: place === "agents" }] : []),
		];
	});
	const openDoc = $derived(page.params.doc ?? null);
	const holdsOpen = (rows: DocRow[]) => !!openDoc && rows.some((r) => r.docId === openDoc || r.slug === openDoc);
	const groupOf = (key: string, label: string, rows: DocRow[], more: Partial<DocsSideGroup> = {}): DocsSideGroup => {
		const tree = docTree(rows);
		return { key, label, docs: tree.docs, folders: tree.folders.map((f) => ({ ...f, open: view.isOpen(`${key}/${f.path}`) })), ...more };
	};
	const groups = $derived.by((): DocsSideGroup[] => {
		if (project) return [groupOf(project.id, "Docs", own)];
		return scopes.projects
			.map((p) => ({ p, rows: own.filter((r) => r.projectId === p.id) }))
			.filter((g) => g.rows.length)
			.map(({ p, rows }) => groupOf(p.id, p.name, rows, { hue: hueOf(p.colour) ?? null, open: view.isOpen(p.id, holdsOpen(rows)) }));
	});
	$effect(() => () => docs.dispose());
	const researchOpen = $derived(view.isOpen("research", onResearch || !!openResearch));
	const startNew = () => void newDoc();
	const cancelRename = () => (actions.renaming = null);

	// The one column of navigation is the shell's. A phone has its places above the home instead.
	pageChrome("docs.nav", () => ({ side: viewport.phone ? null : side }));
</script>

{#snippet side()}
	<DocsSidebar
		inShell
		{places}
		{groups}
		loaded={docs.loaded}
		active={openDoc}
		{href}
		onfold={(key, open) => view.setOpen(key, open)}
		onnew={project && canEdit ? startNew : undefined}
		trashHref={project ? `/${slug}/${scope}/files/~trash` : null}
		{research}
		{researchOpen}
		menu={(doc) => actions.menu(doc)}
		onmenu={(id, doc) => actions.run(id, doc, "side")}
		renaming={actions.renaming?.section === "side" ? actions.renaming.id : null}
		onrename={(doc, title) => void actions.rename(doc, title)}
		oncancelrename={cancelRename}
	/>
{/snippet}

<div class="docs-app" class:phone={viewport.phone} class:open={!!page.params.doc || onResearch} data-docs-app>
	{#if viewport.phone && !page.params.doc && !onResearch}
		<DocsSidebar {places} groups={[]} {href} onfold={(key, open) => view.setOpen(key, open)} {research} {researchOpen} trashHref={project ? `/${slug}/${scope}/files/~trash` : null} />
	{/if}
	{@render children()}
</div>

{#if actions.trashing}
	<ConfirmDialog title="Move to the Trash?" body="“{actions.trashing.title}” leaves the docs. It can be restored from the Trash." confirmLabel="Move to Trash" tone="danger" busy={actions.busy} onconfirm={() => void actions.trash()} oncancel={() => (actions.trashing = null)} />
{/if}


{#if share.open && share.target}
	<ShareResearchDialog flow={share} home={share.target.madeIn?.name ?? `${orgName} research`} {orgName} projects={shareProjects} onsave={() => void saveShare()} oncopylink={() => void navigator.clipboard?.writeText(new URL(researchDocHref(share.target!), page.url.href).href).then(() => toasts.show("Link copied"))} />
{/if}

<style>
	.docs-app {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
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
		grid-template-rows: auto auto;
		overflow: auto;
	}
	.docs-app.phone.open {
		grid-template-rows: minmax(0, 1fr);
		overflow: visible;
	}
	.docs-app.phone > :global([data-docs-sidebar]) {
		border-bottom: 1px solid var(--line);
	}
</style>
