<script lang="ts">
	import { EmptyState } from "@yard/shared/ui";
	import { tick, untrack, type Snippet } from "svelte";
	import { fade } from "svelte/transition";
	import {
		AddMenu,
		ArchivedList,
		Button,
		Checkbox,
		Ground,
		SelectionBar,
		DialogBody,
		DialogFooter,
		DialogHeader,
		Modal,
		Select,
		TextField,
		CanvasOfflinePill,
		CanvasToolbar,
		ConfirmDialog,
		
		Icon,
		LostViewPill,
		Marquee,
		CommentThread,
		Menu,
		MenuDivider,
		MenuItem,
		Segmented, CANVAS_MODE_ITEMS, type CanvasMode,
		Popover,
		PresenceCursor,
		Picker,
		PickerNameForm,
		REPO_CONNECT,
		repoActions,
		repoRows,
		ShortcutSheet,
		Spinner,
		UploadDropzone,
		ZoomControl,
		type ArchivedItem,
		type SelectionAction,
	} from "@yard/shared/ui";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import CanvasBlock from "./CanvasBlock.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { CommentPeople } from "#lib/comments/comment-people.svelte.ts";
	import { canvasAttachmentHref, newThreadProps, threadProps } from "#lib/comments/thread-items.ts";
	import type { CanvasState } from "./canvas.svelte.ts";
	import ExpandOverlay from "./ExpandOverlay.svelte";
	import BoardSpecPanel from "./BoardSpecPanel.svelte";
	import BoardPrototypes from "./BoardPrototypes.svelte";
	import { SPEC_PANEL_WIDTH } from "./spec-blocks.svelte.ts";
	import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { snapGuides } from "./aids.svelte.ts";
	import { canvasGestures, UNDO_KEYS, REDO_KEYS } from "./gestures.ts";
	import { toolbarOf, type AddKind } from "./toolbar.svelte.ts";
	import { canvasSettings } from "./aids.svelte.ts";
	import LinkDialog from "./LinkDialog.svelte";
	import GatherDialog from "./GatherDialog.svelte";
	import StatDialogs from "./StatDialogs.svelte";
	import { MONITOR_KINDS } from "./monitor-blocks.svelte.ts";

	interface Props {
		canvas: CanvasState;
		/** The window is a phone's. */
		phone: boolean;
		/** The window is narrow: sidebars and panels lie over the page. */
		narrow: boolean;
		/** A project's page brings its own selection bar (and what goes above it); it is placed where the workspace's goes. */
		bar?: Snippet;
		/** After the tools in the toolbar row: a project's title and menu. */
		heading?: Snippet;
		/** The view tabs, first in the toolbar row (Board · Files, or a project's views). */
		tabs?: Snippet;
		/** Before the zoom control, at the right end of the toolbar row: the Canvas/List switch. */
		end?: Snippet;
		/** The tab as a list, laid over the canvas area: the toolbar, the selection bar and the dialogs stay as they are. */
		list?: Snippet;
		/** One line between the toolbar and the board (or its list): what the tab has to say ("4 draft monitors on this tab"). */
		notice?: Snippet;
		/** A board: its tabs stay at the left and the tools, the Canvas/List switch and zoom are together at the right. */
		toolsRight?: boolean;
		/**
		 * A board's request field: it takes the selection bar's place while blocks are selected (`requestOpen` shows it
		 * with nothing selected), and the selection's other actions (Pin, Frame, Show on sheet) are in "More" over it.
		 */
		request?: Snippet;
		requestOpen?: boolean;
		/** A phone shows one bar for a selection ("2 selected", "Project…", "Remove", More): this opens the field over it. */
		onrequestopen?: () => void;
		/** "Start a project" and "Add to a chat…" on the selection's bar: the request field opens in that mode, the selection as its chips. */
		onrequestmode?: (mode: "work" | "ask") => void;
	}

	let { canvas, phone, narrow, bar, heading, tabs, end, list, notice, toolsRight = false, request, requestOpen = false, onrequestopen, onrequestmode }: Props = $props();
	let rowWidth = $state(0); // ui-state: measured width of the toolbar row
	/** A head at the left of a short row (a canvas beside the chat column): Select and Hand give their words up, so its name keeps the room. */
	const rowTight = $derived(toolsRight && rowWidth > 0 && rowWidth < 900);

	/** Who `@` offers in a block's comments: the members, read the first time its comments open. */
	const people = $derived(new CommentPeople(canvas.host.loadMembers ? () => canvas.host.loadMembers!() : undefined));
	$effect(() => {
		if (canvas.comments.open) people.ensure();
	});

	/** The delete dialog's "Delete the monitor too": off each time it opens. */
	let deleteMonitors = $state(false); // ui-state: the delete dialog's checkbox
	$effect(() => {
		if (canvas.pendingDelete) deleteMonitors = false;
	});

	let root = $state<HTMLDivElement>(); // ui-state: the root element
	let layer = $state<HTMLDivElement>(); // ui-state: the block layer's element
	let fileInput = $state<HTMLInputElement>(); // ui-state: the hidden file input's element
	/** The canvas area. */
	let width = $state(0); // ui-state: measured size
	let height = $state(0); // ui-state: measured size
	/** A narrow window (a phone, a narrow tablet): an opened block takes the whole canvas instead of a panel over it. */
	/** A canvas narrower than this (a project's, beside its spec) has no room for a panel with margins either. */
	const OVERLAY_MIN = 480;
	/** The workspace's selection bar on a narrow board: docked as a strip under the board instead of floating over it. */
	const docked = $derived(narrow && !canvas.host.container);
	const overlay = $derived(!narrow && (width === 0 || width >= OVERLAY_MIN));

	
	const plural = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
	/** Height of the offline pill while it shows: the "Nothing in view" pill goes under it. */
	let offlineHeight = $state(0); // ui-state: measured size
	/** Top centre, as the offline pill: beside the controls where there is room, under them where not. */
	const pillTop = 14;
	/** No block is on screen: offer the way back, once the press that took the view away has ended. */
	const lost = $derived(canvas.lost && !canvas.pressing && !canvas.expanded && !list);

	$effect(() => canvas.setSize(width, height));

	// The cursor mode sits in the corner where a block near the top-left opens its action bar, and the canvas's own
	// layer cannot paint over it: the switch makes way while the two would overlap (V and H still switch).
	let area = $state<HTMLDivElement>(); // ui-state: the canvas area's element
	// How far down the page frame the canvas itself starts (under a sheet's head, its Context row and the toolbar row):
	// a canvas tab's floating chat box (PageChat) stays below it, so it never covers the zoom or the tools.
	$effect(() => {
		const el = area;
		void width;
		void height;
		const frame = el?.closest<HTMLElement>("[data-content-frame]");
		if (!el || !frame) return;
		frame.style.setProperty("--canvas-top", `${Math.max(0, Math.round(el.getBoundingClientRect().top - frame.getBoundingClientRect().top))}px`);
		return () => frame.style.removeProperty("--canvas-top");
	});
	/** The pointer mode lives in the toolbar row above the board now: it never has to make way for a block. */
	const modeYields = false;

	// ── The toolbar (in the row above the board) and its keys ──────────
	const toolbar = $derived(toolbarOf(canvas));
	const repoMenu = $derived(toolbar.repoMenu);
	$effect(() => {
		const bar = toolbar;
		return untrack(() => bar.listen({ root: () => root, fileInput: () => fileInput }));
	});
	/** The toolbar's Add button, which the repository menu hangs from. */
	const repoAnchor = $derived(toolbar.anchor);
	const settings = $derived(canvasSettings());
	/** Guides a drag or a resize lines up with, in canvas px. Read in a derived of its own: one does not track state it created itself. */
	const snap = $derived(snapGuides(canvas));
	const guides = $derived(snap.guides);
	/** The toolbar's "Archived (N)" list. */
	const KIND: Record<string, string> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", mirror: "Shown from another sheet", chatlog: "Chat log", setup: "Setup", container: "Project", tree: "Tree", flow: "Flow", cron: "Cron monitor", insight: "Insight", environment: "Environment", spec: "Spec", prototype: "Prototype", stat: "Stat", report: "Report" };
	const archivedItems = $derived<ArchivedItem[]>(
		canvas.host.container ? [] : canvas.archived.map((block) => ({ id: block.id, title: canvas.titleOf(block), kind: KIND[block.type] ?? block.type, project: block.archived?.project, when: relativeTime(block.archived?.at) })),
	);
	$effect(() => {
		if (archivedItems.length === 0) toolbar.archivedOpen = false;
	});

	/** The Add menu's entries, shared by the toolbar's Add dropdown and the canvas menu so the two always match. */
	const ADD_ENTRIES: { kind: AddKind; label: string; command: string; keys?: string; divider?: boolean }[] = [
		{ kind: "note", label: "Note", command: "add-note", keys: KEYS.addNote },
		{ kind: "upload", label: "Upload files…", command: "upload", keys: KEYS.upload },
		{ kind: "link", label: "Link…", command: "add-link" },
		{ kind: "repo", label: "Repository…", command: "add-repo", keys: KEYS.connectRepo, divider: true },
		{ kind: "spec", label: "Spec", command: "add-spec" },
		// The workspace's monitors, behind a divider: each asks which one (or a name for a new one) before its block goes on.
		{ kind: "flow", label: "Flow…", command: "add-flow", divider: true },
		{ kind: "cron", label: "Cron monitor…", command: "add-cron" },
		{ kind: "insight", label: "Insight…", command: "add-insight" },
		{ kind: "environment", label: "Environment…", command: "add-environment" },
	];

	/** The file chooser is open for the canvas menu's "Upload files…". */
	let choosing = false;

	/**
	 * The canvas menu's Add entries: the block goes where the menu was opened (`canvas.addAt`). A note or a group is
	 * added at once; a link, a repository or files first ask, and the point waits for the answer.
	 */
	function addHere(kind: AddKind) {
		const at = canvas.addAt ?? undefined;
		if (kind === "note") canvas.addNote(at);
		else if (kind === "spec") canvas.specs.add({ at });
		else if (kind === "flow" || kind === "cron" || kind === "insight" || kind === "environment") canvas.monitors.ask(kind, at);
		else if (kind === "link") canvas.linkDialogOpen = true;
		else if (kind === "existing") canvas.gatherOpen = true;
		else if (kind === "repo") {
			toolbar.anchor = addPoint ?? null;
			repoMenu.show();
		} else {
			choosing = true;
			fileInput?.click();
		}
	}

	/** The canvas menu closed: unless what was chosen still needs the point, it goes. */
	function canvasMenuClosed() {
		canvas.canvasMenu = null;
		if (!canvas.linkDialogOpen && !canvas.gatherOpen && !repoMenu.open && !choosing && !canvas.monitors.pending) canvas.addAt = null;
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

	// The repository picker was asked for from outside the canvas (a step of Quick start).
	$effect(() => {
		if (canvas.toolRequest !== "repo") return;
		canvas.toolRequest = null;
		untrack(() => toolbar.connectRepo());
	});

	// The menu belongs to someone who can edit: it goes when the canvas turns read-only under it.
	$effect(() => {
		if (canvas.readOnly && repoMenu.open) repoMenu.close();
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
	/** The right-click menu's entries: a project's canvas has no spec blocks. */
	const menuEntries = $derived(ADD_ENTRIES.filter((entry) => entry.kind !== "spec" || !canvas.host.container));
	/** The spec whose panel is open. */
	const openSpec = $derived.by(() => {
		const block = canvas.specs.openId ? canvas.byId.get(canvas.specs.openId) : undefined;
		return block?.type === "spec" ? block : null;
	});
	const SPEC_PANEL = SPEC_PANEL_WIDTH;
	/** "Show on sheet" for what is selected, when there is another sheet this person may change. */
	const sheetActions = $derived([
		...(!canvas.readOnly && canvas.selection.size > 0 && canvas.otherSheets.length > 0 ? [{ id: "show-on-sheet", label: "Show on sheet", menu: true, expanded: !!canvas.sheetMenu }] : []),
		// Only repositories are selected: the agent can draft monitors from them.
		...(!canvas.readOnly && canvas.host.addMonitor && selected.length > 0 && selected.every((block) => block.type === "repo") ? [{ id: "draft-monitors", label: "Draft monitors", title: "The agent drafts flows, cron monitors and environments from these repositories" }] : []),
	]);
	function selectionAction(id: string, anchor: HTMLElement) {
		if (id === "show-on-sheet") canvas.openSheetMenu([...canvas.selection], anchor);
		else if (id === "draft-monitors") canvas.host.addMonitor?.(undefined, selected.flatMap((block) => (block.type === "repo" ? [block.repoId] : [])));
	}
	// The request field comes up once the press that selected a block is over: appearing under the pointer mid-press, it
	// would take the click meant for a button inside that block.
	let pressing = $state(false); // ui-state: a pointer press is under way
	let pressTimer: ReturnType<typeof setTimeout> | undefined;
	/** Longer than the pause between the clicks of a double-click. */
	const REQUEST_DELAY_MS = 350;
	let requestShown = $state(false); // ui-state: the request field is shown, once the press is over
	// The selection bar comes up for a selection even where the page has no request field (the Canvas app).
	const requestWanted = $derived(selected.length > 0 || (!!request && requestOpen));
	$effect(() => {
		if (!requestWanted) requestShown = false;
		else if (!pressing) requestShown = true;
	});

	const navPins = $derived(canvas.host.sidebarPins);
	/** One block selected: "Pin to the sidebar" lists it in the nav's Pinned section. */
	const navPinnable = $derived(navPins && selected.length === 1 ? selected[0]! : null);

	/** The selection's bar: Start a project, Add to a chat…, Pin (one block), Remove from sheet, and the rest in More. On a phone: Project… and Remove, the rest and Clear in More. */
	const dockActions = $derived<SelectionAction[]>([
		...(onrequestmode
			? [
					{ id: "project", label: "Start a project", short: "Project…", icon: "layers" as const, keep: true, title: "A new project with the selected blocks as its context", data: { "data-selection-project": "" } },
					{ id: "chat", label: "Add to a chat…", short: "Chat…", icon: "at-sign" as const, title: "Ask in a chat with the selected blocks", data: { "data-selection-chat": "" } },
				]
			: []),
		...(navPinnable ? [{ id: "pin-nav", label: navPins!.isPinned(navPinnable) ? "Unpin" : "Pin", icon: "pin" as const, title: navPins!.isPinned(navPinnable) ? "Unpin from the sidebar" : "Pin to the sidebar" }] : []),
		{ id: "remove", label: "Remove from sheet", short: "Remove", icon: "trash-2", danger: true, keep: true, title: "Linked items stay in the workspace", data: { "data-selection-remove": "" } },
		...sheetActions.map((action) => ({ id: action.id, label: action.label, title: action.title, more: true })),
	]);
	function dockAction(id: string, anchor: HTMLElement) {
		if (id === "remove") canvas.removeWithUndo([...canvas.selection]);
		else if (id === "project") onrequestmode?.("work");
		else if (id === "chat") onrequestmode?.("ask");
		else if (id === "request") onrequestopen?.();
		else if (id === "pin-nav" && navPinnable) navPins?.toggle({ id: navPinnable.id, type: navPinnable.type, title: canvas.titleOf(navPinnable) });
		else selectionAction(id, anchor);
	}
	/** With nothing selected a spec, a project and a chat message start from the instructions alone. */
	const summary = $derived(selected.length ? selected.map((block) => canvas.titleOf(block)).join(", ") : "Start from instructions alone");

	// ── Where the bar along the bottom goes ─────────────────────────────
	/** The selection bar sits at the bottom of the board, just above the bottom bar, centred in the room the chat panel leaves. */
	const barBottom = 14;

	/** The canvas menu hangs from an invisible point where the right-click was. */
	let menuPoint = $state<HTMLElement | null>(null); // ui-state: the canvas menu is open, hanging here
	/** Where a block was right-clicked, for its menu. */
	let blockPoint = $state<HTMLElement | null>(null); // ui-state: a block's menu is open, hanging here
	/** Where the repository picker opened from the canvas menu hangs: the menu itself is gone by then. */
	let addPoint = $state<HTMLElement | null>(null); // ui-state: the repository picker is open, hanging here
	const moving = $derived(canvas.drag !== null);
	/** The runner is offline (or the connection lagging): nothing here can be changed, and the pointer says so. Panning and zooming still work. */
	const offline = $derived(canvas.offline);
	const cursor = $derived(offline ? "not-allowed" : moving ? "grabbing" : canvas.mode === "hand" || canvas.spaceHeld ? "grab" : "default");
	/** What is on screen while the runner is away, for the pill's tooltip. */
	const offlineDetail = $derived(
		canvas.lagging
			? "The connection is lagging. Nothing can be changed until it recovers, so nothing typed is lost on the way."
			: canvas.showingSnapshot
			? "This is the last synced copy of the canvas. It can be edited again when the computer is back."
			: canvas.sync === "unavailable"
				? "There is no copy of the canvas to show until the computer is back."
				: "Changes are not saved until the computer is back.",
	);
	/** What the chip beside the controls says. Not while the runner is offline: the pill at the top of the canvas says that, and only that. */
	const status = $derived.by((): { text: string; tone: "plain" | "busy" } | null => {
		if (offline) return null;
		if (canvas.sync === "connecting") return { text: "Connecting…", tone: "busy" };
		if (canvas.sync === "unavailable") return { text: "Canvas unavailable", tone: "plain" };
		if (canvas.showingSnapshot || canvas.host.snapshot) return { text: "Read-only, last synced copy", tone: "plain" };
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
						if (id && height > 0) canvas.measured(id, height);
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
	class="relative flex h-full w-full flex-col overflow-hidden bg-bg text-fg outline-none"
>
	<!-- One toolbar row above the board: the view tabs, the pointer mode, the tools, a project's heading, what the board says about itself, zoom. -->
	<!-- On a phone: the view tabs and Select and Hand as icons, Add, and "…" for the rest (Fit and 100% too; a pinch zooms). It never clips. -->
	<div class={["flex flex-none items-center gap-1 border-b border-line bg-bg px-2", phone ? "h-14 overflow-hidden" : "h-12 overflow-x-auto"]} bind:clientWidth={rowWidth} data-canvas-topbar data-view-row data-no-clip={phone ? "canvas toolbar" : undefined} data-tap-region={phone ? "canvas toolbar" : undefined}>
		{#if tabs}
			<!-- Where the row is short of room (a project's six views on a phone) the tabs scroll sideways; the tools never do. -->
			<div class={["flex shrink overflow-x-auto", toolsRight ? "min-w-[180px]" : "min-w-[88px]", toolsRight && "h-full self-stretch"]} data-view-row-tabs>{@render tabs()}</div>
			{#if toolsRight}<span class="min-w-2 flex-1"></span>{:else}<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>{/if}
		{/if}
		<!-- Select and Hand are for the canvas: a list has no use for them. -->
		{#if !list}
			<div class="flex flex-none" data-canvas-mode-switch>
				<Segmented role="radio" variant="raised" label="Cursor mode" items={CANVAS_MODE_ITEMS} value={canvas.mode} compact={phone || rowTight} class={phone ? "border-none bg-transparent p-0" : ""} onchange={(mode) => canvas.setMode(mode as CanvasMode)} />
			</div>
			<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>
		{/if}
		<div class="flex flex-none" data-canvas-toolbar>
			<CanvasToolbar tools={phone ? toolbar.phoneTools : toolbar.tools} large={phone} ontool={(id) => toolbar.tool(id)} class="border-none bg-transparent p-0" />
		</div>
		{#if heading}<div class="flex flex-none">{@render heading()}</div>{/if}
		{#if !toolsRight || !tabs}<span class="min-w-2 flex-1"></span>{/if}
		{#if status}
			<div class="flex h-8 flex-none items-center gap-2 px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" role="status" data-canvas-status={status.tone}>
				{#if status.tone === "busy"}<Spinner size={14} />{/if}{status.text}
			</div>
		{/if}
		{#if end}<div class="flex flex-none" data-view-row-end>{@render end()}</div>{/if}
		<!-- A phone zooms with a pinch, and "…" has Fit and 100%. -->
		{#if !phone && !list}
			<div class="flex flex-none" data-canvas-zoom>
				<ZoomControl zoom={canvas.viewport.zoom} onzoomin={() => canvas.zoomIn()} onzoomout={() => canvas.zoomOut()} onreset={() => canvas.resetZoom()} onfit={() => canvas.fit()} />
			</div>
		{/if}
	</div>
	{#if notice}{@render notice()}{/if}
	<!-- The canvas itself. An opened block lies over it; the canvas keeps its width. -->
	<div class="relative flex min-h-0 flex-1">
	<div bind:this={area} class="relative h-full min-w-0 flex-1 overflow-hidden" bind:clientWidth={width} bind:clientHeight={height} data-canvas-area>
		<!-- Pane's ground (A49): the dot grid follows the pan and the zoom. Up and down on a block's scrolling body (`data-scroll`), gestures.ts scrolls its text. -->
		<Ground data-canvas-surface class="absolute! inset-0" viewport={canvas.viewport} grid={settings.grid} {cursor} forceCursor={offline ? "not-allowed" : moving ? "grabbing" : null}>
			<div
				bind:this={layer}
				data-canvas-layer
				class="absolute left-0 top-0 h-px w-px origin-top-left"
				style="transform:translate({canvas.viewport.x}px,{canvas.viewport.y}px) scale({canvas.viewport.zoom})"
			>
				{#each canvas.visible as block (block.id)}
					<CanvasBlock {canvas} {block} />
				{/each}
			</div>
		</Ground>

		<!-- Other people: what they have selected, and where their pointer is. -->
		{#each canvas.people as person (person.key)}
			{#each person.outlines as outline (outline.id)}
				<span
					class="pointer-events-none absolute z-[4] rounded-(--r-3) border-2"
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

		{#if list}
			<!-- The same blocks as a list, over the canvas: under the selection bar, which works from either view. -->
			<div class="absolute inset-0 z-[16] overflow-y-auto bg-bg" data-canvas-list data-scroll>{@render list()}</div>
		{/if}

		{#if canvas.marquee}
			<Marquee x={canvas.marquee.x} y={canvas.marquee.y} width={canvas.marquee.w} height={canvas.marquee.h} />
		{/if}

		{#if offline}
			<!-- Top centre, and red: the banner above the page is easy to miss; this one is where the work is. Under the controls where they take the whole edge. -->
			<div class="pointer-events-none absolute inset-x-[14px] z-20 flex justify-center" style="top:{pillTop}px">
				<span class="pointer-events-auto max-w-full" bind:clientHeight={offlineHeight} data-canvas-status="offline" data-canvas-offline-pill data-lagging={canvas.lagging ? "" : undefined}><CanvasOfflinePill detail={offlineDetail} {...canvas.lagging ? { text: "Connection lagging, read-only", tone: "warn" as const } : {}} /></span>
			</div>
		{/if}

		{#if lost}
			<!-- Every block is off screen: the way back, where the offline pill would be (under it while it shows). -->
			<div class="pointer-events-none absolute inset-x-[14px] z-20 flex justify-center" style="top:{offline ? pillTop + offlineHeight + 8 : pillTop}px" in:fade={{ duration: 120 }}>
				<span class="pointer-events-auto flex max-w-full" data-canvas-lost><LostViewPill class="max-w-full" onnearest={() => canvas.goToNearest()} onfit={() => canvas.fit()} /></span>
			</div>
		{/if}

		<!-- "N more" on an edge with blocks past it: it pans to the nearest of them. -->
		{#each [["right", "right-3 top-1/2 -translate-y-1/2", "chevron-right"], ["left", "left-3 top-1/2 -translate-y-1/2", "chevron-left"], ["bottom", "bottom-16 left-1/2 -translate-x-1/2", "chevron-down"], ["top", "left-1/2 top-3 -translate-x-1/2", "chevron-up"]] as const as [side, place, icon] (side)}
			{@const ids = canvas.offEdges[side]}
			<!-- On a short board (a phone with the terminal open) the side ones would sit under the selection bar: only top and bottom. -->
			{#if ids.length > 0 && !canvas.pressing && (side === "top" || side === "bottom" || canvas.size.h >= 480)}
				<button
					type="button"
					class="absolute z-[15] flex h-9 touch-none items-center gap-1.5 rounded-(--r-2) border border-line bg-(--panel) px-3 text-(length:--text-md)/(--lh) font-medium text-fg shadow-overlay hover:bg-(--hover) {place}"
					style={side === "right" ? "right:calc(12px + var(--chat-cover, 0px))" : undefined}
					aria-label="{ids.length} more {ids.length === 1 ? 'block' : 'blocks'} to the {side}: show the nearest"
					data-off-edge={side}
					onclick={() => canvas.revealBlock(ids[0]!)}
				>
					{ids.length} more<Icon name={icon} size={16} class="text-(--text-2)" />
				</button>
			{/if}
		{/each}

		{#if linkTarget}
			<div class="pointer-events-none absolute left-[14px] top-1/2 z-20 max-w-[min(320px,calc(100%-28px))] -translate-y-1/2 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2 text-(length:--text-md)/(--lh) text-fg shadow-overlay" role="status" data-project-drop-hint>
				Release to link {canvas.drag?.ids.size === 1 ? "it" : `${canvas.drag?.ids.size ?? 0} blocks`} into <b class="font-semibold">{linkTarget.title}</b>
			</div>
		{/if}

		<!-- The selection bar, at the bottom of the canvas: centred in it, or in the room left of the open chat panel (`--chat-cover`, set by the frame from the chat's mode and size). A project's page shows only its unsynced edits there. -->
		<!-- Not while a spec is open: its own footer has the next step, and a view has one primary button. -->
		{#if bar || (requestShown && !canvas.host.container && !docked && !openSpec && !canvas.prototypes.opened && !canvas.expanded)}
			<div class="pointer-events-none absolute z-20 flex justify-center" style="bottom:{barBottom}px;left:14px;right:calc(14px + var(--chat-cover, 0px))" data-canvas-selection-bar="beside">
				<div class={["flex flex-col items-center gap-[8px]", request && !bar ? "w-full max-w-[760px]" : "w-max max-w-full"]}>
					{#if bar}
						{@render bar()}
					{:else}
						{@render requestBar()}
					{/if}
				</div>
			</div>
		{/if}

		{#if canvas.blockMenuPoint}
			<!-- Where a block was right-clicked: its menu hangs from here, and so does a menu one of its entries opens. -->
			<span bind:this={blockPoint} class="pointer-events-none absolute h-0 w-0" style="left:{canvas.blockMenuPoint.x}px;top:{canvas.blockMenuPoint.y}px" aria-hidden="true" data-block-menu-point></span>
		{/if}
		{#if canvas.canvasMenu}
			<span bind:this={menuPoint} class="pointer-events-none absolute h-0 w-0" style="left:{canvas.canvasMenu.x}px;top:{canvas.canvasMenu.y}px" aria-hidden="true"></span>
		{/if}
		{#if addScreen}
			<span bind:this={addPoint} class="pointer-events-none absolute h-0 w-0" style="left:{addScreen.x}px;top:{addScreen.y}px" aria-hidden="true" data-add-point></span>
		{/if}

		<!-- Snap guides: the lines a dragged or resized block has lined up with (Alt drags freely). -->
		{#each guides as guide (`${guide.axis}${guide.at}`)}
			{@const { x, y, zoom } = canvas.viewport}
			<span
				class="pointer-events-none absolute z-[5] bg-accent"
				style={guide.axis === "x"
					? `left:${guide.at * zoom + x}px;top:${guide.from * zoom + y - 8}px;width:1px;height:${(guide.to - guide.from) * zoom + 16}px`
					: `top:${guide.at * zoom + y}px;left:${guide.from * zoom + x - 8}px;height:1px;width:${(guide.to - guide.from) * zoom + 16}px`}
				aria-hidden="true"
				data-snap-guide={guide.axis}
			></span>
		{/each}

		<UploadDropzone visible={canvas.filesOver} hint="Images become image blocks. Other files become file blocks." />
	</div>
		{#if openSpec}
			<!-- The opened spec: a panel along the right of the board, over it (the whole board where that would be too narrow). The board beside it stays usable: a block is pressed there to link it. -->
			<div class={["absolute inset-y-0 z-30 flex", overlay ? "max-w-full" : "inset-x-0"]} style={overlay ? `right:var(--chat-cover, 0px);width:min(100%, ${SPEC_PANEL}px)` : undefined} data-expand-pane="spec" data-spec-pane={openSpec.id}>
				{#key openSpec.id}<BoardSpecPanel {canvas} block={openSpec} variant={overlay ? "side" : "full"} />{/key}
			</div>
		{/if}
		<!-- A prototype's review covers the board (its own footer has the next step), and "New prototype" hangs from the Add button. -->
		<BoardPrototypes {canvas} />
	</div>

	{#if docked && requestShown && !openSpec && !canvas.prototypes.opened && !canvas.expanded}
		<!-- A narrow board: the request field is a strip across the bottom, right above the chat bar, never a card over the board. -->
		{#if phone && !requestOpen && onrequestopen}
			<!-- A phone: the one phone bulk bar along the bottom (as on Files), so the board keeps its height; Project… and Chat… open the field in their mode. -->
			<div class="relative z-20 h-14 flex-none" data-canvas-selection-bar="docked" data-board-request="closed">
				{#if canvas.readOnly}
					<SelectionBar variant="dock" label="Selected blocks" count={selected.length} actions={[{ id: "request", label: "Ask for something", short: "Ask…", keep: true, data: { "data-request-open": "" } }]} onaction={dockAction} onclear={() => canvas.select([])} />
				{:else}
					<SelectionBar variant="dock" label="Selected blocks" count={selected.length} actions={[...dockActions, { id: "request", label: "Ask for something", more: true }]} onaction={dockAction} onclear={() => canvas.select([])} />
				{/if}
			</div>
		{:else}
			<div class="relative z-20 flex max-h-[70%] flex-none flex-col overflow-y-auto border-t border-line bg-(--panel) p-2" data-canvas-selection-bar="docked">{@render requestBar()}</div>
		{/if}
	{/if}

	{#if canvas.expanded}
		<!-- Over the canvas, not beside it: a window, or the whole canvas where that would be too narrow. The frame's corner buttons stay clear of it. The window is moved to the end of <body> and carries `data-expand-pane` itself. -->
		<div class="contents" data-expand-pane={overlay ? undefined : "full"} style="--expand-edge-left:var(--edge-left,0px);--expand-edge-right:var(--edge-right,0px)">
			<ExpandOverlay {canvas} variant={overlay ? "overlay" : "full"} within={area} />
		</div>
	{/if}

	<input bind:this={fileInput} type="file" multiple hidden tabindex="-1" aria-label="Upload files to the canvas" data-canvas-upload onchange={filesChosen} oncancel={filesCancelled} />
</div>

<!-- The field waits for the press to be over, and a moment longer: a click or the second click of a double-click (which opens a block) must not land on it. -->
<svelte:window
	onpointerdown={() => {
		clearTimeout(pressTimer);
		pressing = true;
	}}
	onpointerup={() => {
		clearTimeout(pressTimer);
		pressTimer = setTimeout(() => (pressing = false), REQUEST_DELAY_MS);
	}}
	onpointercancel={() => (pressing = false)}
/>

{#snippet requestBar()}
	<!-- Only the field and the two pills take the pointer: the row the pills stand in is as wide as the field, and a block under its empty part must stay clickable. -->
	<div class="pointer-events-none flex w-full flex-col gap-1" data-board-request>
		{#if selected.length > 0 && !canvas.readOnly}
			<!-- One bar for what is selected: Start a project, Add to a chat…, Pin, Remove from sheet, More, Clear and how to select; the dock hangs at the foot of this box. Over the canvas it may reach past the field's width, so Shortcuts is not cut off. -->
			<div class="pointer-events-auto relative h-16 w-full" data-canvas-selection-dock>
				<SelectionBar
					variant="dock"
					class={docked ? "" : "max-w-[calc(100%+160px)]!"}
					label={`${selected.length} blocks selected`}
					count={selected.length}
					actions={dockActions}
					shortcuts="Select more with Shift-click, all with {formatKeys(KEYS.selectAll)}"
					onaction={dockAction}
					onclear={() => canvas.select([])}
				/>
			</div>
		{/if}
		<div class="pointer-events-auto">{@render request?.()}</div>
	</div>
{/snippet}


{#if toolbar.overflowOpen && toolbar.anchor}
	<Menu anchor={toolbar.anchor} placement="bottom-start" width={260} label="More tools" onclose={() => (toolbar.overflowOpen = false)}>
		{#each toolbar.overflow as tool (tool.id)}
			<MenuItem disabled={tool.disabled} onselect={() => toolbar.tool(tool.id)}>{tool.label}</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem onselect={() => ((toolbar.overflowOpen = false), canvas.zoomIn())}>Zoom in</MenuItem>
		<MenuItem onselect={() => ((toolbar.overflowOpen = false), canvas.zoomOut())}>Zoom out</MenuItem>
		<MenuItem onselect={() => ((toolbar.overflowOpen = false), canvas.fit())}>Fit to screen</MenuItem>
		<MenuItem onselect={() => ((toolbar.overflowOpen = false), canvas.resetZoom())}>Zoom to 100% ({Math.round(canvas.viewport.zoom * 100)}% now)</MenuItem>
	</Menu>
{/if}

{#if toolbar.addOpen && toolbar.anchor}
	<!-- One menu for everything a board can hold: a tile each, with one sentence on what it is. -->
	<Popover anchor={toolbar.anchor} placement="bottom-start" width={400} padding={0} maxHeight={640} label="Add to the canvas" onclose={() => (toolbar.addOpen = false)}>
		<AddMenu tiles={toolbar.tiles} disabled={canvas.readOnly} onadd={(id) => toolbar.add(id as AddKind)} />
	</Popover>
{/if}

{#if canvas.comments.open}
	{@const open = canvas.comments.open}
	{@const threads = canvas.comments.threadsOfBlock(open.blockId)}
	{@const mine = canvas.host.user.id}
	{@const members = people.or(canvas.members)}
	<Popover anchor={open.anchor} placement="bottom-end" width={340} label="Comments" onclose={() => (canvas.comments.open = null)}>
		<div class="flex max-h-[60vh] flex-col gap-[16px] overflow-y-auto p-[12px]" data-comments-for={open.blockId}>
			{#each threads as thread (thread.id)}
				<CommentThread {...threadProps(canvas.comments, thread, { members, me: mine, canWrite: !canvas.readOnly, self: open.blockId, href: canvasAttachmentHref(canvas.host) })} />
			{/each}
			{#if !canvas.readOnly}
				<CommentThread {...newThreadProps(canvas.comments, `new:${open.blockId}`, () => ({ kind: "block", blockId: open.blockId }), { members, me: mine, self: open.blockId, href: canvasAttachmentHref(canvas.host) })} />
			{:else if threads.length === 0}
				<EmptyState>No comments on this block.</EmptyState>
			{/if}
			{#if canvas.comments.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{canvas.comments.error}</span>{/if}
		</div>
	</Popover>
{/if}

{#if canvas.blockMenu}
	{@const menuBlock = canvas.byId.get(canvas.blockMenu.blockId)}
	{@const menuAnchor = canvas.blockMenu?.anchor ?? blockPoint ?? null}
	{#if menuBlock}
		<!-- One menu for a block, from its "…" or a right-click on it: the entries under a heading (a repo block's), the quick actions, the others, then the destructive one, each group set apart. -->
		{@const entries = canvas.menuActionsFor(menuBlock)}
		{@const sectioned = entries.some((entry) => entry.section)}
		<Menu anchor={menuAnchor} placement={canvas.blockMenu?.anchor ? "bottom-end" : "bottom-start"} width={sectioned ? 280 : 220} label="More block actions" onclose={() => (canvas.blockMenu = null)}>
			{#each entries as action, i (action.id)}
				{@const previous = entries[i - 1]}
				{#if previous && (action.tone === "danger" || (!!action.section && action.section !== previous.section) || (!!previous.section && !action.section) || (!action.section && !!action.overflow && !previous.overflow))}<MenuDivider />{/if}
				{#if action.section && action.section !== previous?.section}<span class="px-2.5 pb-0.5 pt-1.5 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)" data-block-menu-section={action.section}>{action.section}</span>{/if}
				<MenuItem tone={action.tone} disabled={action.disabled} onselect={() => canvas.runAction(menuBlock.id, action.id, menuAnchor ?? undefined)}>
					{#snippet leading()}{#if sectioned}<span class="grid w-4 flex-none place-items-center text-(--text-2)">{#if action.icon}<Icon name={action.icon} size={16} />{/if}</span>{/if}{/snippet}
					<span class="flex w-full min-w-0 items-center gap-3" data-block-menu={action.id}>
						<span class="min-w-0 flex-1 truncate">{action.label}</span>
						{#if action.hint}<span class={["max-w-[120px] flex-none truncate text-(length:--text-sm)/(--lh)", action.hintTone === "warn" ? "text-warn-text" : "text-(--text-2)", action.hintMono && "font-mono"]} title={action.hint} data-block-menu-hint>{action.hint}</span>{/if}
						{#if action.submenu}<Icon name="chevron-right" size={14} class="flex-none text-(--text-2)" />{/if}
					</span>
				</MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}

{#if canvas.canvasMenu && menuPoint}
	<Menu anchor={menuPoint} placement="bottom-start" width={236} label="Canvas" onclose={canvasMenuClosed}>
		<!-- The same Add entries as the toolbar's Add menu, in the same order; what they add goes where the menu was opened. -->
		{#each menuEntries as entry (entry.kind)}
			{#if entry.divider}<MenuDivider />{/if}
			<MenuItem disabled={canvas.readOnly} onselect={() => addHere(entry.kind)}><span class="flex w-full justify-between gap-[12px]" data-canvas-command={entry.command}>{entry.label}{#if entry.keys}<kbd aria-hidden="true" class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{formatKeys(entry.keys)}</kbd>{/if}</span></MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem disabled={canvas.readOnly || !canvas.history.undo} onselect={() => canvas.undo()}><span class="flex w-full justify-between gap-[12px]" data-canvas-command="undo">{canvas.history.undo ? `Undo ${canvas.history.undo}` : "Undo"}<kbd class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{UNDO_KEYS}</kbd></span></MenuItem>
		<MenuItem disabled={canvas.readOnly || !canvas.history.redo} onselect={() => canvas.redo()}><span class="flex w-full justify-between gap-[12px]" data-canvas-command="redo">{canvas.history.redo ? `Redo ${canvas.history.redo}` : "Redo"}<kbd class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{REDO_KEYS}</kbd></span></MenuItem>
		<MenuDivider />
		<MenuItem disabled={canvas.topLevel.length === 0} onselect={() => canvas.selectAll()}><span data-canvas-command="select-all">Select all</span></MenuItem>
		<MenuItem onselect={() => canvas.fit()}><span data-canvas-command="fit">Fit to screen</span></MenuItem>
	</Menu>
{/if}

{#if toolbar.hotkeys.sheetOpen}
	<ShortcutSheet groups={toolbar.hotkeys.listing} onclose={() => (toolbar.hotkeys.sheetOpen = false)} />
{/if}

{#if canvas.linkDialogOpen}
	<LinkDialog {canvas} />
{/if}

{#if canvas.gatherOpen}
	<GatherDialog {canvas} />
{/if}

<!-- "Add", then "Stat": the form, a stat's "Show as" and "Refresh" menus, and "Connect a database". -->
<StatDialogs {canvas} {phone} />

{#if repoMenu.open}
	<Popover anchor={repoAnchor} placement="bottom-start" width={420} padding={0} gap={10} label="Add a repository" onclose={() => repoMenu.close()}>
		<Picker
			inline
			search
			label="Repositories"
			items={repoRows(repoMenu.items)}
			query={repoMenu.query}
			placeholder="Search repositories…"
			loading={repoMenu.loading}
			loadingText="Loading repositories…"
			count
			activeId={repoMenu.activeId}
			busyId={repoMenu.busyId}
			error={repoMenu.error}
			empty={repoMenu.query.trim() ? `No repository matches “${repoMenu.query.trim()}”.` : "No repositories are connected to this organization yet."}
			actions={repoActions({ canCreate: repoMenu.canCreate, creating: repoMenu.creating, canConnect: repoMenu.canConnect, query: repoMenu.query, none: repoMenu.items.length === 0 })}
			onquery={(value) => repoMenu.setQuery(value)}
			onactive={(id) => repoMenu.setActive(id)}
			onchange={(id) => void fromRepoMenu(repoMenu.pick(id))}
			onaction={(id) => (id === REPO_CONNECT ? void repoMenu.connect() : repoMenu.openCreate())}
		>
			{#snippet emptyContent()}
				{#if repoMenu.canConnect}
					<div class="flex flex-col items-start gap-2 px-3.5 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)">
						<span>No repositories are connected to this organization yet. Connect one from GitHub to add it here.</span>
						<span data-repo-connect-empty><Button onclick={() => void repoMenu.connect()}><Icon name="github" size={16} />Connect a repository</Button></span>
					</div>
				{:else}
					<span class="px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">No repositories are connected to this organization yet.</span>
				{/if}
			{/snippet}
			{#snippet footer()}
				{#if repoMenu.canCreate && repoMenu.creating}
					<PickerNameForm label="Name of the new repository" value={repoMenu.newName} placeholder="new-repo-name" submit="Create" mono busy={repoMenu.createBusy} hint="A new private repository on GitHub, added to this board." cancelButton oninput={(value) => (repoMenu.newName = value)} onsubmit={() => void fromRepoMenu(repoMenu.create())} oncancel={() => repoMenu.closeCreate()} />
				{/if}
			{/snippet}
		</Picker>
	</Popover>
{/if}

{#if canvas.sheetMenu}
	{@const count = canvas.sheetMenu?.ids.length ?? 0}
	<Menu anchor={canvas.sheetMenu?.anchor ?? null} placement="bottom-start" width={236} label="Show on sheet" onclose={() => (canvas.sheetMenu = null)}>
		<span class="px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Show {count === 1 ? "it" : `${count} blocks`} on</span>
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
				<span class="px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">In projects</span>
				{#each choices.active as project (project.id)}
					<MenuItem onselect={() => canvas.host.openContainer(project.id, project.slug)}>
						<span class="flex min-w-0 flex-1 items-baseline gap-[8px]" data-project-open={project.id}>
							<span class="min-w-0 flex-1 truncate">{project.title}</span>
							<span class="shrink-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-project-status>{project.statusLabel}</span>
						</span>
					</MenuItem>
				{/each}
			{/if}
			{#if choices.done.length}
				{#if choices.active.length}<MenuDivider />{/if}
				<span class="px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Done in</span>
				{#each choices.done as project (project.id)}
					<MenuItem onselect={() => canvas.host.openContainer(project.id, project.slug)}>
						<span class="flex min-w-0 flex-1 items-baseline gap-[8px]" data-project-open={project.id}>
							<span class="min-w-0 flex-1 truncate">{project.title}</span>
							<span class="shrink-0 text-(length:--text-sm)/(--lh) text-ok-text" data-project-status>{project.statusLabel}</span>
						</span>
					</MenuItem>
					{#each project.prs as pr (pr.url)}
						<a
							role="menuitem"
							href={pr.url}
							target="_blank"
							rel="noopener noreferrer"
							class="flex min-h-8 items-center gap-2 rounded-(--r-2) py-1.5 pl-5 pr-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover) focus-visible:bg-(--hover)"
							data-project-pr={pr.number}
						>
							<span class="min-w-0 flex-1 truncate">PR #{pr.number}, {pr.state}</span>
							<Icon name="external-link" size={16} class="flex-none text-(--text-2)" />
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
			<span class="px-2 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-project-menu-empty>No project yet. Select blocks and press “New project”, or make one from a spec block.</span>
		{:else}
			{#if choices.link.length}
				<span class="px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Link {menuWhat} into</span>
				{#each choices.link as project (project.id)}
					<MenuItem disabled={canvas.linkBusy} onselect={() => void canvas.linkTo(project.id, menu.ids)}><span class="block truncate" data-project-link={project.id}>{project.title}</span></MenuItem>
				{/each}
			{/if}
			{#if choices.unlink.length}
				{#if choices.link.length}<MenuDivider />{/if}
				<span class="px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Linked into</span>
				{#each choices.unlink as project (project.id)}
					<MenuItem disabled={canvas.linkBusy} onselect={() => void canvas.unlinkFrom(project.id, menu.ids)}><span class="block truncate" data-project-unlink={project.id}>Unlink from {project.title}</span></MenuItem>
				{/each}
			{/if}
		{/if}
	</Menu>
{/if}

{#if toolbar.archivedOpen && toolbar.anchor && archivedItems.length}
	<Popover anchor={toolbar.anchor} placement="bottom-start" width={320} padding={8} maxHeight={360} label="Archived blocks" onclose={() => (toolbar.archivedOpen = false)}>
		<ArchivedList items={archivedItems} onrestore={canvas.readOnly ? undefined : (id) => canvas.restore(id)} />
	</Popover>
{/if}

{#if canvas.pendingDelete}
	{@const doomed = canvas.pendingDelete}
	<!-- Items of the workspace linked here are only taken off this canvas: they stay in the workspace. -->
	{@const linked = doomed.ids.filter((id) => { const b = canvas.byId.get(id); return !!b && canvas.isLinkedItem(b); }).length}
	{#if linked === doomed.ids.length}
		<ConfirmDialog
			title={doomed.title ? `Remove "${doomed.title}" from this canvas?` : `Remove ${doomed.ids.length} items from this canvas?`}
			body={`${doomed.ids.length === 1 ? "It stays" : "They stay"} in the workspace: in Uploads and in every doc or canvas that has ${doomed.ids.length === 1 ? "it" : "them"}. Undo (${UNDO_KEYS}) puts ${doomed.ids.length === 1 ? "it" : "them"} back here.`}
			confirmLabel="Remove"
			tone="danger"
			onconfirm={() => canvas.confirmDelete(false)}
			oncancel={() => canvas.cancelDelete()}
		/>
	{:else}
	<ConfirmDialog
		title={doomed.title ? `Delete "${doomed.title}"?` : `Delete ${doomed.ids.length} blocks?`}
		body={`${linked > 0 ? `${linked === 1 ? "One item linked from the workspace only leaves" : `${linked} items linked from the workspace only leave`} this canvas. ` : ""}${doomed.inside > 0 ? `The ${plural(doomed.inside)} inside ${doomed.ids.length === 1 ? "it" : "them"} ${doomed.inside === 1 ? "goes" : "go"} too. ` : ""}Undo (${UNDO_KEYS}) brings ${doomed.ids.length === 1 && doomed.inside === 0 ? "it" : "them"} back, and the workspace history keeps every saved version.${canvas.host.releaseRepo && doomed.ids.some((id) => canvas.byId.get(id)?.type === "repo") ? ` ${doomed.ids.length === 1 ? "The repository" : "A repository"} only leaves the canvas: it stays connected to the organization.` : ""}`}
		confirmLabel={deleteMonitors && doomed.monitors.length ? (doomed.monitors.length === 1 ? `Delete block and ${MONITOR_KINDS[doomed.monitors[0]!.type].noun}` : "Delete blocks and monitors") : "Delete"}
		tone="danger"
		onconfirm={() => canvas.confirmDelete(deleteMonitors)}
		oncancel={() => canvas.cancelDelete()}
	>
		{#if doomed.monitors.length}
			<!-- A monitor block stands for a monitor of the workspace: by default only the block goes, the monitor keeps running. -->
			<div class="flex flex-col gap-1.5" data-delete-monitors>
				<label class="flex items-center gap-2 text-(length:--text-md)/(--lh) text-fg">
					<Checkbox checked={deleteMonitors} label="Delete the monitor too" onchange={(on) => (deleteMonitors = on)} />
					{doomed.monitors.length === 1 ? `Also delete the ${MONITOR_KINDS[doomed.monitors[0]!.type].noun} "${doomed.monitors[0]!.title}"` : `Also delete the ${doomed.monitors.length} monitors: ${doomed.monitors.map((m) => m.title).join(", ")}`}
				</label>
				<span class="pl-8 text-(length:--text-sm)/(--lh) text-(--text-2)">{deleteMonitors ? "It stops running and its history goes. Undo brings back the block only." : "Otherwise it keeps running and stays under Monitors."}</span>
			</div>
		{/if}
	</ConfirmDialog>
	{/if}
{/if}

{#if canvas.monitors.pending}
	{@const adding = canvas.monitors.pending}
	{@const kind = MONITOR_KINDS[adding.kind]}
	{@const choices = canvas.monitors.choices(adding.kind)}
	<Modal width={460} label="Add {kind.noun}" sheet onclose={() => canvas.monitors.cancel()} data-add-monitor={adding.kind}>
		<DialogHeader title="Add {kind.noun === 'environment' ? 'an' : 'a'} {kind.noun}" description={choices.length ? `Put one of the workspace's on the canvas, or name a new one.` : `Name it; it is created in the workspace's monitors and shown here.`} />
		<DialogBody>
			{#if choices.length}
				<Select label="Which" value={adding.existing} options={[{ value: "", label: `A new ${kind.noun}` }, ...choices]} full onchange={(v) => canvas.monitors.pending && (canvas.monitors.pending = { ...canvas.monitors.pending, existing: v })} />
			{/if}
			{#if !adding.existing}
				<TextField label="Name" value={adding.name} placeholder={kind.fresh} mono={adding.kind === "environment"} autofocus oninput={(v) => canvas.monitors.pending && (canvas.monitors.pending = { ...canvas.monitors.pending, name: v })} onenter={() => void canvas.monitors.confirm()} />
			{/if}
			{#if adding.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{adding.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => canvas.monitors.cancel()}>Cancel</Button>
			<Button variant="primary" loading={adding.busy} onclick={() => void canvas.monitors.confirm()}>{adding.existing ? "Add to canvas" : `Create ${kind.noun}`}</Button>
		</DialogFooter>
	</Modal>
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
