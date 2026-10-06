<script lang="ts">
	import { tick, type Snippet } from "svelte";
	import { fade } from "svelte/transition";
	import { organizeSummary } from "@yard/shared/canvas";
	import {
		ArchivedList,
		CanvasOfflinePill,
		CanvasToolbar,
		ConfirmDialog,
		DropGhost,
		EdgeLayer,
		LostViewPill,
		Marquee,
		CommentThread,
		Menu,
		MenuDivider,
		MenuItem,
		ModeSwitch,
		OrganizeDialog,
		Popover,
		PresenceCursor,
		RepoPicker,
		SelectionBar,
		Spinner,
		UploadDropzone,
		ZoomControl,
		type ArchivedItem,
		type CanvasTool,
		type OrganizeDistanceChoice,
	} from "@yard/shared/ui";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import CanvasBlock from "./CanvasBlock.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { CanvasState } from "./canvas.svelte.ts";
	import ExpandOverlay from "./ExpandOverlay.svelte";
	import { canvasGestures, UNDO_KEYS, REDO_KEYS } from "./gestures.ts";
	import LinkDialog from "./LinkDialog.svelte";
	import { RepoMenuState } from "./repo-menu.svelte.ts";

	interface Props {
		canvas: CanvasState;
		/** A project's page brings its own selection bar (and what goes above it); it is placed where the workspace's goes. */
		bar?: Snippet;
	}

	let { canvas, bar }: Props = $props();

	let root = $state<HTMLDivElement>();
	let layer = $state<HTMLDivElement>();
	/** The toolbar's Repo button, which the repository menu hangs from. */
	let repoAnchor = $state<HTMLElement | null>(null);
	const repoMenu = $derived(new RepoMenuState(canvas));
	let fileInput = $state<HTMLInputElement>();
	/** The canvas area. */
	let width = $state(0);
	let height = $state(0);
	/** The window: below `OVERLAY_FROM` (a phone, a narrow tablet) an opened block takes the whole canvas instead of a panel over it. */
	let windowWidth = $state(0);
	const OVERLAY_FROM = 900;
	/** A canvas narrower than this (a project's, beside its spec) has no room for a panel with margins either. */
	const OVERLAY_MIN = 480;
	const overlay = $derived((windowWidth === 0 || windowWidth >= OVERLAY_FROM) && (width === 0 || width >= OVERLAY_MIN));

	/** Said wherever a group is about to go inside a group. */
	const NESTING = "Groups inside groups are harder to follow: what is in the inner group no longer shows on the canvas, only its name. It works, and you can take it out again.";
	const plural = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
	/** Below this width the top controls leave no room beside them: the offline pill goes under them, however many rows they take. */
	const PILL_BESIDE_FROM = 860;
	/** Height of the controls along the top edge (they wrap onto two rows on a phone). */
	let controlsHeight = $state(0);
	/** Height of the offline pill while it shows: the "Nothing in view" pill goes under it. */
	let offlineHeight = $state(0);
	/** Top centre, as the offline pill: beside the controls where there is room, under them where not. */
	const pillTop = $derived(width < PILL_BESIDE_FROM ? 14 + controlsHeight + 8 : 14);
	/** No block is on screen: offer the way back, once the press that took the view away has ended. */
	const lost = $derived(canvas.lost && !canvas.pressing && !canvas.expanded);

	$effect(() => canvas.setSize(width, height));

	// The cursor mode sits in the corner where a block near the top-left opens its action bar, and the canvas's own
	// layer cannot paint over it: the switch makes way while the two would overlap (V and H still switch).
	let area = $state<HTMLDivElement>();
	let modeEl = $state<HTMLDivElement>();
	const modeYields = $derived.by(() => {
		if (!area || !modeEl || canvas.selection.size !== 1 || canvas.mode !== "select" || canvas.drag || canvas.resizing) return false;
		const block = canvas.selectedBlocks[0];
		if (!block || block.parent) return false;
		const { x, y, zoom } = canvas.viewport;
		const rect = canvas.rectOf(block);
		// Where the action bar is on screen: 40px above the block, from its left edge, about this wide.
		const bar = { left: rect.x * zoom + x, top: (rect.y - 40) * zoom + y, right: (rect.x + 320) * zoom + x, bottom: (rect.y - 4) * zoom + y };
		const origin = area.getBoundingClientRect();
		const box = modeEl.getBoundingClientRect();
		return bar.left < box.right - origin.left + 6 && bar.right > box.left - origin.left - 6 && bar.top < box.bottom - origin.top + 6 && bar.bottom > box.top - origin.top - 6;
	});

	const undoTitle = $derived(canvas.history.undo ? `Undo ${canvas.history.undo} (${UNDO_KEYS})` : "Nothing to undo");
	const redoTitle = $derived(canvas.history.redo ? `Redo ${canvas.history.redo} (${REDO_KEYS})` : "Nothing to redo");
	/** The toolbar's "Archived (N)" list. */
	let archivedOpen = $state(false);
	let archivedAnchor = $state<HTMLElement | null>(null);
	const KIND: Record<string, string> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", mirror: "Shown from another sheet", chatlog: "Chat log", setup: "Setup", container: "Project" };
	const archivedItems = $derived<ArchivedItem[]>(
		canvas.host.container ? [] : canvas.archived.map((block) => ({ id: block.id, title: canvas.titleOf(block), kind: KIND[block.type] ?? block.type, project: block.archived?.project, when: relativeTime(block.archived?.at) })),
	);
	$effect(() => {
		if (archivedItems.length === 0) archivedOpen = false;
	});
	/** The toolbar's "Add" menu: a note, a link, a repository or a group. */
	let addOpen = $state(false);
	let addAnchor = $state<HTMLElement | null>(null);
	const tools = $derived<CanvasTool[]>([
		{ id: "add", label: "Add", icon: "plus", disabled: canvas.readOnly, expanded: addOpen || repoMenu.open, title: "Add a note, a link, a repository or a group" },
		{ id: "upload", label: "Upload", icon: "upload", primary: false, disabled: canvas.readOnly },
		{ id: "organize", label: "Organize…", icon: "grid", title: "Tidy the canvas by type or into islands", divider: true, disabled: canvas.readOnly || canvas.topLevel.length === 0 },
		{ id: "undo", label: "Undo", icon: "undo", iconOnly: true, title: undoTitle, divider: true, disabled: canvas.readOnly || !canvas.history.undo },
		{ id: "redo", label: "Redo", icon: "redo", iconOnly: true, title: redoTitle, disabled: canvas.readOnly || !canvas.history.redo },
		// Mirrors turned off on this sheet are not drawn; this shows them, faded, to turn one on again.
		// Blocks archived once their projects were done: listed here to restore. Gone when there are none.
		...(archivedItems.length > 0 ? [{ id: "archived", label: `Archived (${archivedItems.length})`, icon: "archive", divider: true, expanded: archivedOpen, title: "The blocks archived once their projects were done" } satisfies CanvasTool] : []),
		...(canvas.host.setShowHidden && (canvas.hasHidden || canvas.host.showHidden) ? [{ id: "hidden", label: canvas.host.showHidden ? "Hide again" : "Show hidden", icon: "eye", divider: true, title: canvas.host.showHidden ? "Stop drawing the blocks turned off on this sheet" : "Draw the blocks turned off on this sheet, faded" } satisfies CanvasTool] : []),
	]);

	/** What the "Add" menu adds. Its keyboard shortcuts stay as they were. */
	function add(kind: "note" | "link" | "repo" | "group") {
		addOpen = false;
		// The toolbar's blocks go to a free place in view, not where a canvas menu was last opened.
		canvas.addAt = null;
		if (kind === "note") canvas.addNote();
		else if (kind === "link") canvas.linkDialogOpen = true;
		else if (kind === "group") canvas.addGroup();
		else {
			repoAnchor = root?.querySelector<HTMLElement>("[data-tool='add']") ?? null;
			repoMenu.toggle();
		}
	}

	function tool(id: string) {
		canvas.addAt = null;
		if (id === "add") {
			addAnchor = root?.querySelector<HTMLElement>("[data-tool='add']") ?? null;
			addOpen = !addOpen;
			return;
		}
		if (id === "archived") {
			archivedAnchor = root?.querySelector<HTMLElement>("[data-tool='archived']") ?? null;
			archivedOpen = !archivedOpen;
			return;
		}
		if (id === "undo") canvas.undo();
		else if (id === "redo") canvas.redo();
		else if (id === "organize") canvas.openOrganize();
		else if (id === "hidden") canvas.host.setShowHidden?.(!canvas.host.showHidden);
		else if (id === "block") canvas.addNote();
		else if (id === "upload") fileInput?.click();
		else if (id === "link") canvas.linkDialogOpen = true;
		else if (id === "repo") {
			repoAnchor = root?.querySelector<HTMLElement>("[data-tool='repo']") ?? null;
			repoMenu.toggle();
		} else if (id === "context") canvas.addGroup();
	}

	/** The file chooser is open for the canvas menu's "Upload files…". */
	let choosing = false;

	/**
	 * The canvas menu's Add entries: the block goes where the menu was opened (`canvas.addAt`). A note or a group is
	 * added at once; a link, a repository or files first ask, and the point waits for the answer.
	 */
	function addHere(kind: "note" | "link" | "repo" | "group" | "upload") {
		const at = canvas.addAt ?? undefined;
		if (kind === "note") canvas.addNote(at);
		else if (kind === "group") canvas.addGroup(at);
		else if (kind === "link") canvas.linkDialogOpen = true;
		else if (kind === "repo") {
			repoAnchor = addPoint ?? null;
			repoMenu.show();
		} else {
			choosing = true;
			fileInput?.click();
		}
	}

	/** The canvas menu closed: unless what was chosen still needs the point, it goes. */
	function canvasMenuClosed() {
		canvas.canvasMenu = null;
		if (!canvas.linkDialogOpen && !repoMenu.open && !choosing) canvas.addAt = null;
	}

	/** The point on screen the canvas menu's Add entries are for, while one of them waits for an answer. */
	const addScreen = $derived.by(() => {
		const at = canvas.addAt;
		if (!at) return null;
		const { x, y, zoom } = canvas.viewport;
		return { x: at.x * zoom + x, y: at.y * zoom + y };
	});

	/** After the menu put a block on the canvas the keys belong to the canvas again (Delete, the arrows). */
	async function fromRepoMenu(work: Promise<void>) {
		await work;
		if (!repoMenu.open) root?.focus({ preventScroll: true });
	}

	// The menu belongs to someone who can edit: it goes when the canvas turns read-only under it.
	$effect(() => {
		if (canvas.readOnly && repoMenu.open) repoMenu.close();
	});

	/** A block being pulled out of a group: its title, and what letting go would do. */
	const ghost = $derived.by(() => {
		const extract = canvas.extract;
		if (!extract) return null;
		const over = extract.over ? canvas.byId.get(extract.over) : null;
		// Over the group it came from (for a block deep in nested groups, the outermost one): nothing would change.
		const home = !!over && canvas.dropTargetId === null;
		return {
			...extract,
			tone: home ? ("idle" as const) : ("drop" as const),
			hint: home ? "Drag it outside the group to take it out" : over ? `Release to move it into ${canvas.titleOf(over)}` : "Release to take it out onto the canvas",
		};
	});

	/** Blocks dragged off the canvas onto a project's row in the sidebar: the project letting go there links them into. */
	const linkTarget = $derived(canvas.projectDropId ? (canvas.projects.find((project) => project.id === canvas.projectDropId) ?? null) : null);

	// ── Projects: link, unlink ─────────────────────────────────────────
	const menu = $derived(canvas.projectMenu);
	const choices = $derived(canvas.projectChoices);
	const menuWhat = $derived(menu ? (menu.ids.length === 1 ? "this block" : `these ${menu.ids.length} blocks`) : "");
	function filesChosen(event: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(event.currentTarget.files ?? [])];
		// Cleared so choosing the same file again fires `change`.
		event.currentTarget.value = "";
		const at = canvas.addAt ?? undefined;
		choosing = false;
		canvas.addAt = null;
		if (files.length) void canvas.addFiles(files, at);
	}

	/** The file chooser was closed without a pick. */
	function filesCancelled() {
		choosing = false;
		canvas.addAt = null;
	}

	const selected = $derived(canvas.contextualSelection);
	/** "Show on sheet" for what is selected, when there is another sheet this person may change. */
	const sheetActions = $derived(!canvas.readOnly && canvas.selection.size > 0 && canvas.otherSheets.length > 0 ? [{ id: "show-on-sheet", label: "Show on sheet", menu: true, expanded: !!canvas.sheetMenu }] : []);
	/** With nothing selected a spec, a project and a chat message start from the pinned blocks alone (the API adds them). */
	const pinnedCount = $derived(canvas.pinned.filter((block) => !block.parent).length);
	const summary = $derived(
		(selected.length ? selected.map((block) => canvas.titleOf(block)).join(", ") : pinnedCount ? `No selection · uses ${pinnedCount} pinned` : "Start from instructions alone") +
			(selected.length && pinnedCount ? ` · ${pinnedCount} pinned` : ""),
	);

	// ── Organize ────────────────────────────────────────────────────────
	const DISTANCES: OrganizeDistanceChoice[] = [
		{ value: 60, label: "Close" },
		{ value: 120, label: "Near" },
		{ value: 240, label: "Far" },
	];
	const plan = $derived(canvas.organizePlan);

	// ── Where the bars along the bottom go ─────────────────────────────
	/**
	 * The tools hold the bottom-left corner and the zoom the bottom-right one; the selection bar is centred between
	 * them or, where the three do not fit in a row, centred above them. Neither moves the other.
	 */
	let toolbarWidth = $state(0);
	let toolbarHeight = $state(0);
	let zoomWidth = $state(0);
	let zoomHeight = $state(0);
	let barWidth = $state(0);
	/** Where the tools take the whole edge (a phone), zoom goes above them. */
	const zoomLifted = $derived(width > 0 && toolbarWidth + zoomWidth + 12 + 28 > width);
	const zoomBottom = $derived(zoomLifted ? 14 + toolbarHeight + 8 : 14);
	/** Centred, the bar needs the wider of its two neighbours free on both sides. */
	const lifted = $derived(width > 0 && barWidth + 2 * (Math.max(toolbarWidth, zoomWidth) + 14 + 12) > width);
	const barBottom = $derived(!lifted ? 14 : zoomLifted ? zoomBottom + zoomHeight + 8 : 14 + toolbarHeight + 8);

	/** The canvas menu hangs from an invisible point where the right-click was. */
	let menuPoint = $state<HTMLElement | null>(null);
	/** Where the repository picker opened from the canvas menu hangs: the menu itself is gone by then. */
	let addPoint = $state<HTMLElement | null>(null);
	const moving = $derived(canvas.drag !== null || canvas.extract !== null);
	/** The runner is offline (or the connection lagging): nothing here can be changed, and the pointer says so. Panning and zooming still work. */
	const offline = $derived(canvas.offline);
	const cursor = $derived(offline ? "not-allowed" : moving ? "grabbing" : canvas.mode === "hand" || canvas.spaceHeld ? "grab" : "default");
	/** What is on screen while the runner is away, for the pill's tooltip. */
	const offlineDetail = $derived(
		canvas.showingSnapshot
			? "This is the last synced copy of the canvas. It can be edited again when the runner is back."
			: canvas.sync === "unavailable"
				? "There is no copy of the canvas to show until the runner is back."
				: "Changes are not saved until the runner is back.",
	);
	/** What the chip beside the controls says. Not while the runner is offline: the pill at the top of the canvas says that, and only that. */
	const status = $derived.by((): { text: string; tone: "plain" | "busy" } | null => {
		if (offline) return null;
		if (canvas.sync === "connecting") return { text: "Connecting…", tone: "busy" };
		if (canvas.sync === "unavailable") return { text: "Canvas unavailable", tone: "plain" };
		if (canvas.showingSnapshot || canvas.host.snapshot) return { text: "Read-only · last synced copy", tone: "plain" };
		if (canvas.refreshing) return { text: "Reconnecting…", tone: "busy" };
		if (canvas.host.readOnly) return { text: "Read-only", tone: "plain" };
		return null;
	});

	// Blocks that size to their content are measured, so edges, the marquee and culling know their height.
	const observed = new Map<string, Element>();
	const observer =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver((entries) => {
					for (const entry of entries) {
						const el = entry.target as HTMLElement;
						const id = el.dataset.bid;
						const height = el.offsetHeight;
						if (id && height > 0 && canvas.heights.get(id) !== height) canvas.heights.set(id, height);
					}
				});

	$effect(() => {
		const root = layer;
		const mounted = new Set(canvas.visible.map((block) => block.id));
		if (!root || !observer) return;
		void tick().then(() => {
			for (const [id, el] of observed) {
				if (mounted.has(id) && el.isConnected) continue;
				observer.unobserve(el);
				observed.delete(id);
			}
			for (const el of root.querySelectorAll<HTMLElement>(":scope > [data-bid]")) {
				const id = el.dataset.bid;
				if (!id || observed.has(id)) continue;
				observed.set(id, el);
				observer.observe(el);
			}
		});
	});

	$effect(() => () => observer?.disconnect());
