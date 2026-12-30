<script lang="ts">
	/*
	 * One doc (plan A27, A1): the object page's head over the doc's live document (`liveDoc`, `ydoc:<ws>:<doc>`) in the
	 * rich editor, or its bundle's files in Raw (⌥R). `docs/<doc>` names it by its id (`doc_…`) or its bundle's slug.
	 * Its right column (A29) holds Comments (on passages: select text, Comment) and Agent changes, opened from the
	 * Comments toggle or the save-state chip ("Claude changed 3 sections"). On a phone (A35) it opens in the reading
	 * view (tables as cards; Edit to type), ⋯ is the `#sh-doc` sheet and Comments the `#sh-comments` one.
	 */
	import DocAside from "#lib/library/DocAside.svelte";
	import DocSheet, { type DocSheetId } from "#lib/library/DocSheet.svelte";
	import { DocCommentsState } from "#lib/library/doc-comments.svelte.ts";
	import { docExportUrl, trashDoc } from "#lib/library/docs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, BottomSheet, Button, Icon, IconButton, Spinner, SplitButton } from "@yard/shared/ui";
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
	const phone = $derived(viewport.phone);
	/** A29: the doc's comments and the agents' edits to it, in its own right column (not the shell's panel). */
	const discussion = new DocCommentsState((text, tone = "default") => toasts.show(text, tone));
	$effect(() => () => discussion.dispose());
	$effect(() => {
		const id = project?.id;
		if (!id || !docId) return;
		return discussion.use(row?.id ?? null, id, docId);
	});
	let reading = $state(true); // ui-state: a phone opens the doc to read; Edit lets it be typed in

	const selectionActions = $derived.by(() => {
		const base = canEdit && project && docId ? work.selectionActions() : null;
		if (!auth.user || !row) return base;
		return { ...(base ?? {}), comment: (quote: string) => discussion.commentOn(quote, phone) };
	});
	const discussed = $derived(discussion.discussed(phone));
	const proposedEdits = $derived(discussion.proposedEdits(canEdit));
	const editable = $derived(live.sync === "synced" && (!phone || !reading));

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
		// Its comments are in the page's own column (A29), so the panel leaves its Comments tab out.
		return panel.setObject({ id: row.id, kind: "doc", title, href: page.url.pathname, props: row.path ? [{ key: "Kept in", value: row.path }] : [], comments: false });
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
		else if (id === "history") void goto(`/${slug}/${scope}/files/~history`);
		else if (id === "export" && project && docId) window.open(docExportUrl(project.id, docId, "md"), "_blank", "noopener");
		else if (id === "trash") void trash();
	}

	async function trash() {
		if (!row || !confirm(`Move "${title}" to the Trash? It can be restored from there.`)) return;
		try {
			await trashDoc(row.id);
			void app.docs.load();
			void goto(`/${slug}/${scope}/docs`, { replace: true });
		} catch (err) {
			toasts.show(`The doc could not be moved to the Trash: ${errorText(err)}`, "error");
		}
	}

	/** A row of the phone's ⋯ sheet. */
	function onsheet(id: DocSheetId) {
		discussion.sheet = null;
		if (id === "start") void work.start("plan");
		else if (id === "settings") onmenu("rename");
		else onmenu(id);
	}

	const seeRun = (chatId: string) => void goto(`/${slug}/chat/${encodeURIComponent(chatId)}`);
	const sheetRows = $derived<DocSheetId[]>([...(canEdit && project && docId ? (["start"] as const) : []), "share", "history", "files", "export", ...(canEdit ? (["settings"] as const) : []), ...(canEdit && row ? (["trash"] as const) : [])]);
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
	comments={row ? { count: discussion.comments.open.length, open: phone ? discussion.sheet === "comments" : discussion.open, ontoggle: () => discussion.toggle(phone) } : null}
	menu={phone ? [] : ["rename", "share", "history", "files", "raw", "export", ...(canEdit && row ? (["trash"] as const) : [])]}
	menuLabel="Doc settings"
	{onmenu}
	asideLabel="Comments and agent changes"
