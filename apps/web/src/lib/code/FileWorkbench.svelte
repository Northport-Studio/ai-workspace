<script lang="ts">
	/*
	 * Files of one root on paper: tree, path bar and a Monaco editor. Edits stay
	 * in the editor until "Save" (⌘/Ctrl+S) writes them through the API.
	 */
	import { untrack } from "svelte";
	import { Button, ConfirmDialog, cx, FilePathBar, FileTree, ImageViewer, PaperPane, Skeleton, Spinner, type FileTreeNode } from "@yard/shared/ui";
	import { useFiles } from "#lib/files/context.ts";
	import FileMenu from "#lib/files/FileMenu.svelte";
	import FilesViewMenu from "#lib/files/FilesViewMenu.svelte";
	import { fileView } from "#lib/files/view-options.svelte.ts";
	import CodeEditor from "./CodeEditor.svelte";
	import { rawFileUrl, rootLabel, type CodeRoot } from "./roots.ts";
	import { formatSize, WorkbenchState } from "./workbench.svelte.ts";

	interface Props {
		workspaceId: string;
		/** Which directory this is. One workbench per root: mount it under `{#key}` when the root can change. */
		root: CodeRoot;
		/** View-only: a viewer, an offline runner, or a reference clone. */
		readOnly: boolean;
		/** Why it is read-only, in a sentence. Reference clones explain themselves. */
		readOnlyReason?: string;
		/** A line above the files, e.g. the container's name. */
		title?: string;
		/** File to open first. */
		initialPath?: string | null;
		/** A file the address asks for (a link in the chat was followed), with the line to show; or, with `dir`, a folder to unfold. A new object opens it again. */
		target?: { path: string; line?: number; dir?: boolean } | null;
		toast?: (text: string, tone?: "default" | "error") => void;
		/** The open file gained or lost unsaved changes: whoever can take the workbench away should ask first. */
		ondirtychange?: (dirty: boolean) => void;
		/** A save clashed with someone else's change and both versions were kept: open that conflict's review. */
		onconflict?: (id: string) => void;
	}

	let { workspaceId, root, readOnly, readOnlyReason, title, initialPath = null, target = null, toast, ondirtychange, onconflict }: Props = $props();

	const bench = untrack(() => new WorkbenchState({ workspaceId, root, toast, initialPath, onconflict, conflicted: (path) => files?.conflicted(root, path) ?? false }));
	// Before `start`, so the file that was asked for is the first one opened.
	$effect(() => {
		const wanted = target;
		if (wanted) untrack(() => (wanted.dir ? bench.expand(wanted.path) : bench.show(wanted.path, wanted.line ?? null)));
	});
	$effect(() => untrack(() => bench.start()));

	// Reference clones are never edited, whoever is looking.
	const locked = $derived(readOnly || root.scope === "repo");
	const reason = $derived(!locked ? null : root.scope === "repo" ? "Reference clone · read-only. Changes are made in a project's worktree." : (readOnlyReason ?? "Read-only."));
	const KIND: Record<CodeRoot["scope"], string> = { workspace: "workspace file", container: "project file", worktree: "worktree file", repo: "reference clone" };
	const saveState = $derived(locked ? "read-only" : bench.saving ? "saving…" : bench.dirty ? "unsaved" : bench.file?.kind === "text" ? "saved" : "");

	$effect(() => {
		const dirty = bench.dirty;
		untrack(() => ondirtychange?.(dirty));
	});
	$effect(() => () => ondirtychange?.(false));

	/** Below this width the tree is a drawer over the editor (above Monaco's own layers) instead of a column beside it. */
	const NARROW = 560;
	let width = $state(0);
	let treeOpen = $state(false);
	const narrow = $derived(width > 0 && width < NARROW);
	// The narrow bar has room for the state only.
	const note = $derived(narrow ? saveState : [KIND[root.scope], saveState].filter(Boolean).join(" · "));

	function pick(path: string) {
		treeOpen = false;
		bench.reveal = null;
		bench.open(path);
	}

	function keydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
			event.preventDefault();
			if (!locked) void bench.save();
		}
	}

	const file = $derived(bench.file);

	// What a row can do besides being opened: onto a canvas, or between a project and the workspace.
	const files = useFiles();
	const nodes = $derived(files ? bench.nodes.map((node) => (node.dir ? node : { ...node, onCanvas: files.onCanvas(root, node.path) })) : bench.nodes);
	const busy = $derived.by(() => {
		const key = files?.busy;
		const prefix = files?.busyKey(root, "") ?? "";
		return key?.startsWith(prefix) ? key.slice(prefix.length) : null;
	});
	let menu = $state.raw<{ node: FileTreeNode; anchor: HTMLElement } | null>(null);
	const shownPath = $derived(bench.path ? `${rootLabel(root)}/${bench.path}` : rootLabel(root));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={width} onkeydown={keydown} data-file-workbench={root.scope} data-dirty={bench.dirty ? "true" : "false"}>
	<PaperPane flush path={title} class="flex-1">
		<div class="relative flex min-h-0 flex-1">
			{#if !narrow || treeOpen}
				<div class={cx("flex min-h-0 flex-none", narrow && "absolute inset-y-0 left-0 z-20 bg-paper shadow-menu")} data-workbench-tree>
					{#if bench.listing}
						<div class="flex w-[210px] flex-none items-start gap-[8px] border-r border-paper-line p-[14px] text-[12px] text-ink-4"><Spinner />Listing files…</div>
					{:else if bench.listError}
						<div class="flex w-[210px] flex-none flex-col items-start gap-[8px] border-r border-paper-line p-[14px] text-[12px] leading-[1.45] text-paper-red">
							{bench.listError}
							<button type="button" class="rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[3px] text-[11px] font-semibold text-ink-3 hover:bg-paper" onclick={() => void bench.loadFiles()}>Try again</button>
						</div>
					{:else if bench.files.length === 0}
						<div class="w-[210px] flex-none border-r border-paper-line p-[14px] text-[12px] text-ink-5">No files here yet.</div>
					{:else if nodes.length === 0}
						<div class="w-[210px] flex-none border-r border-paper-line p-[14px] text-[12px] leading-[1.45] text-ink-5" data-files-only-hidden>Only hidden files here. Show them from the “…” menu.</div>
					{:else}
						<div class="box-content w-[210px] flex-none overflow-auto border-r border-paper-line p-[8px]">
							<FileTree
								{nodes}
								{busy}
								selected={bench.path ?? ""}
								onselect={pick}
								ontoggle={(path) => bench.toggleDir(path)}
								onadd={files?.canEdit ? (path) => void files.addToCanvas({ root, path }) : undefined}
								onmenu={files ? (node, anchor) => (menu = { node, anchor }) : undefined}
							/>
						</div>
					{/if}
				</div>
			{/if}

			<div class="flex min-w-0 flex-1 flex-col">
				<FilePathBar path={shownPath} {note} dirty={bench.dirty}>
					{#snippet actions()}
						{#if narrow}
							<button type="button" class="flex-none rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[3px] font-sans text-[11px] font-semibold text-ink-3 hover:bg-paper" aria-expanded={treeOpen} onclick={() => (treeOpen = !treeOpen)}>Files</button>
						{/if}
						{#if bench.loading}<Spinner size={10} />{/if}
						<FilesViewMenu tone="paper" showHidden={fileView.showHidden} onshowhiddenchange={(value) => fileView.setShowHidden(value)} />
						{#if !locked && file?.kind === "text"}
							<Button variant="ink" size="xs" class="font-sans" loading={bench.saving} disabled={!bench.dirty} title="Save (⌘/Ctrl+S)" onclick={() => void bench.save()}>Save</Button>
						{/if}
					{/snippet}
				</FilePathBar>

				{#if reason}
					<div class="flex-none border-b border-paper-line bg-paper-fill/50 px-[12px] py-[6px] text-[11.5px] leading-[1.45] text-ink-4" data-workbench-readonly>{reason}</div>
				{/if}
				{#if bench.stale}
					<div class="flex flex-none items-center gap-[10px] border-b border-paper-line bg-paper-fill/50 px-[12px] py-[6px] text-[11.5px] leading-[1.45] text-paper-amber">
						<span class="min-w-0 flex-1">This file changed on disk while you were editing it. Saving overwrites that change.</span>
						<button type="button" class="flex-none rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[3px] text-[11px] font-semibold text-ink-3 hover:bg-paper" onclick={() => bench.reload()}>Load from disk</button>
					</div>
				{/if}

				<div class="relative flex min-h-0 flex-1 flex-col bg-paper-white">
					{#if bench.fileError}
						<p class="m-0 px-[14px] py-[12px] text-[12.5px] leading-[1.5] text-paper-red">{bench.fileError}</p>
					{:else if !file}
						{#if bench.loading || bench.listing}
							<div class="flex flex-col gap-[9px] px-[14px] py-[14px]" aria-busy="true">
								{#each [58, 44, 67, 36] as size (size)}<Skeleton tone="paper" width="{size}%" />{/each}
							</div>
						{:else}
							<p class="m-0 px-[14px] py-[12px] text-[12.5px] leading-[1.5] text-ink-5">{bench.files.length ? "Choose a file to open it." : "Nothing to open."}</p>
						{/if}
					{:else if file.kind === "text"}
						<CodeEditor value={bench.draft} path={file.path} line={bench.reveal?.path === file.path ? bench.reveal.line : undefined} readOnly={locked} theme="paper" onchange={(text) => bench.edit(text)} onsave={() => !locked && void bench.save()} />
					{:else if file.kind === "image"}
						<ImageViewer src={rawFileUrl(workspaceId, root, file.path)} name={file.path.split("/").pop() ?? file.path} zoom={1} />
					{:else}
						<div class="px-[14px] py-[12px] text-[12.5px] leading-[1.5] text-ink-4" data-workbench-notice={file.kind}>
							{#if file.kind === "binary"}
								This is a binary file ({formatSize(file.size)}). There is no text to edit.
							{:else}
								This file is too large to edit here ({formatSize(file.size)}). Open a terminal to work with it.
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>
	</PaperPane>
</div>

{#if menu && files}
	<FileMenu {files} {root} node={menu.node} anchor={menu.anchor} onclose={() => (menu = null)} />
{/if}

{#if bench.pendingPath}
	<ConfirmDialog
		title="Discard unsaved changes?"
		body={`${bench.path?.split("/").pop() ?? "This file"} has changes that are not saved. Opening another file drops them.`}
		confirmLabel="Discard changes"
		tone="danger"
		onconfirm={() => bench.confirmSwitch()}
		oncancel={() => bench.cancelSwitch()}
	/>
{/if}