</script>

<svelte:window bind:innerWidth={windowWidth} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	bind:this={root}
	use:canvasGestures={canvas}
	role="application"
	aria-label="Workspace canvas"
	tabindex="-1"
	data-canvas
	data-sync={canvas.sync}
	data-mode={canvas.mode}
	data-canvas-offline={offline ? "" : undefined}
	data-expanded={canvas.expanded ? (overlay ? "overlay" : "full") : undefined}
	class="relative flex h-full w-full overflow-hidden bg-bg text-fg outline-none"
>
	<!-- The canvas itself. An opened block lies over it; the canvas keeps its width. -->
	<div bind:this={area} class="relative h-full min-w-0 flex-1 overflow-hidden" bind:clientWidth={width} bind:clientHeight={height} data-canvas-area>
		<!-- `touch-action` stops at a scrolling element, and blocks have those inside: every descendant says it again, so a finger on a block's text drags the block instead of being taken by the browser. -->
		<div
			data-canvas-surface
			class={["canvas-dots absolute inset-0 touch-none select-none overflow-hidden [&_*]:touch-none", offline ? "[&_*]:cursor-not-allowed!" : moving && "[&_*]:cursor-grabbing!"]}
			style="cursor:{cursor};background-position:{canvas.viewport.x}px {canvas.viewport.y}px;background-size:{20 * canvas.viewport.zoom}px {20 * canvas.viewport.zoom}px"
		>
			<div
				bind:this={layer}
				data-canvas-layer
				class="absolute left-0 top-0 h-px w-px origin-top-left"
				style="transform:translate({canvas.viewport.x}px,{canvas.viewport.y}px) scale({canvas.viewport.zoom})"
			>
				<EdgeLayer edges={canvas.edges} />
				{#each canvas.visible as block (block.id)}
					<CanvasBlock {canvas} {block} />
				{/each}
				{#if ghost}
					<DropGhost x={ghost.x} y={ghost.y} width={ghost.w} height={ghost.h} title={ghost.title} hint={ghost.hint} tone={ghost.tone} />
				{/if}
			</div>
		</div>

		<!-- Other people: what they have selected, and where their pointer is. -->
		{#each canvas.people as person (person.key)}
			{#each person.outlines as outline (outline.id)}
				<span
					class="pointer-events-none absolute z-[4] rounded-[14px] border-2"
					style="left:{outline.x - 4}px;top:{outline.y - 4}px;width:{outline.w + 8}px;height:{outline.h + 8}px;border-color:{person.tint}"
					aria-hidden="true"
				></span>
			{/each}
		{/each}
		{#each canvas.people as person (person.key)}
			{#if person.cursor}
				<span data-presence-cursor={person.name}><PresenceCursor x={person.cursor.x} y={person.cursor.y} name={person.name} colorClass={person.color} /></span>
			{/if}
		{/each}

		{#if canvas.marquee}
			<Marquee x={canvas.marquee.x} y={canvas.marquee.y} width={canvas.marquee.w} height={canvas.marquee.h} />
		{/if}

		<!-- `--edge-*`: room the workspace frame asks for at the top corners (its "show sidebar" buttons). The pointer mode is top left; what the canvas has to say about itself is top right. -->
		<div bind:clientHeight={controlsHeight} class="pointer-events-none absolute left-[calc(14px+var(--edge-left,0px))] right-[calc(14px+var(--edge-right,0px))] top-[14px] z-20 flex flex-wrap items-center justify-between gap-[8px]">
			<div bind:this={modeEl} class={["transition-opacity duration-100", modeYields ? "pointer-events-none opacity-0" : "pointer-events-auto"]} data-canvas-mode-switch={modeYields ? "yielding" : ""} inert={modeYields}>
				<ModeSwitch mode={canvas.mode} onchange={(mode) => canvas.setMode(mode)} />
			</div>
			{#if status}
				<div class="flex items-center gap-[7px] rounded-[8px] border border-line-soft bg-surface-3 px-[9px] py-[6px] font-mono text-[10.5px] text-fg-3" role="status" data-canvas-status={status.tone}>
					{#if status.tone === "busy"}<Spinner size={9} />{/if}{status.text}
				</div>
			{/if}
		</div>

		{#if offline}
			<!-- Top centre, and red: the banner above the page is easy to miss; this one is where the work is. Under the controls where they take the whole edge. -->
			<div class="pointer-events-none absolute inset-x-[14px] z-20 flex justify-center" style="top:{pillTop}px">
				<span class="pointer-events-auto max-w-full" bind:clientHeight={offlineHeight} data-canvas-status="offline" data-canvas-offline-pill><CanvasOfflinePill detail={offlineDetail} /></span>
			</div>
		{/if}

		{#if lost}
			<!-- Every block is off screen: the way back, where the offline pill would be (under it while it shows). -->
			<div class="pointer-events-none absolute inset-x-[14px] z-20 flex justify-center" style="top:{offline ? pillTop + offlineHeight + 8 : pillTop}px" in:fade={{ duration: 120 }}>
				<span class="pointer-events-auto flex max-w-full" data-canvas-lost><LostViewPill class="max-w-full" onnearest={() => canvas.goToNearest()} onfit={() => canvas.fit()} /></span>
			</div>
		{/if}

		{#if linkTarget}
			<div class="pointer-events-none absolute left-[14px] top-1/2 z-20 max-w-[min(320px,calc(100%-28px))] -translate-y-1/2 rounded-[9px] border border-accent bg-surface-4 px-[11px] py-[8px] text-[12px] leading-[1.4] text-fg shadow-toolbar" role="status" data-project-drop-hint>
				Release to link {canvas.drag?.ids.size === 1 ? "it" : `${canvas.drag?.ids.size ?? 0} blocks`} into <b class="font-semibold">{linkTarget.title}</b>
			</div>
		{/if}

		<!-- The tools hold the bottom-left corner. Nothing else is in their flow: what appears and goes beside or above them (the selection bar) never moves them. -->
		<div class="pointer-events-none absolute bottom-[14px] left-[14px] z-20 flex max-w-[calc(100%-28px)]" bind:clientWidth={toolbarWidth} bind:clientHeight={toolbarHeight} data-canvas-toolbar>
			<CanvasToolbar {tools} ontool={tool} class="max-w-full overflow-x-auto" />
		</div>
		<!-- Zoom holds the bottom-right corner; where the tools take the whole edge (a phone) it goes above them. -->
		<div class="pointer-events-none absolute right-[14px] z-20 flex" style="bottom:{zoomBottom}px" bind:clientWidth={zoomWidth} bind:clientHeight={zoomHeight} data-canvas-zoom>
			<ZoomControl class="pointer-events-auto" zoom={canvas.viewport.zoom} onzoomin={() => canvas.zoomIn()} onzoomout={() => canvas.zoomOut()} onreset={() => canvas.resetZoom()} onfit={() => canvas.fit()} />
		</div>
		<!-- The selection bar. Always centred: between the tools and zoom where there is room, floating above them where there is not. A project's page shows only its unsynced edits there. -->
		{#if bar || !canvas.host.container}
			<div class="pointer-events-none absolute inset-x-[14px] z-20 flex justify-center" style="bottom:{barBottom}px" data-canvas-selection-bar={lifted ? "above" : "beside"}>
				<div class="flex w-max max-w-full flex-col items-center gap-[8px]" bind:clientWidth={barWidth}>
					{#if bar}
						{@render bar()}
					{:else}
						<SelectionBar
							count={selected.length}
							total={pinnedCount}
							{summary}
							disabled={canvas.readOnly}
							actions={sheetActions}
							onaction={(id, anchor) => id === "show-on-sheet" && canvas.openSheetMenu([...canvas.selection], anchor)}
							oncreate={() => (selected.length ? canvas.host.createSpec(selected) : canvas.host.createSpec([], true))}
							onstart={() => (selected.length ? canvas.host.createSpec(selected, false, "direct") : canvas.host.createSpec([], true, "direct"))}
						/>
					{/if}
				</div>
			</div>
		{/if}

		{#if canvas.canvasMenu}
			<span bind:this={menuPoint} class="pointer-events-none absolute h-0 w-0" style="left:{canvas.canvasMenu.x}px;top:{canvas.canvasMenu.y}px" aria-hidden="true"></span>
		{/if}
		{#if addScreen}
			<span bind:this={addPoint} class="pointer-events-none absolute h-0 w-0" style="left:{addScreen.x}px;top:{addScreen.y}px" aria-hidden="true" data-add-point></span>
		{/if}

		<UploadDropzone visible={canvas.filesOver} hint="Images become image blocks. Other files become file blocks." />
	</div>

	{#if canvas.expanded}
		<!-- Over the canvas, not beside it: a panel on a scrim, or the whole canvas where that would be too narrow. The frame's corner buttons stay clear of it. -->
		<div class="contents" data-expand-pane={overlay ? "overlay" : "full"} style="--expand-edge-left:var(--edge-left,0px);--expand-edge-right:var(--edge-right,0px)">
			<ExpandOverlay {canvas} variant={overlay ? "overlay" : "full"} />
		</div>
	{/if}

	<input bind:this={fileInput} type="file" multiple hidden tabindex="-1" aria-label="Upload files to the canvas" data-canvas-upload onchange={filesChosen} oncancel={filesCancelled} />
</div>

{#if addOpen && addAnchor}
	<Menu anchor={addAnchor} placement="top-start" width={200} label="Add" onclose={() => (addOpen = false)}>
		<MenuItem onselect={() => add("note")}><span data-add="note">Note</span></MenuItem>
		<MenuItem onselect={() => add("link")}><span data-add="link">Link</span></MenuItem>
		<MenuItem onselect={() => add("repo")}><span data-add="repo">Repository</span></MenuItem>
		<MenuItem onselect={() => add("group")}><span data-add="group">Group</span></MenuItem>
	</Menu>
{/if}

{#if canvas.comments.open}
	{@const open = canvas.comments.open}
	{@const threads = canvas.comments.threadsOfBlock(open.blockId)}
	{@const mine = canvas.host.user.id}
	<Popover anchor={open.anchor} placement="bottom-end" width={340} label="Comments" onclose={() => (canvas.comments.open = null)}>
		<div class="flex max-h-[60vh] flex-col gap-[16px] overflow-y-auto p-[12px]" data-comments-for={open.blockId}>
			{#each threads as thread (thread.id)}
				<CommentThread
					comments={thread.comments.filter((c) => !c.deleted).map((c) => ({ id: c.id, author: c.author?.name ?? "Someone who left", when: relativeTime(c.createdAt), body: c.body, edited: !!c.editedAt, removable: c.author?.id === mine }))}
					resolved={thread.resolved}
					resolvedBy={thread.resolvedBy?.name}
					canWrite={!canvas.readOnly}
					draft={canvas.comments.drafts[thread.id] ?? ""}
					busy={canvas.comments.busy?.endsWith(thread.id) ?? false}
					ondraft={(text) => (canvas.comments.drafts = { ...canvas.comments.drafts, [thread.id]: text })}
					onreply={() => void canvas.comments.reply(thread.id)}
					onresolve={(resolved) => void canvas.comments.setResolved(thread.id, resolved)}
					ondelete={(id) => void canvas.comments.remove(id)}
				/>
			{/each}
			{#if !canvas.readOnly}
				<CommentThread
					comments={[]}
					canWrite
					draft={canvas.comments.drafts[`new:${open.blockId}`] ?? ""}
					busy={canvas.comments.busy === `start:new:${open.blockId}`}
					ondraft={(text) => (canvas.comments.drafts = { ...canvas.comments.drafts, [`new:${open.blockId}`]: text })}
					onreply={() => void canvas.comments.startThread({ kind: "block", blockId: open.blockId }, `new:${open.blockId}`)}
				/>
			{:else if threads.length === 0}
				<span class="text-[12.5px] text-fg-4">No comments on this block.</span>
			{/if}
			{#if canvas.comments.error}<span class="text-[12px] text-red-text" role="alert">{canvas.comments.error}</span>{/if}
		</div>
	</Popover>
{/if}

{#if canvas.blockMenu}
	{@const menuBlock = canvas.byId.get(canvas.blockMenu.blockId)}
	{#if menuBlock}
		<Menu anchor={canvas.blockMenu?.anchor ?? null} placement="bottom-end" width={220} label="More block actions" onclose={() => (canvas.blockMenu = null)}>
			{#each canvas.actionsFor(menuBlock).filter((a) => a.overflow) as action, i (action.id)}
				<!-- The destructive entry is set apart from the rest. -->
				{#if action.tone === "danger" && i > 0}<MenuDivider />{/if}
				<MenuItem tone={action.tone} onselect={() => canvas.runAction(menuBlock.id, action.id)}><span data-block-menu={action.id}>{action.label}</span></MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}

{#if canvas.canvasMenu && menuPoint}
	<Menu anchor={menuPoint} placement="bottom-start" width={236} label="Canvas" onclose={canvasMenuClosed}>
		<MenuItem disabled={canvas.readOnly} onselect={() => addHere("note")}><span data-canvas-command="add-note">Add note</span></MenuItem>
		<MenuItem disabled={canvas.readOnly} onselect={() => addHere("link")}><span data-canvas-command="add-link">Add link…</span></MenuItem>
		<MenuItem disabled={canvas.readOnly} onselect={() => addHere("repo")}><span data-canvas-command="add-repo">Add repository…</span></MenuItem>
		<MenuItem disabled={canvas.readOnly} onselect={() => addHere("group")}><span data-canvas-command="add-group">Add group</span></MenuItem>
		<MenuItem disabled={canvas.readOnly} onselect={() => addHere("upload")}><span data-canvas-command="upload">Upload files…</span></MenuItem>
		<MenuDivider />
		<MenuItem disabled={canvas.readOnly || canvas.topLevel.length === 0} onselect={() => canvas.openOrganize()}><span data-canvas-command="organize">Organize…</span></MenuItem>
		<MenuDivider />
		<MenuItem disabled={canvas.readOnly || !canvas.history.undo} onselect={() => canvas.undo()}><span class="flex w-full justify-between gap-[12px]" data-canvas-command="undo">{canvas.history.undo ? `Undo ${canvas.history.undo}` : "Undo"}<kbd class="font-mono text-[10.5px] text-fg-4">{UNDO_KEYS}</kbd></span></MenuItem>
		<MenuItem disabled={canvas.readOnly || !canvas.history.redo} onselect={() => canvas.redo()}><span class="flex w-full justify-between gap-[12px]" data-canvas-command="redo">{canvas.history.redo ? `Redo ${canvas.history.redo}` : "Redo"}<kbd class="font-mono text-[10.5px] text-fg-4">{REDO_KEYS}</kbd></span></MenuItem>
		<MenuDivider />
		<MenuItem disabled={canvas.topLevel.length === 0} onselect={() => canvas.selectAll()}><span data-canvas-command="select-all">Select all</span></MenuItem>
		<MenuItem onselect={() => canvas.fit()}><span data-canvas-command="fit">Fit to screen</span></MenuItem>
	</Menu>
{/if}

{#if canvas.pendingOrganize && plan}
	<OrganizeDialog
		mode={canvas.pendingOrganize.mode}
		distance={canvas.pendingOrganize.distance}
		distances={DISTANCES}
		summary={organizeSummary(plan, canvas.pendingOrganize.mode)}
		before={plan.before}
		after={plan.after}
		moves={plan.moves.length}
		onmode={(mode) => canvas.setOrganize({ mode })}
		ondistance={(distance) => canvas.setOrganize({ distance })}
		onapply={() => canvas.applyOrganize()}
		oncancel={() => canvas.cancelOrganize()}
	/>
{/if}

{#if canvas.linkDialogOpen}
	<LinkDialog {canvas} />
{/if}

{#if repoMenu.open}
	<Popover anchor={repoAnchor} placement={repoAnchor === addPoint ? "bottom-start" : "top-start"} width={348} padding={0} gap={10} label="Add a repository" onclose={() => repoMenu.close()}>
		<RepoPicker
			items={repoMenu.items}
			query={repoMenu.query}
			loading={repoMenu.loading}
			activeId={repoMenu.activeId}
			busyId={repoMenu.busyId}
			error={repoMenu.error}
			canCreate={repoMenu.canCreate}
			creating={repoMenu.creating}
			newName={repoMenu.newName}
			createBusy={repoMenu.createBusy}
			canConnect={repoMenu.canConnect}
			onquery={(value) => repoMenu.setQuery(value)}
			onactive={(id) => repoMenu.setActive(id)}
			onpick={(id) => void fromRepoMenu(repoMenu.pick(id))}
			oncreateopen={() => repoMenu.openCreate()}
			oncreateclose={() => repoMenu.closeCreate()}
			onnewname={(value) => (repoMenu.newName = value)}
			oncreate={() => void fromRepoMenu(repoMenu.create())}
			onconnect={() => void repoMenu.connect()}
		/>
	</Popover>
{/if}

{#if canvas.pendingMove}
	{@const move = canvas.pendingMove}
	{#if move.groups.length}
		<ConfirmDialog
			title={move.groups.length === 1 ? `Put the group "${move.groups[0]}" inside "${move.title}"?` : `Put ${move.groups.length} groups inside "${move.title}"?`}
			body={`${NESTING}${move.ids.length > move.groups.length ? `\n\nThe other ${plural(move.ids.length - move.groups.length)} you dragged ${move.ids.length - move.groups.length === 1 ? "moves" : "move"} in as well.` : ""}`}
			confirmLabel="Nest anyway"
			onconfirm={() => canvas.confirmMove()}
			oncancel={() => canvas.cancelMove()}
		/>
	{:else}
		<ConfirmDialog
			title={`Move ${move.ids.length} block(s) into "${move.title}"?`}
			body="They leave the canvas and live inside this group. Projects that linked them keep the link."
			confirmLabel="Move into group"
			onconfirm={() => canvas.confirmMove()}
			oncancel={() => canvas.cancelMove()}
		/>
	{/if}
{/if}

{#if canvas.pendingGroup}
	{@const pending = canvas.pendingGroup}
	<ConfirmDialog
		title={pending.groups.length === 1 ? `Put the group "${pending.groups[0]}" inside a new group?` : `Put ${pending.groups.length} groups inside a new group?`}
		body={NESTING}
		confirmLabel="Nest anyway"
		onconfirm={() => canvas.confirmGroup()}
		oncancel={() => canvas.cancelGroup()}
	/>
{/if}

{#if canvas.pendingExtract}
	{@const out = canvas.pendingExtract}
	<ConfirmDialog
		title={`Take "${out.title}" out of "${out.fromTitle}"?`}
		body={out.to
			? `It moves into "${out.toTitle}" instead.${out.nesting ? `\n\n${NESTING}` : ""}`
			: "It becomes a block on the canvas again, where you let it go. Projects that linked it keep the link."}
		confirmLabel={out.nesting ? "Nest anyway" : out.to ? "Move it" : "Take out"}
		onconfirm={() => canvas.confirmExtract()}
		oncancel={() => canvas.cancelExtract()}
	/>
{/if}

{#if canvas.sheetMenu}
	{@const count = canvas.sheetMenu?.ids.length ?? 0}
	<Menu anchor={canvas.sheetMenu?.anchor ?? null} placement="bottom-start" width={236} label="Show on sheet" onclose={() => (canvas.sheetMenu = null)}>
		<span class="px-[8px] pb-[3px] pt-[5px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">SHOW {count === 1 ? "IT" : `${count} BLOCKS`} ON</span>
		{#each canvas.otherSheets as sheet (sheet.docId)}
			<MenuItem onselect={() => void canvas.showOnSheet(sheet, canvas.sheetMenu?.ids ?? [])}><span class="block truncate" data-show-on-sheet={sheet.id ?? "first"}>{sheet.name}</span></MenuItem>
		{/each}
	</Menu>
{/if}

{#if menu}
	<Menu anchor={menu?.anchor ?? null} placement="bottom-start" width={264} label="Projects" onclose={() => canvas.closeProjectMenu()}>
		{#if menu.from === "badge"}
			<!-- From the badge: where the block went. Each project opens; a done one also links its pull requests. -->
			{#if choices.active.length}
				<span class="px-[8px] pb-[3px] pt-[5px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">IN PROJECTS</span>
				{#each choices.active as project (project.id)}
					<MenuItem onselect={() => canvas.host.openContainer(project.id, project.slug)}>
						<span class="flex min-w-0 flex-1 items-baseline gap-[8px]" data-project-open={project.id}>
							<span class="min-w-0 flex-1 truncate">{project.title}</span>
							<span class="shrink-0 text-[11.5px] text-fg-4" data-project-status>{project.statusLabel}</span>
						</span>
					</MenuItem>
				{/each}
			{/if}
			{#if choices.done.length}
				{#if choices.active.length}<MenuDivider />{/if}
				<span class="px-[8px] pb-[3px] pt-[5px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">DONE IN</span>
				{#each choices.done as project (project.id)}
					<MenuItem onselect={() => canvas.host.openContainer(project.id, project.slug)}>
						<span class="flex min-w-0 flex-1 items-baseline gap-[8px]" data-project-open={project.id}>
							<span class="min-w-0 flex-1 truncate">{project.title}</span>
							<span class="shrink-0 text-[11.5px] text-green" data-project-status>{project.statusLabel}</span>
						</span>
					</MenuItem>
					{#each project.prs as pr (pr.url)}
						<a
							role="menuitem"
							href={pr.url}
							target="_blank"
							rel="noopener noreferrer"
							class="flex items-center gap-[9px] rounded-[7px] py-[6px] pl-[20px] pr-[8px] text-[12px] text-accent-link outline-none hover:bg-hover-3 focus-visible:bg-hover-3"
							data-project-pr={pr.number}
						>
							<span class="min-w-0 flex-1 truncate">PR #{pr.number} · {pr.state}</span>
							<span aria-hidden="true">↗</span>
						</a>
					{/each}
				{/each}
			{/if}
			{#if choices.archive}
				<MenuDivider />
				<MenuItem onselect={() => canvas.archive(menu.ids[0]!)}><span class="block truncate" data-block-archive>Archive note</span></MenuItem>
			{/if}
			{#if choices.unlink.length}
				<MenuDivider />
				{#each choices.unlink as project (project.id)}
					<MenuItem disabled={canvas.linkBusy} onselect={() => void canvas.unlinkFrom(project.id, menu.ids)}><span class="block truncate" data-project-unlink={project.id}>Unlink from {project.title}</span></MenuItem>
				{/each}
			{/if}
		{:else if canvas.projects.every((project) => project.closed)}
			<span class="px-[8px] py-[7px] text-[12px] leading-[1.45] text-fg-4" data-project-menu-empty>No project yet. “Create spec →” or “Work →” starts one from the blocks you select.</span>
		{:else}
			{#if choices.link.length}
				<span class="px-[8px] pb-[3px] pt-[5px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">LINK {menuWhat.toUpperCase()} INTO</span>
				{#each choices.link as project (project.id)}
					<MenuItem disabled={canvas.linkBusy} onselect={() => void canvas.linkTo(project.id, menu.ids)}><span class="block truncate" data-project-link={project.id}>{project.title}</span></MenuItem>
				{/each}
			{/if}
			{#if choices.unlink.length}
				{#if choices.link.length}<MenuDivider />{/if}
				<span class="px-[8px] pb-[3px] pt-[5px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">LINKED INTO</span>
				{#each choices.unlink as project (project.id)}
					<MenuItem disabled={canvas.linkBusy} onselect={() => void canvas.unlinkFrom(project.id, menu.ids)}><span class="block truncate" data-project-unlink={project.id}>Unlink from {project.title}</span></MenuItem>
				{/each}
			{/if}
		{/if}
	</Menu>
{/if}

{#if archivedOpen && archivedItems.length}
	<Popover anchor={archivedAnchor} placement="top-start" width={320} padding={8} maxHeight={360} label="Archived blocks" onclose={() => (archivedOpen = false)}>
		<ArchivedList items={archivedItems} onrestore={canvas.readOnly ? undefined : (id) => canvas.restore(id)} />
	</Popover>
{/if}

{#if canvas.pendingDelete}
	{@const doomed = canvas.pendingDelete}
	<ConfirmDialog
		title={doomed.title ? `Delete "${doomed.title}"?` : `Delete ${doomed.ids.length} blocks?`}
		body={`${doomed.inside > 0 ? `The ${plural(doomed.inside)} inside ${doomed.ids.length === 1 ? "it" : "them"} ${doomed.inside === 1 ? "goes" : "go"} too. ` : ""}Undo (${UNDO_KEYS}) brings ${doomed.ids.length === 1 && doomed.inside === 0 ? "it" : "them"} back, and the workspace history keeps every saved version.`}
		confirmLabel="Delete"
		tone="danger"
		onconfirm={() => canvas.confirmDelete()}
		oncancel={() => canvas.cancelDelete()}
	/>
{/if}

{#if canvas.pendingTake}
	{@const take = canvas.pendingTake}
	{@const inside = take.memberIds.length - take.ids.length}
	<ConfirmDialog
		title={take.title ? `Take "${take.title}" into the workspace?` : `Take ${take.ids.length} blocks into the workspace?`}
		body={takeDialogBody(take.title ? (inside > 0 ? `The group and the ${plural(inside)} inside it are` : "It is") : inside > 0 ? `They, and the ${plural(inside)} inside ${take.groups === 1 ? "the group" : "the groups"}, are` : "They are", take.files, take.linked)}
		confirmLabel="Take into workspace"
		busy={canvas.takeBusy}
		onconfirm={() => void canvas.confirmTake()}
		oncancel={() => canvas.cancelTake()}
	/>
{/if}
