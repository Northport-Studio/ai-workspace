<script lang="ts">
	/*
	 * Files of one root on paper: a side bar with the tree or a search across
	 * the files (⌘/Ctrl+Shift+F), tabs of open files, a path bar and a Monaco
	 * editor (⌘/Ctrl+F finds in the file). ⌘/Ctrl+P opens a file by name and
	 * ⌘/Ctrl+click on an import opens the file it names. Edits stay in the
	 * editor until "Save" (⌘/Ctrl+S) writes them through the API.
	 */
	import { untrack } from "svelte";
	import { Button, ConfirmDialog, cx, FilePathBar, FileTree, Icon, ImageViewer, PaperPane, Skeleton, Spinner, type FileTreeNode, type IconName } from "@yard/shared/ui";
	import { useFiles } from "#lib/files/context.ts";
	import FileMenu from "#lib/files/FileMenu.svelte";
	import FilesViewMenu from "#lib/files/FilesViewMenu.svelte";
	import { fileView } from "#lib/files/view-options.svelte.ts";
	import CodeEditor from "./CodeEditor.svelte";
	import EditorTabs from "./EditorTabs.svelte";
	import QuickOpen from "./QuickOpen.svelte";
	import SearchPanel from "./SearchPanel.svelte";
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

	/** Bumped to put the caret in the search box again. */
	let searchFocus = $state(0);
	function openSearch(selected = "") {
		bench.openSearch(selected);
		treeOpen = true;
		searchFocus += 1;
	}

	function hit(path: string, line: number) {
		treeOpen = false;
		bench.show(path, line, bench.finder.searchedFor);
	}

	function quickPick(path: string) {
		bench.quickOpen = false;
		pick(path);
	}

	/** ⌘/Ctrl+S, ⌘/Ctrl+P and ⌘/Ctrl+Shift+F outside the editor (which handles its own). True when it took the key. */
	function shortcut(event: KeyboardEvent): boolean {
		if (!(event.metaKey || event.ctrlKey) || event.altKey) return false;
		const key = event.key.toLowerCase();
		if (key === "s" && !event.shiftKey) {
			if (!locked) void bench.save();
		} else if (key === "p" && !event.shiftKey) bench.quickOpen = true;
		else if (key === "f" && event.shiftKey) openSearch();
		else return false;
		event.preventDefault();
		return true;
	}

	let shell = $state<HTMLElement>();
	function keydown(event: KeyboardEvent) {
		shortcut(event);
	}

	/** With nothing focused (after a click on empty space), the shortcuts still reach the workbench, not the browser. */
	function windowKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || (shell && shell.contains(event.target as Node))) return;
		const target = event.target as HTMLElement | null;
		if (target && target !== document.body && target !== document.documentElement) return;
		const key = event.key.toLowerCase();
		if (key === "p" || (key === "f" && event.shiftKey)) shortcut(event);
	}

	const file = $derived(bench.file);

	// What a row can do besides being opened: onto a canvas, or between a project and the workspace.
	const files = useFiles();
	// The Files tab shows instead of the canvas: follow the canvas's blocks so the tree can mark the files on it.
	$effect(() => {
		if (!files || root.scope === "repo" || root.scope === "worktree") return;
		if (files.liveCanvas(root.scope === "container" ? (root.container ?? null) : null)) return;
		return files.watchCanvas(root);
	});
	const nodes = $derived(files ? bench.nodes.map((node) => (node.dir ? node : { ...node, onCanvas: files.onCanvas(root, node.path) })) : bench.nodes);
	const busy = $derived.by(() => {
		const key = files?.busy;
		const prefix = files?.busyKey(root, "") ?? "";
		return key?.startsWith(prefix) ? key.slice(prefix.length) : null;
	});
	let menu = $state.raw<{ node: FileTreeNode; anchor: HTMLElement } | null>(null);
	const shownPath = $derived(bench.path ? `${rootLabel(root)}/${bench.path}` : rootLabel(root));
</script>

<svelte:window onkeydown={windowKeydown} />

