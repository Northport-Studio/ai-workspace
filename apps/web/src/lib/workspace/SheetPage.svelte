<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { ancestorsOf, boardOutline, docIds } from "@yard/shared/canvas";
	import { BoardList, BoardViewSwitch, EmptyState, Icon, IconButton, type BoardView } from "@yard/shared/ui";
	import { boardViews } from "#lib/canvas/board-view.svelte.ts";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { listGroups } from "#lib/canvas/list-rows.ts";
	import { activityText } from "@yard/shared/chat";
	import { InvestigationBar } from "@yard/shared/ui";
	import CanvasTabs from "#lib/canvas/CanvasTabs.svelte";
	import CanvasHead from "#lib/canvas/CanvasHead.svelte";
	import { CONTINUE, investigationUi, type ContinueAs } from "#lib/workspace/investigation.svelte.ts";
	import { investigationHref, investigationOf } from "#lib/workspace/investigations.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import { hotkeys } from "#lib/hotkeys.svelte.ts";
	import { selectionRefs } from "#lib/workspace/context-ref.ts";
	import WorkComposer from "#lib/workspace/WorkComposer.svelte";
	import StatDialogs from "#lib/canvas/StatDialogs.svelte";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import TabDraftsLine from "#lib/monitors/TabDraftsLine.svelte";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import { homeHref } from "#lib/workspace/places.ts";
	import DocShell from "#lib/library/DocShell.svelte";
	import { openLibraryScreen, type LibraryParts } from "#lib/library/screen.svelte.ts";
	import { holdCanvas } from "#lib/library/canvas-hold.ts";
	import { LIBRARY_CANVAS_KEY } from "#lib/library/library.svelte.ts";

	interface Props {
		/** The sheet in the address: a canvas's id, or null for the workspace's own document. */
		sheet: string | null;
		/** The doc in the address (`/docs/<doc>`), or null on a canvas. */
		doc: string | null;
	}

	let { sheet: wantedSheet, doc: wantedDocId }: Props = $props();

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	let canvas = $state.raw<CanvasState | null>(null);

	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	// The sheet in the address. One this person may not see (or that is gone) falls back to the first sheet, once the
	// list says so; until then nothing is opened, so the first sheet does not flash up on the way.
	const wanted = $derived(wantedSheet);
	const sheets = $derived(session.sheets);
	const settled = $derived(!wanted || !!sheets?.loaded || !!sheets?.error);
	/**
	 * A link to a sheet that is gone (a board's tab from before docs, merged into the workspace's own document since) opens
	 * the workspace's docs and, once they are in, the doc that tab became.
	 */
	let legacySheet = $state<string | null>(null);
	$effect(() => {
		const id = wanted;
		const list = session.sheets;
		if (!settled) return;
		untrack(() => {
			const known = id && list?.loaded ? list.byId(id) : undefined;
			// Gone, or not this person's: the workspace's own document, where the doc an old tab became is opened.
			if (id && !known) {
				if (list?.loaded) legacySheet = id;
				session.sheetId = null;
				return;
			}
			const target = id ?? null;
			if (session.sheetId !== target) session.sheetId = target;
		});
	});
	// The open sheet was deleted, or this person lost it: back to the first one.
	$effect(() => {
		const list = session.sheets;
		if (!list?.loaded || session.sheetId === null || list.byId(session.sheetId)) return;
		untrack(() => {
			session.toast("That canvas is no longer there for you. Showing the docs.");
			session.openSheet(null);
		});
	});

	// One canvas per sheet (the layout only renders it for a ready workspace), opened again when the person's right
	// to edit changes so the document is joined with the new right.
	$effect(() => {
		void viewer;
		void session.sheetId;
		if (!settled) return;
		const held = untrack(() => holdCanvas(session.canvasHost, viewer, () => new CanvasState(session.canvasHost)));
		const state = held.state;
		canvas = state;
		const release = untrack(() => {
			session.setView("canvas");
			return session.bindCanvas({ select: (ids) => state.select(ids), titleOf: (block) => state.titleOf(block), block: (id) => state.byId.get(id), blocks: () => state.blocks, addNote: () => void state.addNote(), addTree: () => void state.addTree(), addStat: (at) => state.stats.ask(at), startPrototype: (ids) => state.prototypes.start(ids), addPrototype: (at) => state.prototypes.add(at) });
		});
		return () => {
			release();
			held.release();
			canvas = null;
		};
	});

	// ── The board as docs (every tab but an investigation's) ──────────────
	/**
	 * The old canvas of a board, kept reachable while boards move to docs: `?canvas=1` shows it (and keeps showing it in
	 * this browser), `?canvas=0` goes back to docs. Opening a board never shows it by itself; the browser journeys of
	 * the canvas use it.
	 */
	const canvasFallback = $derived.by(() => {
		const asked = page.url.searchParams.get("canvas");
		try {
			if (asked === "1") localStorage.setItem(LIBRARY_CANVAS_KEY, "1");
			if (asked === "0") localStorage.removeItem(LIBRARY_CANVAS_KEY);
			return localStorage.getItem(LIBRARY_CANVAS_KEY) === "1";
		} catch {
			return asked === "1";
		}
	});
	const canvasTab = $derived(session.sheet?.kind === "investigation" || session.sheet?.kind === "canvas" || canvasFallback);
	/**
	 * A canvas is an item of the workspace, opened as a page of its own with its head (`CanvasHead`): no tabs beside the
	 * docs. The strip of tabs is kept only for the docs' old canvas (`?canvas=1`), which goes with it.
	 */
	const standalone = $derived(!canvasFallback && session.sheetId !== null);
	let libraryScreen = $state.raw<LibraryParts | null>(null);
	$effect(() => {
		const state = canvas;
		if (!state || canvasTab) return;
		const opened = untrack(() =>
			openLibraryScreen(session, state, {
				base,
				href: (params) => {
					// The doc is the path; everything else of the address stays as it is.
					const url = new URL(page.url.href);
					const doc = "doc" in params ? params.doc : wantedDocId;
					url.pathname = doc ? `${base}/docs/${encodeURIComponent(doc)}` : base;
					url.searchParams.delete("sheet");
					if (session.sheetId) url.searchParams.set("sheet", session.sheetId);
					for (const [key, value] of Object.entries(params)) {
						if (key === "doc") continue;
						if (value === null) url.searchParams.delete(key);
						else url.searchParams.set(key, value);
					}
					return `${url.pathname}${url.search}`;
				},
			}),
		);
		libraryScreen = opened.parts;
		return () => {
			opened.dispose();
			libraryScreen = null;
		};
	});
	// The doc in the address, or none; an old tab's link opens the doc that tab became.
	$effect(() => {
		const screen = libraryScreen;
		const wantedDoc = wantedDocId;
		const docs = screen?.library.docs;
		if (!screen || !docs) return;
		untrack(() => {
			// The docs have no page of their own here: without a doc in the address, Home is the place.
			if (!wantedDoc && !legacySheet) {
				screen.library.docId = null;
				void goto(homeHref(base), { replaceState: true });
				return;
			}
			if (!docs.length) return;
			if (legacySheet) {
				const migrated = screen.library.docOfSheet(legacySheet);
				legacySheet = null;
				if (migrated) return screen.library.open(migrated.id);
			}
			if (wantedDoc && wantedDoc !== screen.library.docId && docs.some((d) => d.id === wantedDoc)) screen.library.docId = wantedDoc;
		});
	});

	// The sheet's document.
	const docId = $derived(session.workspace ? docIds.sheet(session.workspace.id, session.sheetId) : null);

	// Canvas or List: this person's choice for this tab, kept in the browser. A narrow window starts with the list.
	const view = $derived<BoardView>(docId ? boardViews.of(session.user.id, docId) : "canvas");
	function setView(next: BoardView) {
		if (docId) boardViews.set(session.user.id, docId, next);
	}

	// The blocks of this tab reach the workspace's index of blocks from the canvas itself: its document is open here already.
	$effect(() => {
		const state = canvas;
		const id = docId;
		if (!state || !id) return;
		return untrack(() => session.blockIndex.setLive({ docId: id, blocks: () => state.blocks, titleOf: (block) => state.titleOf(block), synced: () => state.sync === "synced" }));
	});

	// A repository whose last block leaves the boards is given back; one that returns (undo) is fetched again.
	$effect(() => {
		const state = canvas;
		const id = docId;
		if (!state || !id) return;
		const repoIds = state.blocks.flatMap((block) => (block.type === "repo" ? [block.repoId] : []));
		const ready = state.sync === "synced" && !state.readOnly;
		untrack(() => session.boardRepos.watch(id, repoIds, ready));
	});

	// "On this tab" in the sidebar reads the same blocks; a click there selects one and brings it into view.
	let listEl = $state<HTMLElement>();
	$effect(() => {
		const state = canvas;
		if (!state) return;
		const tab = {
			blocks: () => state.blocks,
			titleOf: (block: Parameters<CanvasState["titleOf"]>[0]) => state.titleOf(block),
			selected: () => state.selection,
			select: (ids: string[]) => state.select(ids),
			runStats: () => void state.stats.runAll(),
			stateOf: (block: Parameters<CanvasState["titleOf"]>[0]) => state.stats.blockState(block.id),
			show: (id: string) => {
				// A block in a group is shown with its group: the outermost one is what the canvas pans to.
				const top = ancestorsOf(state.doc, id).at(-1) ?? id;
				state.select([id]);
				if (untrack(() => view) === "canvas") return state.revealBlock(top);
				// In the list: unfold what holds it, then scroll its row into view.
				const holders = new Set(ancestorsOf(state.doc, id));
				folded = new Set([...folded].filter((key) => !holders.has(key) && !sectionIds.includes(key)));
				requestAnimationFrame(() => listEl?.querySelector(`[data-list-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }));
			},
		};
		untrack(() => (session.openTab = tab));
		return () => {
			if (session.openTab === tab) session.openTab = null;
		};
	});

	// The list view: the tab's blocks in sections. Its selection is the canvas's own, so the chat and the selection bar follow it.
	let folded = $state.raw<ReadonlySet<string>>(new Set());
	const outline = $derived(canvas && view === "list" ? boardOutline(canvas.blocks) : []);
	const sectionIds = $derived(outline.map((section) => section.id as string));
	const sections = $derived.by(() => {
		const state = canvas;
		if (!state) return [];
		const projects = new Map(session.containers.map((container) => [container.id, container]));
		return listGroups(outline, {
			titleOf: (block) => state.titleOf(block),
			detailOf: (block) => (block.type === "note" ? state.notePreview(block.id).text.slice(0, 120) || undefined : state.monitors.listDetail(block)),
			// A spec without a project is a draft; one with a project says what the project says.
			stateOf: (block) => {
				// A block an agent works on says so in the list too; a stat also says when a query waits or a run failed.
				if (block.type !== "spec") return state.stats.blockState(block.id) ?? state.monitors.listState(block);
				const project = block.containerId ? projects.get(block.containerId) : undefined;
				if (!project) return block.containerId ? undefined : { label: "Draft", tone: "neutral" };
				const status = projectStatus(project);
				return { label: status.label, tone: status.tone };
			},
		});
	});
	function fold(id: string, on: boolean) {
		const next = new Set(folded);
		if (on) next.add(id);
		else next.delete(id);
		folded = next;
	}
	/** Keys the list handles itself must not reach the canvas under it (arrows would nudge the selected blocks). */
	function listKeys(event: KeyboardEvent) {
		if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", " ", "Enter"].includes(event.key) || (event.key === "a" && (event.metaKey || event.ctrlKey))) event.stopPropagation();
	}

	// Something asked for a block to be shown here (a chat log that was just put on the canvas): select it and bring it into view once the document has it.
	$effect(() => {
		const wanted = session.focusRequest;
		const state = canvas;
		if (!wanted || !state || state.sync !== "synced" || !state.byId.has(wanted)) return;
		untrack(() => {
			session.focusRequest = null;
			if (session.focusKeepsSelection) state.revealBlock(wanted);
			else state.focusBlock(wanted);
		});
	});

	// "New note" was asked for from another view (the command palette): add it once the document can take it.
	$effect(() => {
		const state = canvas;
		if (!session.noteRequest || !state || state.sync !== "synced") return;
		untrack(() => {
			session.noteRequest = false;
			state.addNote();
		});
	});

	// Something was asked for away from the board (a step of Quick start): done once the first tab can take it.
	$effect(() => {
		const state = canvas;
		const what = session.boardRequest;
		if (!what || !state || state.sync !== "synced" || session.sheetId !== null) return;
		untrack(() => {
			session.boardRequest = null;
			if (state.readOnly) return state.refused();
			if (what === "stat") state.stats.ask();
			else if (what === "spec") state.specs.add();
			else state.toolRequest = "repo";
		});
	});

	// The work composer over the canvas: the selection is in its context. A prototype is never made on a canvas: it goes to the Prototypes page. "R" opens it with nothing selected.
	$effect(() => {
		const work = session.work;
		const state = canvas;
		if (!work || !state || (libraryScreen && !canvasTab)) return;
		return untrack(() =>
			work.usePlace({
				get homeId() {
					return null;
				},
				selection: () => selectionRefs(session),
				deselect: (id) => state.select([...state.selection].filter((other) => other !== id)),
			}),
		);
	});
	let requesting = $state(false);
	$effect(() =>
		hotkeys.register([{ keys: "R", label: "New request", group: "Canvas", when: () => !!canvas && !canvas.readOnly, run: () => void (requesting = true) }]),
	);

	// ── An investigation's tab: its own chat is the column at the right, and a bar over the canvas says how it stands ──
	// One that answers in a doc has no tab: an address of its record (an old link) opens its doc.
	const answeredIn = $derived.by(() => {
		const item = investigationOf(session.sheet, session.sheets);
		return item?.docId ? item : null;
	});
	$effect(() => {
		if (answeredIn) void goto(investigationHref(base, answeredIn, session.sheets), { replaceState: true });
	});
	const investigation = $derived(answeredIn ? null : investigationOf(session.sheet, session.sheets));
	const investigationKey = $derived(investigation ? `${investigation.sheetId}:${investigation.chatId ?? ""}` : null);
	$effect(() => {
		if (!investigationKey) return;
		untrack(() => {
			const open = investigation!;
			session.openInvestigationChat(open.sheetId, open.chatId, open.title);
			investigationUi.open = { session, sheetId: open.sheetId };
		});
		return () => {
			session.closeBlockLog();
			investigationUi.open = null;
		};
	});
	/** What the agent is doing right now, for the bar. */
	const investigationStep = $derived.by(() => {
		const last = investigation?.state === "running" ? session.chat?.live?.activity.at(-1) : undefined;
		return last ? activityText(last) : null;
	});
	/** "Ask again" on a failed investigation: the question goes to the same chat once more. */
	function askAgain() {
		const chat = session.chat;
		if (!chat || !investigation) return;
		chat.draft = investigation.title;
		chat.submit();
	}

	// The open canvas's tab in the bottom bar says how many blocks it shows.
	$effect(() => {
		const count = canvas?.topLevel.length;
		untrack(() => (session.tabBlockCount = count));
	});
	$effect(() => () => (session.tabBlockCount = undefined));

	// How much room the bar has: under about 940px the switch is two icons, and under 860px the canvas's name (the
	// sidebar and the bottom bar say it too) makes way for the tools.
	let barWidth = $state(0);
	const tab = $derived(session.sheet);
</script>

{#if investigation}
	<PageWithChat {session} title={investigation.title} mark="Investigation" placeholder="Ask a follow-up question. The agent adds to this tab." single>{#snippet children()}{/snippet}</PageWithChat>
{/if}

{#if libraryScreen && !canvasTab}
	<DocShell {session} library={libraryScreen.library} page={libraryScreen.page} chats={libraryScreen.chats} />
{:else}
<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={barWidth} data-view="canvas" data-investigation={investigation?.state} data-board-view={view} data-sheet={session.sheetId ?? "first"}>
	{#if viewport.phone && standalone}
		<!-- A phone's tool row has no room for the canvas's name: it is a row of its own over it. -->
		<div class="flex h-11 flex-none items-stretch border-b border-line bg-bg px-2" data-canvas-head-row><CanvasHead {session} {base} compact /></div>
	{:else if viewport.phone}
		<!-- A phone's tool row has no room for the tabs: they are a row of their own over it, and scroll sideways. -->
		<div class="flex h-11 flex-none items-stretch overflow-x-auto border-b border-line bg-bg px-2" data-board-tabs-row><h1 class="sr-only">{tab ? tabName(tab) : "Canvas"}</h1><CanvasTabs {session} onCanvas {base} /></div>
	{/if}
	<div class="relative min-h-0 min-w-0 flex-1">
		<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
		{#key canvas}
			{#if canvas}
				{@const state = canvas}
				<WorkspaceCanvas {canvas} notice={drafts} list={view === "list" ? list : undefined} tabs={heading} toolsRight={!viewport.phone} end={viewport.phone ? undefined : viewSwitch} request={session.workspace?.role === "viewer" ? undefined : requestField} requestOpen={requesting} onrequestopen={() => (requesting = true)} />
				{#snippet requestField()}
					{#if session.work}
						{@const closable = state.contextualSelection.length === 0 || viewport.phone}
						<WorkComposer draft={session.work} inline rows={1} placeholder={state.contextualSelection.length ? "Say what should happen with the selection." : "Say what you want. Select blocks to give it context."} autofocus={requesting && state.contextualSelection.length === 0} onescape={closable ? () => (requesting = false) : undefined} head={closable ? requestHead : undefined} onsent={(mode) => ((requesting = false), mode !== "ask" && state.select([]))} />
					{/if}
				{/snippet}
				{#snippet requestHead()}
					<!-- Opened with "R" or a phone's "Ask for something": Close puts it away again (as Escape does, which a phone has not). -->
					<div class="flex justify-end px-1 pt-1"><IconButton label="Close" size={32} onclick={() => (requesting = false)}><Icon name="close" size={16} /></IconButton></div>
				{/snippet}
				{#snippet drafts()}
					{#if investigation}
						<InvestigationBar
							state={investigation.state}
							step={investigationStep}
							blocks={investigation.blocksPosted ?? state.topLevel.length}
							error={investigation.error}
							actions={session.canEdit ? CONTINUE.map((item) => ({ id: item.as, label: item.label, hint: item.hint })) : []}
							busy={investigationUi.busy?.startsWith(`${investigation.sheetId}:`) ? investigationUi.busy.split(":")[1] : null}
							onaction={(id) => void investigationUi.continueAs(id as ContinueAs)}
							onaskagain={session.canEdit ? askAgain : undefined}
						/>
					{/if}
					<TabDraftsLine canvas={state} sheetId={session.sheetId} />
				{/snippet}
				{#snippet heading()}
					<!-- A phone has no room for the name beside the tools: the switch alone, as icons. -->
					{#if viewport.phone}
						<BoardViewSwitch {view} compact onchange={setView} />
					{:else if standalone}
						<CanvasHead {session} {base} />
					{:else}
						<!-- The tabs are on the strip along the bottom: the row keeps the tools, the view switch and zoom. -->
						<h1 class="sr-only" data-board-heading>{tab ? tabName(tab) : "Canvas"}</h1>
					{/if}
				{/snippet}
				<StatDialogs canvas={state} />
				{#snippet viewSwitch()}<BoardViewSwitch {view} compact={barWidth < 1040 && view === "canvas"} onchange={setView} />{/snippet}
				{#snippet list()}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div bind:this={listEl} class="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-6 pb-28 pt-6 max-sm:px-4 max-sm:pt-4" data-board-list-view onkeydown={listKeys}>
						{#if state.sync === "connecting"}
							<p class="m-0 text-body text-fg-muted" role="status" data-board-list-state="loading">Loading this tab.</p>
						{:else if sections.length === 0}
							<EmptyState title={standalone ? "Nothing on this canvas yet" : "Nothing on this tab yet"} size="page"><span data-board-list-state="empty">{standalone ? "Add a note, an upload or a link with +, or what the workspace already has. Items show here in sections, and on the canvas where you place them." : "Add a note, a repository or a link from the bar above. Blocks show here in sections, and on the canvas where you place them."}</span></EmptyState>
						{:else}
							<BoardList label="Blocks on this tab" {sections} selected={state.selection} {folded} onselect={(ids) => state.select(ids)} onfold={fold} onopen={(id) => state.activate(id)} />
						{/if}
					</div>
				{/snippet}
			{/if}
		{/key}
	</div>
	{#if !viewport.phone && !standalone}
		<!-- The board's tabs on a strip of their own along the bottom (40px), as sheets; they scroll sideways when they do not fit. A docked chat column is beside the page; a floating panel's width is kept free at the right. -->
		<div class="relative flex h-10 flex-none items-stretch border-t border-line bg-bg" data-board-dock>
			<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" data-dock-boards><CanvasTabs {session} onCanvas {base} dock /></div>
			<!-- An open chat panel stands here (`--chat-cover`): the tabs stop short of it. -->
			<div class="flex-none" style="width:var(--chat-cover, 0px)" aria-hidden="true" data-dock-cover></div>
		</div>
	{/if}
</div>
{/if}
