<script lang="ts">
	/* One root of the sidebar's Files section: its tree, and what a row there can do. */
	import { untrack } from "svelte";
	import { FileTree, Spinner, type FileTreeNode } from "@yard/shared/ui";
	import type { CodeRoot } from "#lib/code/roots.ts";
	import { OVERLAY_BELOW } from "#lib/state/layout.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import FileMenu from "./FileMenu.svelte";
	import { rowDrag } from "./row-drag.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		root: CodeRoot;
		/** The canvas this tree sits beside: a project's slug, or null for the workspace canvas. */
		canvas: string | null;
		label: string;
	}

	let { session, root, canvas, label }: Props = $props();

	const files = $derived(session.files);
	const tree = $derived(files.tree(root));
	$effect(() => tree.use());

	// The runner came back: what it has may have changed while it was away.
	let seen = false;
	$effect(() => {
		const online = session.runnerOnline;
		const current = tree;
		if (!seen) {
			seen = true;
			return;
		}
		if (online) untrack(() => current.refresh());
	});

	const nodes = $derived(tree.nodes((path) => files.onCanvas(root, path)));
	const busy = $derived.by(() => {
		const key = files.busy;
		const prefix = files.busyKey(root, "");
		return key?.startsWith(prefix) ? key.slice(prefix.length) : null;
	});

	let menu = $state.raw<{ node: FileTreeNode; anchor: HTMLElement } | null>(null);

	/** Where the sidebar lies over the page, it gets out of the way of what was just asked for. */
	function reveal() {
		if (window.innerWidth < OVERLAY_BELOW && session.layout.leftOpen) session.layout.toggleLeft();
	}

	function open(path: string) {
		reveal();
		files.showFile(root, path);
	}

	/** Back to the canvas: Delete and undo act on the block that was just added. */
	function focusCanvas() {
		document.querySelector<HTMLElement>("[data-canvas]")?.focus({ preventScroll: true });
	}

	/** A row was pressed: it may become a drag onto the canvas beside the tree. */
	function press(node: FileTreeNode, event: PointerEvent) {
		rowDrag.press(event, { root, path: node.path }, { canvas, live: () => (files.canvasVisible(canvas) ? files.liveCanvas(canvas) : null), onbegin: reveal, ondropped: focusCanvas, blockedReason: () => files.readOnlyReason });
	}

	async function add(path: string) {
		const added = await files.addToCanvas({ root, path }, { canvas });
		if (!added || !files.canvasVisible(canvas)) return;
		reveal();
		focusCanvas();
	}
</script>

<div class="flex min-w-0 flex-col" data-files-tree={root.scope} data-files-state={tree.listing ? "listing" : tree.error ? "error" : "listed"}>
	{#if tree.listing && tree.files.length === 0}
		<div class="flex items-center gap-[8px] px-[8px] py-[5px] text-[12px] text-fg-4"><Spinner size={10} />Listing files…</div>
	{:else if tree.error && tree.files.length === 0}
		<div class="flex flex-col items-start gap-[6px] px-[8px] py-[5px] text-[12px] leading-[1.45] text-fg-4" data-files-error={tree.errorCode ?? "error"}>
			{#if tree.errorCode === "runner_offline" || !session.runnerOnline}
				The runner is offline. Files show again when it is back.
			{:else}
				<span class="text-red-text">{tree.error}</span>
				<button type="button" class="rounded-[6px] border border-line-3 bg-transparent px-[8px] py-[2px] text-[11px] text-fg-2 hover:bg-hover-3" onclick={() => void tree.load()}>Try again</button>
			{/if}
		</div>
	{:else if tree.files.length === 0}
		<div class="px-[8px] py-[5px] text-[12px] text-fg-5">No files here yet.</div>
	{:else if nodes.length === 0}
		<div class="px-[8px] py-[5px] text-[12px] text-fg-5" data-files-only-hidden>Only hidden files here. Show them from the “…” menu.</div>
	{:else}
		<FileTree
			tone="dark"
			{label}
			{nodes}
			{busy}
			onselect={open}
			ontoggle={(path) => tree.toggleDir(path)}
			onadd={files.canEdit ? (path) => void add(path) : undefined}
			onmenu={(node, anchor) => (menu = { node, anchor })}
			onrowpointerdown={files.canEdit ? press : undefined}
			selection={tree.selected}
			onpick={(node, mods) => tree.pick(node.path, mods, nodes.map((row) => row.path))}
			ondelete={() => files.askRemove(root, [...tree.selected])}
			onclear={() => tree.clearSelection()}
		/>
		{#if tree.truncated}
			<span class="px-[8px] pt-[4px] text-[11px] leading-[1.45] text-fg-5">Only the first files are listed.</span>
		{/if}
		{#if !session.runnerOnline}
			<span class="px-[8px] pt-[4px] text-[11px] leading-[1.45] text-fg-5" data-files-stale>The runner is offline: this is the last listing.</span>
		{/if}
	{/if}
</div>

{#if menu}
	{@const current = menu}
	<FileMenu {files} {root} node={current.node} anchor={current.anchor} onopen={() => open(current.node.path)} onclose={() => (menu = null)} />
{/if}
