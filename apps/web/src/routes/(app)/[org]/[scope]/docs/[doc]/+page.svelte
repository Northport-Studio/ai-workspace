<script lang="ts" module>
	import { auth as signedIn } from "#lib/state/auth.svelte.ts";

	/** The docs left a moment ago, whichever page opens them next. */
	const pool = new DocPool(liveDoc, () => signedIn.user?.id ?? "");
</script>

<script lang="ts">
	/*
	 * One doc (plan A27, A1): the object page's head over the doc's live document (`liveDoc`, `ydoc:<ws>:<doc>`) in the
	 * rich editor, or its bundle's files in Raw (⌥R). `docs/<doc>` names it by its id (`doc_…`) or its bundle's slug.
	 * Its right column (A29) holds Comments (on passages: select text, Comment) and Agent changes, opened from the
	 * Comments toggle or the save-state chip ("Claude changed 3 sections"). On a phone (A35) it opens in the reading
	 * view (tables as cards; Edit to type), ⋯ is the `#sh-doc` sheet and Comments the `#sh-comments` one.
	 */
	import { untrack } from "svelte";
	import DocAside from "#lib/library/DocAside.svelte";
	import DocSheet, { type DocSheetId } from "#lib/library/DocSheet.svelte";
	import { DocCommentsState } from "#lib/library/doc-comments.svelte.ts";
	import { docExportUrl } from "#lib/library/docs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, BottomSheet, Button, Icon, IconButton, Skeleton, Spinner, SplitButton } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { personColor } from "#lib/editor/caret.ts";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { shortAgo } from "#lib/items/format.ts";
	import { findDoc, getDocsApp, isDocId, renameDocIn } from "#lib/library/docs.svelte.ts";
	import { LiveDocState } from "#lib/library/live-doc.svelte.ts";
	import { rememberDoc } from "#lib/library/last-doc.ts";
	import { DOC_START_ITEMS, startFromDoc } from "#lib/library/make-prototype.svelte.ts";
	import { DocWork } from "#lib/library/start-from-selection.svelte.ts";
	import ObjectPage from "#lib/objects/ObjectPage.svelte";
	import { objectCrumbs, type ObjectMenuId } from "#lib/objects/object-page.svelte.ts";
	import { httpRawIO } from "#lib/objects/raw-api.ts";
	import { RawEditState } from "#lib/objects/raw.svelte.ts";
	import { DocPool } from "#lib/library/doc-pool.ts";
	import { liveDoc } from "#lib/realtime/live.ts";
	import { getShareHost } from "#lib/share/share.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import type { Node as PmNode } from "@tiptap/pm/model";
	import { Modal } from "@yard/shared/ui";
	import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
	import type { DocCommandId, DocEditorState } from "#lib/editor/doc-commands.ts";
	import type RichEditor from "#lib/editor/RichEditor.svelte";
	import DocHistory from "#lib/library/DocHistory.svelte";
	import DocOutline from "#lib/library/DocOutline.svelte";
	import DocShortcuts from "#lib/library/DocShortcuts.svelte";
	import DocTemplates from "#lib/library/DocTemplates.svelte";
	import DocToolbar from "#lib/library/DocToolbar.svelte";
	import { DocHistoryState } from "#lib/library/doc-history.svelte.ts";
	import { currentEntry, docStats, outlineOf, statsLabel, type DocTemplate, type OutlineEntry } from "#lib/library/doc-outline.ts";
	import { DocReferences } from "#lib/library/doc-references.svelte.ts";
	import { ProjectBlocks } from "#lib/library/doc-blocks.svelte.ts";
	import Backlinks from "#lib/shell/chip/Backlinks.svelte";
	import { BacklinkList } from "#lib/shell/chip/backlinks.svelte.ts";
	import { objectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { uploadFile, workspaceFileHref } from "#lib/uploads.ts";
	import ResearchAside from "#lib/research/ResearchAside.svelte";
	import ResearchReader from "#lib/research/ResearchReader.svelte";
	import { getResearchApp, ResearchDocState } from "#lib/research/research.svelte.ts";
	import { researchApi } from "#lib/research/research-api.ts";
	import { categoryPath, libraryProject, partsOf } from "#lib/research/research.ts";
	import { asideView, bylineOf, neighbours, orgRows } from "#lib/research/views.ts";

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
	// ── A research doc (wave 17): the org library's opens with `?home=<library project>` ──
	const researchApp = getResearchApp();
	const home = $derived(page.url.searchParams.get("home"));
	const project = $derived(row ? app.projectOf(row.projectId) : home && org.org ? (app.projectOf(home) ?? libraryProject(home, org.org.id, org.org.name)) : app.project);
	const researchRow = $derived(docId && researchApp ? (researchApp.library?.byDoc(docId) ?? orgRows(researchApp.org.data).find((r) => r.docId === docId)) : undefined);
	const researchDoc = new ResearchDocState();
	$effect(() => {
		const id = researchRow?.id ?? null;
		untrack(() => void researchDoc.load(id));
	});
	const research = $derived(researchRow && researchDoc.detail?.id === researchRow.id ? researchDoc.detail : null);
	const near = $derived(research && researchApp ? neighbours(research, researchApp.href) : null);
	// A new version was filed while it is open: read it.
	$effect(() => {
		const row = researchRow;
		if (row && untrack(() => researchDoc.detail?.id === row.id && researchDoc.detail.version < row.version)) untrack(() => void researchDoc.load(row.id));
	});
	// A link that names the research instead of its doc (`[[research:res_…]]` in a chat): on to its doc.
	let researchLinkFailed = $state<string | null>(null); // ui-state: a research link that led nowhere
	$effect(() => {
		const id = key;
		const app = researchApp;
		if (!app || !id.startsWith("res_")) return;
		researchApi.get(id).then(
			(found) => key === id && void goto(app.href(found), { replace: true }),
			() => (researchLinkFailed = id),
		);
	});
	/**
	 * An archived doc opened by its link: where it went. Research moved to the org goes to the org's research library
	 * project, which no project list holds; a doc moved to a listed project is named by it.
	 */
	const moved = $derived.by(() => {
		const to = row?.archived ? row.movedTo : null;
		if (!to) return null;
		const there = app.projectOf(to.projectId);
		const label = there ? `Moved to ${there.name}` : `Moved to ${researchApp?.orgName || org.org?.name || "the org's"} research`;
		const href = researchApp ? researchApp.href({ docId: to.docId, homeProjectId: to.projectId }) : `/${slug}/${scope}/docs/${encodeURIComponent(to.docId)}?home=${encodeURIComponent(to.projectId)}`;
		return { label, href };
	});

	let researchEditing = $state(false); // ui-state: a research doc's text is open in the editor instead of the reader
	// A research doc opens on its Research tab.
	let researchTabFor = "";
	$effect(() => {
		const id = researchRow?.id;
		if (!id || id === researchTabFor) return;
		researchTabFor = id;
		untrack(() => {
			discussion.tab = "research";
			// On a desktop the column opens with it: the doc's sources, shares and examples sit beside the reader.
			if (!viewport.phone) discussion.open = true;
		});
	});
	const nameOf = (id: string | null) => (id ? (discussion.members.find((m) => m.id === id)?.name ?? null) : null);
	const researchAside = $derived(
		research && researchApp
			? asideView(research, {
					orgName: researchApp.orgName,
					nameOf,
					exampleHref: (id) => `/${slug}/${scope}/docs/research/examples/${encodeURIComponent(id)}`,
				})
			: null,
	);

	async function refreshResearch() {
		if (!researchRow || !researchApp) return;
		const { title } = researchRow;
		const out = await researchApp.ask.refresh(researchRow.id, researchApp.project?.id ?? null);
		if ("error" in out) toasts.show(`The research could not be refreshed: ${out.error}`, "error");
		else toasts.show(`An agent is checking ${title} again`, "default", { label: "Open chat", run: () => void goto(researchApp.chatHref(out.chatId)) });
	}

	const live = new LiveDocState(pool.open);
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
	const projectId = $derived(project?.id ?? null);
	const objectId = $derived(row?.bundled ? row.id : null);
	$effect(() => {
		const [id, doc, object] = [projectId, docId, objectId];
		if (!id || !doc) return;
		return untrack(() => discussion.use(object, id, doc));
	});
	// The doc a prototype's "Insert into a doc" goes to next in this project.
	$effect(() => {
		if (project?.id && docId) rememberDoc(project.id, docId);
	});
	let reading = $state(true); // ui-state: a phone opens the doc to read; Edit lets it be typed in

	const selectionActions = $derived.by(() => {
		const base = canEdit && project && docId ? work.selectionActions() : null;
		const ask = panel ? { ask: (quote: string) => panel.askAbout(`> ${quote}\n\n`) } : {};
		if (!auth.user || !row) return base || panel ? { ...(base ?? {}), ...ask } : null;
		return { ...(base ?? {}), ...ask, comment: (quote: string) => discussion.commentOn(quote, phone) };
	});

	// ── The editor around the text: toolbar, outline, words, templates, embeds, backlinks, history, shortcuts ──
	let editorRef = $state<RichEditor>(); // ui-state: the editor component bound in the markup
	let editorState = $state.raw<(DocEditorState & { doc: PmNode }) | null>(null); // ui-state: the editor's selection and text, for the bar and the outline
	let readingAt = $state(0); // ui-state: the place of the text at the top of the scroll, for the outline's current heading
	let scroller = $state<HTMLDivElement>(); // ui-state: the scrolling column
	let shortcutsOpen = $state(false); // ui-state: the ? sheet is open
	let historyOpen = $state(false); // ui-state: the version history dialog is open
	// Another doc: nothing of the last one's outline, place or mode stays. Before the page is drawn, so the editor's
	// own first report comes after it.
	$effect.pre(() => {
		void docId;
		untrack(() => {
			editorState = null;
			readingAt = 0;
			researchEditing = false;
			historyOpen = false;
			if (scroller) scroller.scrollTop = 0;
		});
	});
	const outline = $derived(editorState ? outlineOf(editorState.doc) : []);
	const stats = $derived(editorState ? docStats(editorState.doc) : null);
	const blank = $derived(!!editorState && editorState.doc.childCount <= 1 && editorState.doc.textContent.trim() === "" && editorState.doc.firstChild?.type.name === "paragraph");
	const currentHeading = $derived(currentEntry(outline, readingAt));
	const objectsCache = objectCache();
	const files = $derived<EditorFiles | null>(
		project
			? {
					url: (path) => workspaceFileHref(project.id, path),
					upload: (file, onProgress) => uploadFile(project.id, file, { onProgress }),
					failed: (name, err) => toasts.show(`${name} could not be uploaded: ${errorText(err)}`, "error"),
				}
			: null,
	);
	/** Blocks embedded from the project's canvas (docs kept from the library): shown as what they are. */
	const blocks = new ProjectBlocks({ project: () => project?.id ?? null, fileUrl: (path) => (project ? workspaceFileHref(project.id, path) : undefined) });
	$effect(() => () => blocks.dispose());
	const references = new DocReferences({
		org: () => slug,
		scope: () => project?.key ?? scope,
		cache: objectsCache,
		files: () => files,
		blocks: () => (project ? blocks : null),
		open: (href) => void goto(href),
		failed: (err) => toasts.show(`Search did not work: ${errorText(err)}`, "error"),
	});
	/** The doc as an object of the registry (`doc:<id>`): what Backlinks asks about. */
	const docObject = $derived(docId ? objectsCache.get(slug, `doc:${docId}`).object : null);
	const backlinks = new BacklinkList({ cache: objectsCache });
	const history = new DocHistoryState(
		() => project?.id ?? null,
		() => (historyOpen && bundle ? bundle.path : null),
		{ notify: (text, tone = "default") => toasts.show(text, tone) },
	);
	$effect(() => {
		if (historyOpen && bundle) void history.load();
	});

	function oncommand(id: DocCommandId, arg?: string) {
		editorRef?.command(id, arg);
	}

	function jump(entry: OutlineEntry) {
		readingAt = entry.pos;
		editorRef?.scrollToPos(entry.pos);
	}

	function useTemplate(template: DocTemplate) {
		editorRef?.setMarkdown(template.markdown);
	}

	/** The outline's current heading follows the scroll: the last heading above the top quarter of the column. */
	function followScroll() {
		const el = scroller;
		if (!el || !outline.length) return;
		const line = el.getBoundingClientRect().top + el.clientHeight * 0.25;
		let at = outline[0]!.pos;
		for (const heading of el.querySelectorAll<HTMLElement>(".paper-doc > :is(h1, h2, h3)")) {
			if (heading.getBoundingClientRect().top > line) break;
			const found = outline.find((entry) => entry.text === heading.textContent?.trim());
			if (found) at = found.pos;
		}
		readingAt = at;
	}

	// "?" (the registry's `shortcuts`, outside a text field) opens the doc's sheet here; its "Every shortcut" button
	// passes once to the app's own sheet, the handler before this one.
	let toShell = false;
	$effect(() =>
		commands.provide("shortcuts", () => {
			if (toShell) {
				toShell = false;
				return false;
			}
			shortcutsOpen = !shortcutsOpen;
		}),
	);
	function everyShortcut() {
		shortcutsOpen = false;
		toShell = true;
		commands.run("shortcuts");
	}
	const discussed = $derived(discussion.discussed(phone));
	const proposedEdits = $derived(discussion.proposedEdits(canEdit));
	const editable = $derived(live.sync === "synced" && (!phone || !reading));

	$effect(() => {
		const [id, doc] = [projectId, docId];
		if (!id || !doc) return;
		return untrack(() => live.use(id, doc));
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

	/** A research doc's: Docs › Research › its category's parts › title. */
	const researchCrumbs = $derived.by(() => {
		if (!researchRow || !researchApp) return null;
		const parts = partsOf(researchRow.category);
		return [
			{ label: "Docs", href: `/${slug}/${scope}/docs` },
			{ label: "Research", href: researchApp.pageHref() },
			...parts.map((label, i) => ({ label, href: researchApp.pageHref(`?category=${encodeURIComponent(parts.slice(0, i + 1).join("/"))}`) })),
			{ label: title },
		];
	});
	const crumbs = $derived(
		researchCrumbs ??
		objectCrumbs({
			project: null,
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
			app.docs.retitle(docId, name);
			await renameDocIn(project.id, docId, name);
		} catch (err) {
			toasts.show(`The doc could not be renamed: ${errorText(err)}`, "error");
		}
	}

	function onmenu(id: ObjectMenuId) {
		if (id === "rename") titleInput?.focus();
		else if (id === "share") void share?.toggle(document.querySelector<HTMLElement>('[data-shell="share"]'));
		else if (id === "files") void goto(`/${slug}/${scope}/files/${bundle ? bundle.path.split("/").slice(0, -1).join("/") : ".yard/docs"}`);
		else if (id === "raw") void raw.toggle();
		else if (id === "history") {
			if (bundle) historyOpen = true;
			else void goto(`/${slug}/${scope}/files/~history`);
		}
		else if (id === "export" && project && docId) window.open(docExportUrl(project.id, docId, "md"), "_blank", "noopener");
		else if (id === "trash") trash();
	}

	function trash() {
		if (row) app.actions.run("trash", row, "page");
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
	comments={row || researchRow ? { count: discussion.comments.open.length, open: phone ? discussion.sheet === "comments" : discussion.open, ontoggle: () => discussion.toggle(phone) } : null}
	menu={phone ? [] : ["rename", "share", "history", "files", "raw", "export", ...(canEdit && row ? (["trash"] as const) : [])]}
	menuLabel="Doc settings"
	{onmenu}
	asideLabel="Comments and agent changes"
>
	{#snippet actions()}
		{#if researchRow}
			{#if live.live}<Button size="sm" variant="ghost" icon={researchEditing ? "book-open" : "pencil"} onclick={() => ((researchEditing = !researchEditing), (reading = !researchEditing))} data-research-edit={researchEditing}>{researchEditing ? "Read" : "Edit"}</Button>{/if}
			{#if researchApp?.library && researchRow.canEdit !== false}
				<Button size="sm" icon={researchApp.ask.refreshing.has(researchRow.id) ? "loader-circle" : "refresh-cw"} disabled={researchApp.ask.refreshing.has(researchRow.id)} onclick={() => void refreshResearch()} data-research-refresh>Refresh research</Button>
			{/if}
		{/if}
		{#if discussion.changes.chip}
			<button type="button" class="p-chip chip" data-agent-changes-chip title="See what agents changed" onclick={() => discussion.show("changes", phone)}>
				<Icon name="bot" class="p-i" />{discussion.changes.chip}
			</button>
		{/if}
		{#if phone}
			{#if live.live && !researchRow}<Button size="sm" variant="ghost" icon={reading ? "pencil" : "book-open"} onclick={() => (reading = !reading)} data-doc-reading={reading}>{reading ? "Edit" : "Read"}</Button>{/if}
			<IconButton label="More" variant="bare" onclick={() => (discussion.sheet = "doc")} data-doc-more><Icon name="ellipsis" class="p-i" /></IconButton>
		{:else if canEdit && project && docId}
			<span class="start" title="Turn this doc into a plan and items" data-doc-start-work>
				<SplitButton label="Start work" icon="play" variant="secondary" size="sm" items={DOC_START_ITEMS} menuLabel="More ways to start" loading={work.busy === "plan" || work.busy === "prototype"} onclick={() => void work.start("plan")} onselect={(id) => void startFromDoc(work, id)} />
			</span>
		{/if}
	{/snippet}
	{#snippet aside()}
		{@render side()}
	{/snippet}
	<div bind:this={scroller} class={["scroll", { reading: phone && reading }]} data-doc-page={docId} onscroll={followScroll}>
		{#if (!app.docs.loaded && !docId) || (key.startsWith("res_") && researchLinkFailed !== key)}
			<div class="wait"><Spinner size={18} /></div>
		{:else if !docId || !project}
			<div class="p-empty"><div class="p-empty-title">No such doc</div><div class="p-empty-text">It may have been moved to the Trash, or its link changed.</div></div>
		{:else if researchRow && !researchEditing}
			<div class="layout" data-research-doc={researchRow.id}>
				<ResearchReader
					{title}
					category={researchRow.category}
					byline={bylineOf(research ?? researchRow, nameOf)}
					summary={researchRow.summary}
					markdown={research ? research.markdown : null}
					sources={research?.sources ?? []}
					loading={!research && !researchDoc.error}
					linked={near?.linked}
					near={near?.near}
					categoryHref={researchApp?.pageHref(`?category=${encodeURIComponent(categoryPath(researchRow.category))}`)}
				/>
			</div>
		{:else}
			<!-- The outline's column is there from the start, so the text does not move when its headings are known. -->
			<div class={["layout", { "with-outline": !phone }]}>
				<article class="p-doc">
					<!-- The title is Pane's `.p-doc h1`, typed in place. -->
					<h1 class="title-row"><input bind:this={titleInput} class="title" value={title} aria-label="Title" placeholder="Untitled" onchange={(e) => void rename(e.currentTarget.value)} onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></h1>
					<!-- The properties of the doc, one line with a dot between them as in Pane's `.p-doc-meta`: when it changed, who
					     made it, where it is kept, how long it reads, and its history. -->
					<div class="p-doc-meta" data-doc-props>
						{#if row?.updatedAt}{@const ago = shortAgo(row.updatedAt)}<span>{row.bundled ? "Updated" : "Made"} {ago === "now" ? "just now" : `${ago} ago`}</span>{/if}
						{#if row?.madeBy}<span><span class="p-chip" data-type="issue"><span class="p-chip-id">{row.madeBy}</span></span></span>{/if}
						{#if row?.author}<span>{row.author.kind === "agent" ? "Drafted" : "Made"} by {row.author.name}</span>{/if}
						{#if stats}<span data-doc-stats>{statsLabel(stats)}</span>{/if}
						{#if bundle}<span><button type="button" class="hist" data-doc-history onclick={() => (historyOpen = true)}><Icon name="history" class="p-i" />History</button></span>{/if}
					</div>
					{#if moved}
						<Banner tone="info" data-doc-moved=""><a href={moved.href}>{moved.label}</a>: this copy is archived and kept as it was.</Banner>
					{:else if row?.archived}
						<Banner tone="info" data-doc-archived="">This doc is archived: it is kept, but no longer listed with the project's docs.</Banner>
					{/if}
					{#if phone && outline.length > 1}
						<details class="phone-outline">
							<summary>Contents <span class="p-count">{outline.length}</span></summary>
							<DocOutline entries={outline} current={currentHeading} onjump={jump} />
						</details>
					{/if}
					{#if live.problem}
						<Banner tone="red">{live.problem}</Banner>
					{:else}
						{#if canEdit && (!phone || !reading)}
							<DocToolbar state={editorState} {editable} {oncommand} onshortcuts={() => (shortcutsOpen = true)} onask={panel ? () => panel.ask() : null} onescape={() => editorRef?.focus()} />
						{/if}
						{#if live.live?.page && live.ready && LoadedEditor}
						{#key live.live}
							<LoadedEditor
								bind:this={editorRef}
								fragment={live.live.page}
								provider={live.live.provider}
								{user}
								{editable}
								placeholder="Type / for blocks, embeds and uploads, @ to mention"
								label="Doc"
								plus={!phone}
								{files}
								{references}
								{selectionActions}
								{discussed}
								{proposedEdits}
								onstate={(next) => (editorState = next)}
							/>
						{/key}
						{#if blank && editable}<DocTemplates onpick={useTemplate} />{/if}
						{:else}
							<div class="opening" aria-busy="true" data-doc-opening>{#each [92, 86, 64, 90, 78, 42] as size (size)}<Skeleton width="{size}%" />{/each}</div>
						{/if}
					{/if}
					{#if docObject}
						<footer class="links" data-doc-backlinks>
							<Backlinks org={slug} object={docObject.id} inProject={project.id} list={backlinks} />
						</footer>
					{/if}
				</article>
				{#if !phone}
					<aside class="toc">{#if outline.length > 1}<DocOutline entries={outline} current={currentHeading} onjump={jump} />{/if}</aside>
				{/if}
			</div>
		{/if}
	</div>
</ObjectPage>

{#snippet researchTab()}
	{#if researchAside}
		<ResearchAside view={researchAside} onshare={research?.canEdit !== false && research ? () => researchApp?.share.show(research) : undefined} />
	{:else if researchDoc.error}
		<div class="p-empty"><div class="p-empty-title">The research could not be read</div><div class="p-empty-text">{researchDoc.error}</div></div>
	{:else}
		<div class="wait"><Spinner size={18} /></div>
	{/if}
{/snippet}

{#snippet side()}
	<DocAside
		research={researchRow ? researchTab : undefined}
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
{#if shortcutsOpen}
	<DocShortcuts onclose={() => (shortcutsOpen = false)} onall={everyShortcut} />
{/if}
{#if historyOpen && bundle}
	<Modal label="Version history" width={960} height={620} sheet onclose={() => (historyOpen = false)}>
		<DocHistory
			{title}
			versions={history.versions}
			truncated={history.truncated}
			loading={history.loading}
			error={history.error}
			outdated={history.outdated}
			open={history.open}
			content={history.content}
			contentLoading={history.contentLoading}
			contentError={history.contentError}
			confirm={history.confirm}
			busy={history.busy}
			runHref={(run) => `/${slug}/${scope}/runs/${run}`}
			onpick={(id) => void history.show(id)}
			onrestore={(id) => history.askRestore(id)}
			onconfirm={() => void history.restore().then(() => app.docs.load())}
			oncancel={() => history.cancelRestore()}
			onclose={() => (historyOpen = false)}
		/>
	</Modal>
{/if}
{#if phone && discussion.sheet === "comments"}
	<BottomSheet id="sh-comments" label="Comments" title="Comments" onclose={() => (discussion.sheet = null)}>
		<div class="sheet-comments">{@render side()}</div>
	</BottomSheet>
{/if}

<style>
	/* As round 3's doc canvas: room under the last block, so Linked from scrolls fully into view. */
	.scroll {
		height: 100%;
		min-height: 0;
		overflow: auto;
		padding: var(--s5) var(--s6) 80px;
	}
	.p-doc {
		margin: 0 auto;
		min-width: 0;
	}
	/* The text, and its contents beside it on a wide screen. */
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-content: center;
	}
	.layout.with-outline {
		grid-template-columns: minmax(0, 700px) 200px;
		gap: var(--s6);
	}
	.layout.with-outline .p-doc {
		margin: 0;
		width: 100%;
	}
	.toc {
		position: sticky;
		top: 0;
		align-self: start;
		/* Its first line sits level with the title's. */
		padding-top: 10px;
		max-height: calc(100vh - 120px);
		overflow: auto;
	}
	@media (max-width: 1100px) {
		.layout.with-outline {
			grid-template-columns: minmax(0, 1fr);
		}
		.layout.with-outline .p-doc {
			margin: 0 auto;
		}
		.toc {
			display: none;
		}
	}
	.opening {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s4) 0;
	}
	.hist :global(.p-i) {
		width: 13px;
		height: 13px;
	}
	.hist {
		all: unset;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--text-2);
		cursor: pointer;
		border-radius: var(--r-2);
		padding: 0 4px;
	}
	.hist:hover {
		background: var(--hover);
		color: var(--text);
	}
	.hist:focus-visible {
		outline: 2px solid var(--accent);
	}
	.links {
		margin-top: var(--s6);
		padding-top: var(--s4);
		box-shadow: inset 0 1px 0 var(--line);
	}
	.phone-outline {
		margin: 0 0 var(--s3);
		border-radius: var(--r-3);
		background: var(--panel);
		padding: var(--s2) var(--s1);
	}
	.phone-outline summary {
		min-height: 32px;
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: 0 var(--s2);
		font-weight: 500;
		cursor: pointer;
	}
	/* The title takes its size from Pane's `.p-doc h1` (28px, 600). */
	.title {
		all: unset;
		display: block;
		width: 100%;
		font: inherit;
	}
	/* Pane's meta line: a dot between its parts. */
	.p-doc-meta > :global(* + *)::before {
		content: "·";
		margin-right: var(--s2);
		color: var(--text-3);
		font-family: var(--font-ui);
	}
	.p-doc-meta > :global(*) {
		display: inline-flex;
		align-items: center;
		min-width: 0;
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
			padding: var(--s4) var(--s3) var(--s6);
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
