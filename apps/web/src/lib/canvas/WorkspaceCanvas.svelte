<script lang="ts">
	import { tick } from "svelte";
	import { isContextual, organizeSummary } from "@yard/shared/canvas";
	import {
		CanvasOfflinePill,
		CanvasToolbar,
		ConfirmDialog,
		DropGhost,
		EdgeLayer,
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
		ResizeHandle,
		SelectionBar,
		Spinner,
		UploadDropzone,
		ZoomControl,
		type CanvasTool,
		type OrganizeDistanceChoice,
		type SelectionAction,
	} from "@yard/shared/ui";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import CanvasBlock from "./CanvasBlock.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { EXPAND_MIN, type CanvasState } from "./canvas.svelte.ts";
	import ExpandOverlay from "./ExpandOverlay.svelte";
	import { canvasGestures, GROUP_KEYS, UNDO_KEYS, REDO_KEYS } from "./gestures.ts";
	import LinkDialog from "./LinkDialog.svelte";
	import { RepoMenuState } from "./repo-menu.svelte.ts";

	interface Props {
		canvas: CanvasState;
	}

	let { canvas }: Props = $props();

	let root = $state<HTMLDivElement>();
	let layer = $state<HTMLDivElement>();
	/** The toolbar's Repo button, which the repository menu hangs from. */
	let repoAnchor = $state<HTMLElement | null>(null);
	const repoMenu = $derived(new RepoMenuState(canvas));
	let fileInput = $state<HTMLInputElement>();
	/** The canvas area (the canvas without the expanded block's pane beside it). */
	let width = $state(0);
	let height = $state(0);
	/** The whole of it, pane included. */
	let outerWidth = $state(0);
	/** The window: below `SPLIT_FROM` (a phone, a narrow tablet) an expanded block takes the whole canvas instead of a side. */
	let windowWidth = $state(0);
	const SPLIT_FROM = 900;
	/** The canvas keeps at least this much beside the pane. */
	const CANVAS_MIN = 360;
	/** The repository explorer wants room for its tree, the file and its highlights side by side: it splits only where it gets that. */
	const EXPLORER_MIN = 720;
	const split = $derived((windowWidth === 0 || windowWidth >= SPLIT_FROM) && (outerWidth === 0 || outerWidth >= CANVAS_MIN + (canvas.expandKind === "repo" ? EXPLORER_MIN : EXPAND_MIN)));
	const paneMax = $derived(Math.max(EXPAND_MIN, outerWidth - CANVAS_MIN));
	const paneWidth = $derived(Math.min(canvas.expandWidths[canvas.expandKind], paneMax));
	let paneStart = 0;

	/** Said wherever a group is about to go inside a group. */
	const NESTING = "Groups inside groups are harder to follow: what is in the inner group no longer shows on the canvas, only its name. It works, and you can take it out again.";
	const plural = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
	const groupKeys = GROUP_KEYS;
	/** Below this width the top controls leave no room beside them: the offline pill goes under them, however many rows they take. */
	const PILL_BESIDE_FROM = 860;
	/** Height of the controls along the top edge (they wrap onto two rows on a phone). */
	let controlsHeight = $state(0);

	$effect(() => canvas.setSize(width, height));

	// A block opened in the pane stays in sight on the canvas beside it: once the pane has taken its room, the view
	// pans just enough to show it (and only then: after that the canvas is the person's to move).
	let revealed: string | null = null;
	$effect(() => {
		const id = canvas.expandedId;
		if (!id || !split) {
			revealed = null;
			return;
		}
		if (revealed === id) return;
		revealed = id;
		let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => canvas.revealBlock(id))));
		return () => cancelAnimationFrame(frame);
	});

	const undoTitle = $derived(canvas.history.undo ? `Undo ${canvas.history.undo} (${UNDO_KEYS})` : "Nothing to undo");
	const redoTitle = $derived(canvas.history.redo ? `Redo ${canvas.history.redo} (${REDO_KEYS})` : "Nothing to redo");
	/** The toolbar's "Add" menu: a note, a link, a repository or a group. */
	let addOpen = $state(false);
	let addAnchor = $state<HTMLElement | null>(null);
	const tools = $derived<CanvasTool[]>([
		{ id: "add", label: "Add", icon: "plus", disabled: canvas.readOnly, expanded: addOpen || repoMenu.open, title: "Add a note, a link, a repository or a group" },
		{ id: "upload", label: "Upload", icon: "upload", primary: false, disabled: canvas.readOnly },
		{ id: "organize", label: "Organize…", icon: "grid", title: "Tidy the canvas by type or into islands", divider: true, disabled: canvas.readOnly || canvas.topLevel.length === 0 },
		{ id: "undo", label: "Undo", icon: "undo", iconOnly: true, title: undoTitle, divider: true, disabled: canvas.readOnly || !canvas.history.undo },
		{ id: "redo", label: "Redo", icon: "redo", iconOnly: true, title: redoTitle, disabled: canvas.readOnly || !canvas.history.redo },
	]);

	/** What the "Add" menu adds. Its keyboard shortcuts stay as they were. */
	function add(kind: "note" | "link" | "repo" | "group") {
		addOpen = false;
		if (kind === "note") canvas.addNote();
		else if (kind === "link") canvas.linkDialogOpen = true;
		else if (kind === "group") canvas.addGroup();
		else {
			repoAnchor = root?.querySelector<HTMLElement>("[data-tool='add']") ?? null;
			repoMenu.toggle();
		}
	}

	function tool(id: string) {
		if (id === "add") {
			addAnchor = root?.querySelector<HTMLElement>("[data-tool='add']") ?? null;
			addOpen = !addOpen;
			return;
		}
		if (id === "undo") canvas.undo();
		else if (id === "redo") canvas.redo();
		else if (id === "organize") canvas.openOrganize();
		else if (id === "block") canvas.addNote();
		else if (id === "upload") fileInput?.click();
		else if (id === "link") canvas.linkDialogOpen = true;
		else if (id === "repo") {
			repoAnchor = root?.querySelector<HTMLElement>("[data-tool='repo']") ?? null;
			repoMenu.toggle();
		} else if (id === "context") canvas.addGroup();
	}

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
	/** Beside "Group" in the selection bar: the selection goes into a project from here. */
	const pinAction = $derived(canvas.selectionPinAction);
	const selectionActions = $derived<SelectionAction[]>([
		...(pinAction ? [{ id: pinAction.id, label: pinAction.label, title: pinAction.id === "pin" ? "Always include the selected blocks in the agent's context" : "Stop always including the selected blocks" }] : []),
		...(canvas.canLink && canvas.linkableSelection.length > 0 ? [{ id: "link", label: "Link to project", menu: true, expanded: menu?.from === "selection", title: "Link the selected blocks into a project" }] : []),
	]);
	function selectionAction(id: string, anchor: HTMLElement) {
		if (id === "pin" || id === "unpin") return canvas.setPinned([...canvas.selection], id === "pin");
		if (id !== "link") return;
		canvas.openProjectMenu(
			canvas.linkableSelection.map((block) => block.id),
			anchor,
			"selection",
		);
	}

	function filesChosen(event: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(event.currentTarget.files ?? [])];
		// Cleared so choosing the same file again fires `change`.
		event.currentTarget.value = "";
		if (files.length) void canvas.addFiles(files);
	}

	const selected = $derived(canvas.contextualSelection);
	/** With nothing selected a spec starts from the whole canvas: every block that can be context (a context brings its own blocks along). */
	const everything = $derived(canvas.topLevel.filter(isContextual));
	const pinnedCount = $derived(canvas.pinned.length);
	const summary = $derived(
		(selected.length ? selected.map((block) => canvas.titleOf(block)).join(", ") : everything.length ? "No selection · uses every block" : "Start from instructions alone") +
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
	/** The tools stay put in the bottom-left corner; the selection bar sits beside them or, where there is no room, above them. Neither moves the other. */
	let toolbarWidth = $state(0);
	let toolbarHeight = $state(0);
	let barWidth = $state(0);
	const lifted = $derived(width > 0 && toolbarWidth + barWidth + 12 + 28 > width);

	/** The canvas menu hangs from an invisible point where the right-click was. */
	let menuPoint = $state<HTMLElement | null>(null);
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
	bind:clientWidth={outerWidth}
	role="application"
	aria-label="Workspace canvas"
	tabindex="-1"
	data-canvas
	data-sync={canvas.sync}
	data-mode={canvas.mode}
	data-canvas-offline={offline ? "" : undefined}
	data-expanded={canvas.expanded ? (split ? "pane" : "full") : undefined}
	class="relative flex h-full w-full overflow-hidden bg-bg text-fg outline-none"
>
	<!-- The canvas itself. With a block expanded on a wide screen it shares the width with the pane beside it, and stays usable. -->
	<div class="relative h-full min-w-0 flex-1 overflow-hidden" bind:clientWidth={width} bind:clientHeight={height} data-canvas-area>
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

		<!-- `--edge-*`: room the workspace frame asks for at the top corners (its "show sidebar" buttons). Beside the pane the right corner is the pane's. -->
		<div
			bind:clientHeight={controlsHeight}
			class={["pointer-events-none absolute left-[calc(14px+var(--edge-left,0px))] top-[14px] z-20 flex flex-wrap-reverse items-center justify-end gap-[8px]", canvas.expanded && split ? "right-[14px]" : "right-[calc(14px+var(--edge-right,0px))]"]}
		>
			{#if status}
				<!-- Beside the controls, not in the top-left corner where a block's action bar opens. -->
				<div class="flex items-center gap-[7px] rounded-[8px] border border-line-soft bg-surface-3 px-[9px] py-[6px] font-mono text-[10.5px] text-fg-3" role="status" data-canvas-status={status.tone}>
					{#if status.tone === "busy"}<Spinner size={9} />{/if}{status.text}
				</div>
			{/if}
			<ZoomControl class="pointer-events-auto" zoom={canvas.viewport.zoom} onzoomin={() => canvas.zoomIn()} onzoomout={() => canvas.zoomOut()} onreset={() => canvas.resetZoom()} onfit={() => canvas.fit()} />
			<ModeSwitch class="pointer-events-auto" mode={canvas.mode} onchange={(mode) => canvas.setMode(mode)} />
		</div>

		{#if offline}
			<!-- Top centre, and red: the banner above the page is easy to miss; this one is where the work is. Under the controls where they take the whole edge. -->
			<div class="pointer-events-none absolute inset-x-[14px] z-20 flex justify-center" style="top:{width < PILL_BESIDE_FROM ? 14 + controlsHeight + 8 : 14}px">
				<span class="pointer-events-auto max-w-full" data-canvas-status="offline" data-canvas-offline-pill><CanvasOfflinePill detail={offlineDetail} /></span>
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
		<!-- Only the workspace canvas has the bar here: a project's page brings its own (it starts projects from that canvas, and takes blocks into the workspace). -->
		{#if !canvas.host.container}
			<div
				class="pointer-events-none absolute right-[14px] z-20 flex w-max max-w-[calc(100%-28px)] justify-end"
				style="bottom:{lifted ? 14 + toolbarHeight + 8 : 14}px"
				bind:clientWidth={barWidth}
				data-canvas-selection-bar={lifted ? "above" : "beside"}
			>
				<SelectionBar
					count={selected.length}
					total={everything.length}
					{summary}
					disabled={canvas.readOnly}
					groupable={canvas.groupableSelection.length}
					{groupKeys}
					ongroup={() => canvas.groupSelection()}
					actions={selectionActions}
					onaction={selectionAction}
					oncreate={() => (selected.length ? canvas.host.createSpec(selected) : canvas.host.createSpec(everything, true))}
					onstart={() => (selected.length ? canvas.host.createSpec(selected, false, "direct") : canvas.host.createSpec(everything, true, "direct"))}
				/>
			</div>
		{/if}

		{#if canvas.canvasMenu}
			<span bind:this={menuPoint} class="pointer-events-none absolute h-0 w-0" style="left:{canvas.canvasMenu.x}px;top:{canvas.canvasMenu.y}px" aria-hidden="true"></span>
		{/if}

		<UploadDropzone visible={canvas.filesOver} hint="Images become image blocks. Other files become file blocks." />
	</div>

	{#if canvas.expanded}
		{#if split}
			<!-- Beside the canvas, as the spec is beside a project's canvas: the handle between them resizes, and the width is remembered. -->
			<!-- The frame's top-right corner button (show the chat) is over the pane now: its header keeps clear of it. -->
			<div class="contents" data-expand-pane="pane" style="--expand-edge-right:var(--edge-right,0px)">
				<ResizeHandle direction="horizontal" side="left" size={6} strong label="Resize the expanded block" ondragstart={() => (paneStart = paneWidth)} ondrag={(delta) => canvas.setExpandWidth(Math.min(paneMax, paneStart - delta))} />
				<div class="relative h-full min-w-0 flex-none" style="width:{paneWidth}px">
					<ExpandOverlay {canvas} variant="pane" />
				</div>
			</div>
		{:else}
			<!-- Too narrow for both: the block takes the whole canvas, with a clear way back. -->
			<div class="contents" data-expand-pane="full" style="--expand-edge-left:var(--edge-left,0px);--expand-edge-right:var(--edge-right,0px)">
				<ExpandOverlay {canvas} variant="full" />
			</div>
		{/if}
	{/if}

	<input bind:this={fileInput} type="file" multiple hidden tabindex="-1" aria-label="Upload files to the canvas" data-canvas-upload onchange={filesChosen} />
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
		<Menu anchor={canvas.blockMenu.anchor} placement="bottom-end" width={220} label="More block actions" onclose={() => (canvas.blockMenu = null)}>
			{#each canvas.actionsFor(menuBlock).filter((a) => a.overflow) as action, i (action.id)}
				<!-- The destructive entry is set apart from the rest. -->
				{#if action.tone === "danger" && i > 0}<MenuDivider />{/if}
				<MenuItem tone={action.tone} onselect={() => canvas.runAction(menuBlock.id, action.id)}><span data-block-menu={action.id}>{action.label}</span></MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}

{#if canvas.canvasMenu && menuPoint}
	<Menu anchor={menuPoint} placement="bottom-start" width={236} label="Canvas" onclose={() => (canvas.canvasMenu = null)}>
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
	<Popover anchor={repoAnchor} placement="top-start" width={348} padding={0} gap={10} label="Add a repository" onclose={() => repoMenu.close()}>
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

{#if menu}
	<Menu anchor={menu.anchor} placement={menu.from === "selection" ? "top-end" : "bottom-start"} width={264} label="Projects" onclose={() => canvas.closeProjectMenu()}>
		{#if canvas.projects.length === 0}
			<span class="px-[8px] py-[7px] text-[12px] leading-[1.45] text-fg-4" data-project-menu-empty>No project yet. “Create spec →” or “Start working →” starts one from the blocks you select.</span>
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
