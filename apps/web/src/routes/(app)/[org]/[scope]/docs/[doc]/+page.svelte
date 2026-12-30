<script lang="ts">
	/*
	 * One doc (plan A27, A1): the object page's head over the doc's live document (`liveDoc`, `ydoc:<ws>:<doc>`) in the
	 * rich editor, or its bundle's files in Raw (⌥R). `docs/<doc>` names it by its id (`doc_…`) or its bundle's slug.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Spinner, SplitButton } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { personColor } from "#lib/editor/caret.ts";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { shortAgo } from "#lib/items/format.ts";
	import { findDoc, getDocsApp, isDocId, renameDocIn } from "#lib/library/docs.svelte.ts";
	import { LiveDocState } from "#lib/library/live-doc.svelte.ts";
	import { DOC_START_ITEMS, startFromDoc } from "#lib/library/make-prototype.svelte.ts";
	import { DocWork } from "#lib/library/start-from-selection.svelte.ts";
	import ObjectPage from "#lib/objects/ObjectPage.svelte";
	import { objectCrumbs, type ObjectMenuId } from "#lib/objects/object-page.svelte.ts";
	import { httpRawIO } from "#lib/objects/raw-api.ts";
	import { RawEditState } from "#lib/objects/raw.svelte.ts";
	import { liveDoc } from "#lib/realtime/live.ts";
	import { getShareHost } from "#lib/share/share.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const app = getDocsApp();
	const share = getShareHost();
	const panel = getPanelState();
	const LoadedEditor = $derived(richEditor());
	const org = getOrgState();
	const canEdit = $derived(!["viewer", "guest"].includes(org.org?.role ?? "viewer"));

	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const key = $derived(page.params.doc ?? "");
	const row = $derived(findDoc(app.docs.rows, key));
	/** The doc's id: from its row, or the link itself when it names one (a doc just made is not listed yet). */
	const docId = $derived(row?.docId || (isDocId(key) ? key : ""));
	const project = $derived(row ? app.projectOf(row.projectId) : app.project);

	const live = new LiveDocState(liveDoc);
	const raw = new RawEditState(httpRawIO, () => "doc");

	let titleInput = $state<HTMLInputElement | null>(null); // ui-state: the title field, focused by Rename

	const title = $derived(live.title || row?.title || "Untitled");
	const user = $derived({ name: auth.user?.name ?? "Someone", color: personColor(auth.user?.id ?? "me") });

	/** A32: Start work (a plan and items), Make a prototype, and Create issue on a selection. */
	const work = new DocWork(() => ({ project: project?.id ?? null, doc: docId || null, title }), {
		notify: (text, tone = "default", action) => toasts.show(text, tone, action),
		open: (itemKey) => void goto(`/${slug}/${scope}/items/${itemKey}`),
	});
	const selectionActions = $derived(canEdit && project && docId ? work.selectionActions() : null);

	$effect(() => {
		const id = project?.id;
		if (!id || !docId) return;
		return live.use(id, docId);
	});
	/** Its bundle, when it has one (layout v2): Raw view, "Kept in", Show in Files. */
	const bundle = $derived(row?.bundled ? row : null);
	$effect(() => raw.setObject(bundle?.id ?? null));
	$effect(() => raw.provide(commands));
	$effect(() => commands.provide("rename", () => titleInput?.focus()));
	$effect(() => {
		if (!share || !project) return;
		return share.provide({ noun: "doc", title, projectId: project.id, projectName: project.name, docId, membersHref: `/${slug}/${scope}/settings/members` });
	});
	$effect(() => {
		if (!panel || !row) return;
		return panel.setObject({ id: row.id, kind: "doc", title, href: page.url.pathname, props: row.path ? [{ key: "Kept in", value: row.path }] : [], comments: true });
	});

	const crumbs = $derived(
		objectCrumbs({
			project: project ? { name: project.name, href: `/${slug}/${scope}` } : null,
			app: { label: "Docs", href: `/${slug}/${scope}/docs` },
			title,
			storage: page.url.searchParams.get("from") === "files" && bundle ? { path: bundle.path, filesHref: (dir) => `/${slug}/${scope}/files/${dir}` } : null,
		}),
	);
	const saveTip = $derived(bundle ? `Kept in ${bundle.path}` : undefined);
	const bundleName = $derived(bundle?.path.split("/").pop() ?? "");

	async function rename(next: string) {
		const name = next.trim();
		if (!project || !docId || !name || name === title) return;
		try {
			await renameDocIn(project.id, docId, name);
			void app.docs.load();
		} catch (err) {
			toasts.show(`The doc could not be renamed: ${errorText(err)}`, "error");
		}
	}

	function onmenu(id: ObjectMenuId) {
		if (id === "rename") titleInput?.focus();
		else if (id === "share") void share?.toggle(document.querySelector<HTMLElement>('[data-shell="share"]'));
		else if (id === "files") void goto(`/${slug}/${scope}/files/${bundle ? bundle.path.split("/").slice(0, -1).join("/") : ".yard/docs"}`);
		else if (id === "raw") void raw.toggle();
	}
