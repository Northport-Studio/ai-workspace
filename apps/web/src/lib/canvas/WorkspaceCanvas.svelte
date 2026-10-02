<script lang="ts">
	import { tick } from "svelte";
	import { isContextual } from "@yard/shared/canvas";
	import { CanvasToolbar, ConfirmDialog, DropGhost, EdgeLayer, Marquee, ModeSwitch, Popover, PresenceCursor, RepoPicker, SelectionBar, Spinner, UploadDropzone, ZoomControl, type CanvasTool } from "@yard/shared/ui";
	import CanvasBlock from "./CanvasBlock.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import ExpandOverlay from "./ExpandOverlay.svelte";
	import { canvasGestures } from "./gestures.ts";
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
	let width = $state(0);
	let height = $state(0);

	$effect(() => canvas.setSize(width, height));

	const tools = $derived<CanvasTool[]>([
		{ id: "block", label: "+ Block", disabled: canvas.readOnly },
		{ id: "upload", label: "Upload", disabled: canvas.readOnly },
		{ id: "link", label: "Link", disabled: canvas.readOnly },
		{ id: "repo", label: "Repo", disabled: canvas.readOnly, expanded: repoMenu.open },
		{ id: "context", label: "Context", disabled: canvas.readOnly },
	]);

	function tool(id: string) {
		if (id === "block") canvas.addNote();
		else if (id === "upload") fileInput?.click();
		else if (id === "link") canvas.linkDialogOpen = true;
		else if (id === "repo") {
			repoAnchor = root?.querySelector<HTMLElement>("[data-tool='repo']") ?? null;
			repoMenu.toggle();
		} else if (id === "context") canvas.addSetup(id);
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

	/** A block being pulled out of a context: its title, and what letting go would do. */
	const ghost = $derived.by(() => {
		const extract = canvas.extract;
		const block = extract ? canvas.byId.get(extract.id) : null;
		if (!extract || !block) return null;
		const over = extract.over ? canvas.byId.get(extract.over) : null;
		const home = extract.over === extract.from;
		return {
			...extract,
			title: canvas.titleOf(block),
			tone: home ? ("idle" as const) : ("drop" as const),
			hint: home ? "Drag it outside the context to take it out" : over ? `Release to move it into ${canvas.titleOf(over)}` : "Release to put it on the canvas",
		};
	});

	function filesChosen(event: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(event.currentTarget.files ?? [])];
		// Cleared so choosing the same file again fires `change`.
		event.currentTarget.value = "";
		if (files.length) void canvas.addFiles(files);
	}

	const selected = $derived(canvas.contextualSelection);
	/** With nothing selected a spec starts from the whole canvas: every block that can be context (a context brings its own blocks along). */
	const everything = $derived(canvas.topLevel.filter(isContextual));
	const summary = $derived(selected.length ? selected.map((block) => canvas.titleOf(block)).join(", ") : everything.length ? "No selection · uses every block" : "Start from instructions alone");
	const moving = $derived(canvas.drag !== null || canvas.extract !== null);
	const cursor = $derived(moving ? "grabbing" : canvas.mode === "hand" || canvas.spaceHeld ? "grab" : "default");
	const status = $derived(
		canvas.sync === "connecting"
			? "Connecting…"
			: canvas.sync === "unavailable"
				? "Canvas unavailable"
				: canvas.host.snapshot
					? "Read-only · last synced copy"
					: canvas.host.readOnly
						? "Read-only"
						: null,
	);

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

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	bind:this={root}
	use:canvasGestures={canvas}
	bind:clientWidth={width}
	bind:clientHeight={height}
	role="application"
	aria-label="Workspace canvas"
	tabindex="-1"
	data-canvas
	data-sync={canvas.sync}
	data-mode={canvas.mode}
	class="relative h-full w-full overflow-hidden bg-bg text-fg outline-none"
>
	<!-- `touch-action` stops at a scrolling element, and blocks have those inside: every descendant says it again, so a finger on a block's text drags the block instead of being taken by the browser. -->
	<div
		data-canvas-surface
		class={["canvas-dots absolute inset-0 touch-none select-none overflow-hidden [&_*]:touch-none", moving && "[&_*]:cursor-grabbing!"]}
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

	<!-- `--edge-*`: room the workspace frame asks for at the top corners (its "show sidebar" buttons). -->
	<div class="pointer-events-none absolute left-[calc(14px+var(--edge-left,0px))] right-[calc(14px+var(--edge-right,0px))] top-[14px] z-20 flex flex-wrap-reverse items-center justify-end gap-[8px]">
		{#if status}
			<!-- Beside the controls, not in the top-left corner where a block's action bar opens. -->
			<div class="flex items-center gap-[7px] rounded-[8px] border border-line-soft bg-surface-3 px-[9px] py-[6px] font-mono text-[10.5px] text-fg-3" role="status" data-canvas-status>
				{#if canvas.sync === "connecting"}<Spinner size={9} />{/if}{status}
			</div>
		{/if}
		<ZoomControl class="pointer-events-auto" zoom={canvas.viewport.zoom} onzoomin={() => canvas.zoomIn()} onzoomout={() => canvas.zoomOut()} onreset={() => canvas.resetZoom()} onfit={() => canvas.fit()} />
		<ModeSwitch class="pointer-events-auto" mode={canvas.mode} onchange={(mode) => canvas.setMode(mode)} />
	</div>

	<div class="pointer-events-none absolute inset-x-[14px] bottom-[14px] z-20 flex flex-wrap items-end justify-between gap-[12px]">
		<CanvasToolbar {tools} ontool={tool} class="max-w-full overflow-x-auto" />
		<!-- A container is already a task: only the workspace canvas starts one, from a selection or (once it has loaded) from everything on it. -->
		{#if !canvas.host.container}
			<SelectionBar count={selected.length} total={everything.length} {summary} disabled={canvas.host.readOnly || canvas.sync !== "synced"} oncreate={() => (selected.length ? canvas.host.createSpec(selected) : canvas.host.createSpec(everything, true))} />
		{/if}
	</div>

	<ExpandOverlay {canvas} />

	<UploadDropzone visible={canvas.filesOver} hint="Images become image blocks. Other files become file blocks." />

	<input bind:this={fileInput} type="file" multiple hidden tabindex="-1" aria-label="Upload files to the canvas" data-canvas-upload onchange={filesChosen} />
</div>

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
			onquery={(value) => repoMenu.setQuery(value)}
			onactive={(id) => repoMenu.setActive(id)}
			onpick={(id) => void fromRepoMenu(repoMenu.pick(id))}
			oncreateopen={() => repoMenu.openCreate()}
			oncreateclose={() => repoMenu.closeCreate()}
			onnewname={(value) => (repoMenu.newName = value)}
			oncreate={() => void fromRepoMenu(repoMenu.create())}
		/>
	</Popover>
{/if}

{#if canvas.pendingMove}
	{@const move = canvas.pendingMove}
	<ConfirmDialog
		title={`Move ${move.ids.length} block(s) into "${move.title}"?`}
		body="They leave the workspace canvas and live inside this context. Containers that linked them keep the link."
		confirmLabel="Move into context"
		onconfirm={() => canvas.confirmMove()}
		oncancel={() => canvas.cancelMove()}
	/>
{/if}