{#snippet sideTab(which: "files" | "search", icon: IconName, label: string, keys: string)}
	<button
		type="button"
		role="tab"
		aria-selected={bench.sidebar === which}
		title={`${label} (${keys})`}
		class={cx("flex items-center gap-[5px] rounded-[5px] border-none px-[7px] py-[3px] font-sans text-[11px] font-semibold", bench.sidebar === which ? "bg-paper-white text-ink-2 shadow-[0_0_0_1px_var(--color-paper-line-2)]" : "bg-transparent text-ink-4 hover:text-ink-2")}
		onclick={() => (which === "search" ? openSearch() : (bench.sidebar = "files"))}
	>
		<Icon name={icon} size={11} />{label}
	</button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex min-h-0 min-w-0 flex-1 flex-col" bind:this={shell} bind:clientWidth={width} onkeydown={keydown} data-file-workbench={root.scope} data-dirty={bench.dirty ? "true" : "false"}>
	<PaperPane flush path={title} class="flex-1">
		<div class="relative flex min-h-0 flex-1">
			{#if !narrow || treeOpen}
				<div class={cx("flex min-h-0 w-[230px] flex-none flex-col border-r border-paper-line", narrow && "absolute inset-y-0 left-0 z-20 bg-paper shadow-menu")} data-workbench-tree>
					<div class="flex flex-none items-center gap-[2px] border-b border-paper-line px-[6px] py-[5px]" role="tablist" aria-label="Side bar">
						{@render sideTab("files", "folder", "Files", "⌘/Ctrl+P to open by name")}
						{@render sideTab("search", "search", "Search", "⌘/Ctrl+Shift+F")}
					</div>
					{#if bench.sidebar === "search"}
						{@const finder = bench.finder}
						<SearchPanel
							query={finder.query}
							searchedFor={finder.searchedFor}
							results={finder.results}
							searching={finder.searching}
							error={finder.error}
							truncated={finder.truncated}
							focus={searchFocus}
							oninput={(value) => finder.type(value)}
							onsubmit={() => void finder.run()}
							onopen={hit}
						/>
					{:else if bench.listing}
						<div class="flex items-start gap-[8px] p-[14px] text-[12px] text-ink-4"><Spinner />Listing files…</div>
					{:else if bench.listError}
						<div class="flex flex-col items-start gap-[8px] p-[14px] text-[12px] leading-[1.45] text-paper-red">
							{bench.listError}
							<button type="button" class="rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[3px] text-[11px] font-semibold text-ink-3 hover:bg-paper" onclick={() => void bench.loadFiles()}>Try again</button>
						</div>
					{:else if bench.files.length === 0}
						<div class="p-[14px] text-[12px] text-ink-5">No files here yet.</div>
					{:else if nodes.length === 0}
						<div class="p-[14px] text-[12px] leading-[1.45] text-ink-5" data-files-only-hidden>Only hidden files here. Show them from the “…” menu.</div>
					{:else}
						<div class="min-h-0 flex-1 overflow-auto p-[8px]">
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
				<EditorTabs tabs={bench.tabs} active={bench.path} dirty={bench.dirty} onselect={pick} onclose={(path) => bench.close(path)} />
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
							<p class="m-0 px-[14px] py-[12px] text-[12.5px] leading-[1.5] text-ink-5">{bench.files.length ? "Choose a file to open it, or press ⌘/Ctrl+P to open one by name." : "Nothing to open."}</p>
						{/if}
					{:else if file.kind === "text"}
						{@const opened = file.path}
						<CodeEditor
							value={bench.draft}
							path={opened}
							reveal={bench.reveal?.path === opened ? bench.reveal : null}
							readOnly={locked}
							theme="paper"
							onchange={(text) => bench.edit(text)}
							onsave={() => !locked && void bench.save()}
							onnavigate={(found) => void bench.navigate(found, opened)}
							onquickopen={() => (bench.quickOpen = true)}
							onsearch={openSearch}
						/>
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

			{#if bench.quickOpen}
				<QuickOpen files={fileView.visible(bench.files)} onpick={quickPick} onclose={() => (bench.quickOpen = false)} />
			{/if}
		</div>
	</PaperPane>
</div>

{#if menu && files}
	<FileMenu {files} {root} node={menu.node} anchor={menu.anchor} onclose={() => (menu = null)} />
{/if}

{#if bench.pending}
	<ConfirmDialog
		title="Discard unsaved changes?"
		body={`${bench.path?.split("/").pop() ?? "This file"} has changes that are not saved. ${bench.pending.close ? "Closing it" : "Opening another file"} drops them.`}
		confirmLabel="Discard changes"
		tone="danger"
		onconfirm={() => bench.confirmSwitch()}
		oncancel={() => bench.cancelSwitch()}
	/>
{/if}
