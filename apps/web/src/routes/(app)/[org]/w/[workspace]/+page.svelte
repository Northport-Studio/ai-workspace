<script lang="ts">
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { ancestorsOf, boardOutline, docIds } from "@yard/shared/canvas";
	import { BoardList, BoardViewSwitch, EmptyState, type BoardView } from "@yard/shared/ui";
	import { boardViews } from "#lib/canvas/board-view.svelte.ts";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { listGroups } from "#lib/canvas/list-rows.ts";
	import StatDialogs from "#lib/canvas/StatDialogs.svelte";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import TabDraftsLine from "#lib/monitors/TabDraftsLine.svelte";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";

	const session = useSession();
	let canvas = $state.raw<CanvasState | null>(null);

	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	// The sheet in the address. One this person may not see (or that is gone) falls back to the first sheet, once the
	// list says so; until then nothing is opened, so the first sheet does not flash up on the way.
	const wanted = $derived(page.url.searchParams.get("sheet"));
	const sheets = $derived(session.sheets);
	const settled = $derived(!wanted || !!sheets?.loaded || !!sheets?.error);
	$effect(() => {
		const id = wanted;
		const list = session.sheets;
		if (!settled) return;
		untrack(() => {
			const known = id && list?.loaded ? list.byId(id) : undefined;
			if (id && !known) {
				if (list?.loaded) session.openSheet(null);
				else session.sheetId = null;
				return;
			}
			if (session.sheetId !== (id ?? null)) session.sheetId = id ?? null;
		});
	});
	// The open sheet was deleted, or this person lost it: back to the first one.
	$effect(() => {
		const list = session.sheets;
		if (!list?.loaded || session.sheetId === null || list.byId(session.sheetId)) return;
		untrack(() => {
			session.toast("That board is no longer there for you. Showing the first board.");
			session.openSheet(null);
		});
	});

	// One canvas per sheet (the layout only renders it for a ready workspace), opened again when the person's right
	// to edit changes so the document is joined with the new right.
	$effect(() => {
		void viewer;
		void session.sheetId;
		if (!settled) return;
		const state = untrack(() => new CanvasState(session.canvasHost));
		canvas = state;
		const release = untrack(() => {
			session.setView("canvas");
			return session.bindCanvas({ select: (ids) => state.select(ids), titleOf: (block) => state.titleOf(block), block: (id) => state.byId.get(id), blocks: () => state.blocks, addNote: () => void state.addNote(), addTree: () => void state.addTree(), addStat: (at) => state.stats.ask(at), startPrototype: (ids) => state.prototypes.start(ids), addPrototype: (at) => state.prototypes.add(at) });
		});
		return () => {
			release();
			state.destroy();
			canvas = null;
		};
	});

	// The tab's document, as the list of boards knows it.
	const docId = $derived(session.workspace ? docIds.sheet(session.workspace.id, session.sheetId) : null);

	// Canvas or List: this person's choice for this tab, kept in the browser. A narrow window starts with the list.
	const view = $derived<BoardView>(docId ? boardViews.of(session.user.id, docId) : "canvas");
	function setView(next: BoardView) {
		if (docId) boardViews.set(session.user.id, docId, next);
	}

	// The pins of this tab reach the workspace's index of pins from the canvas itself: its document is open here already.
	$effect(() => {
		const state = canvas;
		const id = docId;
		if (!state || !id) return;
		return untrack(() => session.pinnedIndex.setLive({ docId: id, blocks: () => state.blocks, titleOf: (block) => state.titleOf(block), unpin: (ids) => state.setPinned(ids, false), synced: () => state.sync === "synced" }));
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

	// The open board's tab in the bottom bar says how many blocks it shows.
	$effect(() => {
		const count = canvas?.topLevel.length;
		untrack(() => (session.boardCount = count));
	});
	$effect(() => () => (session.boardCount = undefined));

	// How much room the bar has: under about 940px the switch is two icons, and under 860px the board's name (the
	// sidebar and the bottom bar say it too) makes way for the tools.
	let barWidth = $state(0);
	// The bar names the board and, when it has several, the tab.
	const board = $derived(session.sheets?.boardOf(session.sheetId));
	const tab = $derived(session.sheet);
	const several = $derived(!!board && (session.sheets?.tabsOf(board.id).length ?? 0) > 1);
</script>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={barWidth} data-view="canvas" data-board-view={view} data-sheet={session.sheetId ?? "first"}>
	<div class="relative min-h-0 min-w-0 flex-1">
		<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
		{#key canvas}
			{#if canvas}
				{@const state = canvas}
				<WorkspaceCanvas {canvas} notice={drafts} list={view === "list" ? list : undefined} tabs={viewport.phone || barWidth >= 860 || view === "list" ? heading : undefined} end={viewport.phone ? undefined : viewSwitch} />
				{#snippet drafts()}<TabDraftsLine canvas={state} sheetId={session.sheetId} />{/snippet}
				{#snippet heading()}
					<!-- A phone has no room for the name beside the tools: the switch alone, as icons. -->
					{#if viewport.phone}
						<BoardViewSwitch {view} compact onchange={setView} />
					{:else}
						<h1 class="m-0 flex min-w-0 items-baseline gap-2 px-2 text-body font-semibold" data-board-heading>
							<span class="truncate">{board?.name ?? "Board"}</span>
							{#if several && tab}<span class="truncate font-normal text-fg-muted">{tabName(tab)}</span>{/if}
						</h1>
					{/if}
				{/snippet}
				<StatDialogs canvas={state} />
				{#snippet viewSwitch()}<BoardViewSwitch {view} compact={barWidth < 940 && view === "canvas"} onchange={setView} />{/snippet}
				{#snippet list()}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div bind:this={listEl} class="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-6 pb-28 pt-6 max-sm:px-4 max-sm:pt-4" data-board-list-view onkeydown={listKeys}>
						{#if state.sync === "connecting"}
							<p class="m-0 text-body text-fg-muted" role="status" data-board-list-state="loading">Loading this tab.</p>
						{:else if sections.length === 0}
							<EmptyState title="Nothing on this tab yet" size="page"><span data-board-list-state="empty">Add a note, a repository or a link from the bar above. Blocks show here in sections, and on the canvas where you place them.</span></EmptyState>
						{:else}
							<BoardList label="Blocks on this tab" {sections} selected={state.selection} {folded} onselect={(ids) => state.select(ids)} onfold={fold} onopen={(id) => state.activate(id)} />
						{/if}
					</div>
				{/snippet}
			{/if}
		{/key}
	</div>
</div>