</script>

<svelte:head><title>{title} · Docs</title></svelte:head>

<ObjectPage
	{crumbs}
	raw={bundle ? raw : null}
	{bundleName}
	viewAs="a doc"
	save={live.live ? live.save : null}
	{saveTip}
	people={live.people}
	menu={["rename", "share", "files", "raw"]}
	menuLabel="Doc settings"
	{onmenu}
>
	{#snippet actions()}
		{#if canEdit && project && docId}
			<span class="start" title="Turn this doc into a plan and items" data-doc-start-work>
				<SplitButton label="Start work" icon="play" variant="primary" size="sm" items={DOC_START_ITEMS} menuLabel="More ways to start" loading={work.busy === "plan" || work.busy === "prototype"} onclick={() => void work.start("plan")} onselect={(id) => void startFromDoc(work, id)} />
			</span>
		{/if}
	{/snippet}
	<div class="scroll" data-doc-page={docId}>
		{#if !app.docs.loaded && !docId}
			<div class="wait"><Spinner size={18} /></div>
		{:else if !docId || !project}
			<div class="p-empty"><div class="p-empty-title">No such doc</div><div class="p-empty-text">It may have been moved to the Trash, or its link changed.</div></div>
		{:else}
			<article class="p-doc">
				<input bind:this={titleInput} class="title" value={title} aria-label="Title" placeholder="Untitled" onchange={(e) => void rename(e.currentTarget.value)} onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
				<div class="p-doc-meta">
					{#if row?.updatedAt}{@const ago = shortAgo(row.updatedAt)}<span>{row.bundled ? "Updated" : "Made"} {ago === "now" ? "just now" : `${ago} ago`}</span>{/if}
					{#if row?.madeBy}<span class="p-chip" data-type="issue"><span class="p-chip-id">{row.madeBy}</span></span>{/if}
				</div>
				{#if live.problem}
					<Banner tone="red">{live.problem}</Banner>
				{:else if live.live?.page && LoadedEditor}
					{#key live.live}
						<LoadedEditor fragment={live.live.page} provider={live.live.provider} {user} editable={live.sync === "synced"} placeholder="Type / for blocks and embeds" label="Doc" {selectionActions} />
					{/key}
				{:else}
					<div class="wait"><Spinner size={18} /></div>
				{/if}
			</article>
		{/if}
	</div>
</ObjectPage>

<style>
	.scroll {
		height: 100%;
		overflow: auto;
		padding: var(--s6) var(--s5);
	}
	.p-doc {
		margin: 0 auto;
	}
	/* The title, as Pane's `.p-doc h1`, typed in place. */
	.title {
		all: unset;
		display: block;
		width: 100%;
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: 1.2;
		margin: 0 0 6px;
	}
	.title::placeholder {
		color: var(--text-3);
	}
	.wait {
		display: grid;
		place-items: center;
		padding: var(--s6);
	}
</style>