>
	{#snippet actions()}
		{#if discussion.changes.chip}
			<button type="button" class="p-chip chip" data-agent-changes-chip title="See what agents changed" onclick={() => discussion.show("changes", phone)}>
				<Icon name="bot" class="p-i" />{discussion.changes.chip}
			</button>
		{/if}
		{#if phone}
			{#if live.live}<Button size="sm" variant="ghost" icon={reading ? "pencil" : "book-open"} onclick={() => (reading = !reading)} data-doc-reading={reading}>{reading ? "Edit" : "Read"}</Button>{/if}
			<IconButton label="More" variant="bare" onclick={() => (discussion.sheet = "doc")} data-doc-more><Icon name="ellipsis" class="p-i" /></IconButton>
		{:else if canEdit && project && docId}
			<span class="start" title="Turn this doc into a plan and items" data-doc-start-work>
				<SplitButton label="Start work" icon="play" variant="primary" size="sm" items={DOC_START_ITEMS} menuLabel="More ways to start" loading={work.busy === "plan" || work.busy === "prototype"} onclick={() => void work.start("plan")} onselect={(id) => void startFromDoc(work, id)} />
			</span>
		{/if}
	{/snippet}
	{#snippet aside()}
		{@render side()}
	{/snippet}
	<div class={["scroll", { reading: phone && reading }]} data-doc-page={docId}>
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
						<LoadedEditor fragment={live.live.page} provider={live.live.provider} {user} {editable} placeholder="Type / for blocks and embeds" label="Doc" {selectionActions} {discussed} {proposedEdits} />
					{/key}
				{:else}
					<div class="wait"><Spinner size={18} /></div>
				{/if}
			</article>
		{/if}
	</div>
</ObjectPage>

{#snippet side()}
	<DocAside
		tab={discussion.tab}
		ontab={(tab) => (discussion.tab = tab)}
		{title}
		comments={discussion.comments}
		members={discussion.members}
		me={auth.user?.id}
		canWrite={!!auth.user}
		{canEdit}
		runs={discussion.changes.runs}
		changesLoading={!discussion.changes.loaded}
		busy={discussion.changes.busy}
		proposalsFor={(thread) => discussion.proposalsFor(thread)}
		onapply={(thread) => void discussion.changes.applyThread(thread)}
		onaccept={(id) => void discussion.changes.accept(id)}
		onreject={(id) => void discussion.changes.reject(id)}
		onundo={(id) => void discussion.changes.undo(id)}
		onacceptrun={(id) => void discussion.changes.acceptRun(id)}
		onseerun={seeRun}
	/>
{/snippet}

{#if phone && discussion.sheet === "doc"}
	<DocSheet {title} offered={sheetRows} onselect={onsheet} onclose={() => (discussion.sheet = null)} />
{/if}
{#if phone && discussion.sheet === "comments"}
	<BottomSheet id="sh-comments" label="Comments" title="Comments" onclose={() => (discussion.sheet = null)}>
		<div class="sheet-comments">{@render side()}</div>
	</BottomSheet>
{/if}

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
	.chip {
		cursor: pointer;
		white-space: nowrap;
	}
	.sheet-comments {
		height: 70vh;
		display: flex;
		flex-direction: column;
	}
	@media (max-width: 640px) {
		.scroll {
			padding: var(--s4) var(--s3);
		}
		.chip {
			max-width: 46vw;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		/* The reading view (A35): wider type, and a table read as cards, one per row, its cells as lines of prose. */
		.reading {
			font-size: var(--text-lg, var(--text-md));
			line-height: 1.6;
		}
		.reading :global(table),
		.reading :global(tbody),
		.reading :global(tr),
		.reading :global(td),
		.reading :global(th) {
			display: block;
			width: auto !important;
			min-width: 0 !important;
			border: 0;
		}
		.reading :global(table tr:first-child:has(th)) {
			display: none;
		}
		.reading :global(tr) {
			border: 1px solid var(--line);
			border-radius: var(--r-2);
			background: var(--panel);
			padding: var(--s2) var(--s3);
			margin-bottom: var(--s2);
		}
		.reading :global(td + td) {
			color: var(--text-2);
		}
		.reading :global(td:first-child) {
			font-weight: 500;
		}
	}
</style>
