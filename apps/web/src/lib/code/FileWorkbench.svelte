<script lang="ts">
	/*
	 * Files of one root on paper: a side bar with the tree or a search across
	 * the files (⌘/Ctrl+Shift+F), tabs of open files, a path bar and a Monaco
	 * editor (⌘/Ctrl+F finds in the file). ⌘/Ctrl+P opens a file by name and
	 * ⌘/Ctrl+click on an import opens the file it names. Edits stay in the
	 * editor until "Save" (⌘/Ctrl+S) writes them through the API.
	 *
	 * The workspace's Files page has more to list than one root: it gives the
	 * tree a heading, puts the repositories under it (`aside`) and shows a
	 * repository file in place of the editor (`pane`).
	 */
	import { untrack, type Snippet } from "svelte";
	import { Button, ConfirmDialog, cx, FilePathBar, FilePreview, FileTree, FileTreeSection, Icon, ImageViewer, PaperPane, Skeleton, Spinner, ViewSwitch, type FileTreeNode, type FileView, type IconName } from "@yard/shared/ui";
	import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
	import { markdownPath, workspaceUrlFor } from "#lib/files/preview-kind.ts";
	import { useFiles } from "#lib/files/context.ts";
	import FileMenu from "#lib/files/FileMenu.svelte";
	import FilesViewMenu from "#lib/files/FilesViewMenu.svelte";
	import { fileIcon } from "#lib/files/repo-nodes.ts";
	import { fileView } from "#lib/files/view-options.svelte.ts";
	import CodeEditor from "./CodeEditor.svelte";
	import EditorTabs from "./EditorTabs.svelte";
	import QuickOpen from "./QuickOpen.svelte";
	import SearchPanel from "./SearchPanel.svelte";
	import { rawFileUrl, rootKey, rootLabel, type CodeRoot } from "./roots.ts";
	import { formatSize, isMarkdownPath, markdownViews, WorkbenchState } from "./workbench.svelte.ts";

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
		/** A heading over this root's tree ("Workspace files"), where the column lists more than this root. */
		heading?: string;
		/** A wider column whose rows carry icons, and how many files a top folder holds: the Files page. */
		roomy?: boolean;
		/** What the column lists under this root's tree (the workspace's repositories). `close` shuts the drawer the column is in a narrow window. */
		aside?: Snippet<[close: () => void]>;
		/** Shown in place of the tabs and the editor (a repository file being read). `onfiles` is set in a narrow window: it opens the column. */
		pane?: Snippet<[onfiles: (() => void) | undefined]> | null;
		/** A file of this root was picked in the tree or by name: whatever `pane` showed gives way to it. */
		onpick?: (path: string) => void;
	}

	let { workspaceId, root, readOnly, readOnlyReason, title, initialPath = null, target = null, toast, ondirtychange, onconflict, heading, roomy = false, aside, pane = null, onpick }: Props = $props();

	const bench = untrack(() => new WorkbenchState({ workspaceId, root, toast, initialPath, onconflict, conflicted: (path) => files?.conflicted(root, path) ?? false }));
	// Before `start`, so the file that was asked for is the first one opened.
	$effect(() => {
		const wanted = target;
		if (wanted) untrack(() => (wanted.dir ? bench.expand(wanted.path) : bench.show(wanted.path, wanted.line ?? null)));
	});
	$effect(() => untrack(() => bench.start()));

	// Reference clones are never edited, whoever is looking.
	const locked = $derived(readOnly || root.scope === "repo");
	const reason = $derived(!locked ? null : root.scope === "repo" ? "Reference clone, read-only. Changes are made in a project's worktree." : (readOnlyReason ?? "Read-only."));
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
	const note = $derived.by(() => {
		const text = narrow ? saveState : [KIND[root.scope], saveState].filter(Boolean).join(", ");
		return text.charAt(0).toUpperCase() + text.slice(1);
	});

	function pick(path: string) {
		treeOpen = false;
		bench.reveal = null;
		bench.open(path);
		onpick?.(path);
	}

	/** Bumped to put the caret in the search box again. */	/** Bumped to put the caret in the search box again. */
	let searchFocus = $state(0);
	function openSearch(selected = "") {
		bench.openSearch(selected);
		treeOpen = true;
		searchFocus += 1;
	}

	function hit(path: string, line: number) {
		treeOpen = false;
		bench.show(path, line, bench.finder.searchedFor);
		onpick?.(path);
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

	/**
	 * A Markdown file opens rendered; Source is the editor. The choice is kept per file for the session. A file with
	 * unsaved edits opens in Source, where they were made; its Preview shows the edited text.
	 */
	const markdown = $derived(file?.kind === "text" && isMarkdownPath(file.path) ? file.path : null);
	// A link to a line of it (from the chat, a search hit) shows that line, in Source.
	const mdView = $derived<FileView>(!markdown ? "raw" : bench.reveal?.path === markdown ? "raw" : (markdownViews.get(root, markdown) ?? (bench.dirty ? "raw" : "preview")));
	function showMarkdown(path: string, view: FileView) {
		if (bench.reveal?.path === path) bench.reveal = null;
		markdownViews.set(root, path, view);
	}
	/** Bumped when fenced code was highlighted: the preview is rendered again with it. */
	let fenced = $state(0);
	const mdHtml = $derived.by(() => {
		if (!markdown || mdView !== "preview") return "";
		void fenced;
		// Pictures and links are read from the file's folder, or the task directory (`markdownPath`); a link to a file of
		// this root opens it here, in Files.
		const listed = new Set(bench.files);
		const exists = (path: string) => listed.has(path);
		const file = markdown;
		const fileHref = files ? (text: string) => ((path) => (path && exists(path) ? files.fileHref(root, path) : null))(markdownPath(file, text, exists)) : undefined;
		return renderMarkdown(bench.draft, { workspaceUrl: workspaceUrlFor(rawFileUrl(workspaceId, root, markdown), exists), fileHref });
	});
	$effect(() => {
		const text = markdown && mdView === "preview" ? bench.draft : null;
		if (text) void highlightFences(text).then((fresh) => fresh && (fenced += 1));
	});

	// What a row can do besides being opened: onto a canvas, or between a project and the workspace.
	const files = useFiles();
	// The Files tab shows instead of the canvas: follow the canvas's blocks so the tree can mark the files on it.
	$effect(() => {
		if (!files || root.scope === "repo" || root.scope === "worktree") return;
		if (files.liveCanvas(root.scope === "container" ? (root.container ?? null) : null)) return;
		return files.watchCanvas(root);
	});
	const marked = $derived(files ? bench.nodes.map((node) => (node.dir ? node : { ...node, onCanvas: files.onCanvas(root, node.path) })) : bench.nodes);
	/** How many of the listed files a folder holds. */
	const inside = (dir: string) => fileView.visible(bench.files).reduce((count, file) => count + (file.startsWith(`${dir}/`) ? 1 : 0), 0);
	// With icons a folder needs no slash to say what it is, and a top folder says how much it holds.
	const nodes = $derived.by((): FileTreeNode[] => {
		if (!roomy) return marked;
		return marked.map((node) => (node.dir ? { ...node, name: node.name.replace(/\/$/, ""), meta: node.depth === 0 ? String(inside(node.path)) : undefined } : { ...node, icon: fileIcon(node.path) }));
	});
	const busy = $derived.by(() => {
		const key = files?.busy;
		const prefix = files?.busyKey(root, "") ?? "";
		return key?.startsWith(prefix) ? key.slice(prefix.length) : null;
	});
	let menu = $state.raw<{ node: FileTreeNode; anchor: HTMLElement } | null>(null);
	/** What a row's "Delete…" asks about, when it is a row of this root. */
	const removing = $derived.by(() => {
		const asked = files?.pendingRemove;
		if (!asked || rootKey(asked.root) !== rootKey(root)) return null;
		const dirs = asked.paths.some((path) => bench.files.some((file) => file.startsWith(`${path}/`)));
		return { paths: asked.paths, dirs };
	});
	async function remove(paths: string[]) {
		if (await files?.remove(root, paths)) bench.removed(paths);
	}
	const shownPath = $derived(bench.path ? `${rootLabel(root)}/${bench.path}` : rootLabel(root));
</script>

<svelte:window onkeydown={windowKeydown} />

<!-- This root's files, or why there are none to list. `alone`: nothing else is in the column, so the tree is what scrolls. -->
{#snippet ownFiles(alone: boolean)}
	{#if bench.listing}
		<div class={cx("flex items-start gap-[8px] text-small text-fg-muted", alone ? "p-[14px]" : "px-2 py-1.5")}><Spinner />Listing files…</div>
	{:else if bench.listError}
		<div class={cx("flex flex-col items-start gap-[8px] text-small text-danger-text", alone ? "p-[14px]" : "px-2 py-1.5")}>
			{bench.listError}
			<Button size="sm" variant="secondary" onclick={() => void bench.loadFiles()}>Try again</Button>
		</div>
	{:else if bench.files.length === 0}
		<div class={cx("text-small text-fg-muted", alone ? "p-[14px]" : "px-2 py-1.5")}>No files here yet.</div>
	{:else if nodes.length === 0}
		<div class={cx("text-small text-fg-muted", alone ? "p-[14px]" : "px-2 py-1.5")} data-files-only-hidden>Only hidden files here. Show them from the “…” menu.</div>
	{:else}
		<div class={alone ? "min-h-0 flex-1 overflow-auto p-[8px]" : "min-w-0"}>
			<FileTree
				{nodes}
				{busy}
				icons={roomy}
				label={heading ?? "Files"}
				selected={pane ? "" : (bench.path ?? "")}
				onselect={pick}
				ontoggle={(path) => bench.toggleDir(path)}
				onadd={files?.canEdit ? (path) => void files.addToCanvas({ root, path }) : undefined}
				onmenu={files ? (node, anchor) => (menu = { node, anchor }) : undefined}
			/>
		</div>
	{/if}
{/snippet}

{#snippet sideTab(which: "files" | "search", icon: IconName, label: string, keys: string)}
	<button
		type="button"
		role="tab"
		aria-selected={bench.sidebar === which}
		title={`${label} (${keys})`}
		class={cx("flex h-8 items-center gap-[6px] rounded-control border-none px-[8px] font-sans text-small font-medium", bench.sidebar === which ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg")}
		onclick={() => (which === "search" ? openSearch() : (bench.sidebar = "files"))}
	>
		<Icon name={icon} size={16} />{label}
	</button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex min-h-0 min-w-0 flex-1 flex-col" bind:this={shell} bind:clientWidth={width} onkeydown={keydown} data-file-workbench={root.scope} data-dirty={bench.dirty ? "true" : "false"}>
	<PaperPane flush path={title} class="flex-1">
		<div class="relative flex min-h-0 flex-1">
			{#if !narrow || treeOpen}
				<div class={cx("flex min-h-0 flex-none flex-col border-r border-line", roomy ? "w-[320px]" : "w-[230px]", narrow && "absolute inset-y-0 left-0 z-20 max-w-[88%] bg-surface shadow-overlay")} data-workbench-tree>
					<div class="flex flex-none items-center gap-[2px] border-b border-line px-[6px] py-[5px]" role="tablist" aria-label="Side bar">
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
					{:else if heading || aside}
						<!-- More than this root's files: one column that scrolls, each part under its heading. -->
						<div class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto p-2" data-workbench-sections>
							{#if heading}
								<FileTreeSection title={heading}>{@render ownFiles(false)}</FileTreeSection>
							{:else}
								{@render ownFiles(false)}
							{/if}
							{#if aside}{@render aside(() => (treeOpen = false))}{/if}
						</div>
					{:else}
						{@render ownFiles(true)}
					{/if}
				</div>
			{/if}

			{#if pane}
				<div class="flex min-w-0 flex-1 flex-col" data-workbench-pane>{@render pane(narrow ? () => (treeOpen = !treeOpen) : undefined)}</div>
			{:else}
				<!-- The unsaved text is the workbench's, not the editor's: it is there again when a file of this root is picked. -->
				<div class="flex min-w-0 flex-1 flex-col">
					<EditorTabs tabs={bench.tabs} active={bench.path} dirty={bench.dirty} onselect={pick} onclose={(path) => bench.close(path)} />
					<FilePathBar path={shownPath} {note} dirty={bench.dirty}>
						{#snippet actions()}
							{#if narrow}
								<button type="button" class="h-8 flex-none rounded-control border border-line-strong bg-surface px-[12px] font-sans text-small font-medium text-fg hover:bg-surface-hover" aria-expanded={treeOpen} onclick={() => (treeOpen = !treeOpen)}>Files</button>
							{/if}
							{#if bench.loading}<Spinner size={10} />{/if}
							{#if markdown}
								<span class="flex flex-none font-sans" data-workbench-md-view={mdView}><ViewSwitch view={mdView} labels={{ preview: "Preview", raw: "Source" }} onchange={(view) => showMarkdown(markdown, view)} /></span>
							{/if}
							<FilesViewMenu tone="paper" showHidden={fileView.showHidden} onshowhiddenchange={(value) => fileView.setShowHidden(value)} />
							{#if !locked && file?.kind === "text"}
								<Button variant="primary" size="sm" class="font-sans" loading={bench.saving} disabled={!bench.dirty} title="Save (⌘/Ctrl+S)" onclick={() => void bench.save()}>Save</Button>
							{/if}
						{/snippet}
					</FilePathBar>

					{#if reason}
						<div class="flex-none border-b border-line bg-surface-hover px-[12px] py-[6px] text-small text-fg-muted" data-workbench-readonly>{reason}</div>
					{/if}
					{#if bench.stale}
						<div class="flex flex-none items-center gap-[10px] border-b border-line bg-surface-hover px-[12px] py-[6px] text-small text-warn-text">
							<span class="min-w-0 flex-1">This file changed on disk while you were editing it. Saving overwrites that change.</span>
							<Button size="sm" variant="secondary" class="flex-none" onclick={() => bench.reload()}>Load from disk</Button>
						</div>
					{/if}

					<div class="relative flex min-h-0 flex-1 flex-col bg-surface">
						{#if bench.fileError}
							<p class="m-0 px-[14px] py-[12px] text-small text-danger-text">{bench.fileError}</p>
						{:else if !file}
							{#if bench.loading || bench.listing}
								<div class="flex flex-col gap-[9px] px-[14px] py-[14px]" aria-busy="true">
									{#each [58, 44, 67, 36] as size (size)}<Skeleton tone="paper" width="{size}%" />{/each}
								</div>
							{:else}
								<p class="m-0 px-[14px] py-[12px] text-small text-fg-muted">{bench.files.length ? "Choose a file to open it, or press ⌘/Ctrl+P to open one by name." : "Nothing to open."}</p>
							{/if}
						{:else if file.kind === "text" && markdown && mdView === "preview"}
							<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-workbench-md-preview>
								<FilePreview kind="markdown" name={file.path} mode="full" text={{ status: "ready", text: bench.draft, truncated: false, html: mdHtml }} />
							</div>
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
							<div class="px-[14px] py-[12px] text-small text-fg-muted" data-workbench-notice={file.kind}>
								{#if file.kind === "binary"}
									This is a binary file ({formatSize(file.size)}). There is no text to edit.
								{:else}
									This file is too large to edit here ({formatSize(file.size)}). Open a terminal to work with it.
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{/if}

			{#if bench.quickOpen}
				<QuickOpen files={fileView.visible(bench.files)} onpick={quickPick} onclose={() => (bench.quickOpen = false)} />
			{/if}
		</div>
	</PaperPane>
</div>

{#if menu && files}
	<FileMenu {files} {root} node={menu.node} anchor={menu.anchor} onclose={() => (menu = null)} />
{/if}

<!-- "Delete…" in a row's menu, for this root: asked once, then the tabs of what went close. -->
{#if files && removing}
	{@const count = removing.paths.length}
	{@const name = removing.paths[0]!.split("/").pop()}
	<ConfirmDialog
		title={count === 1 ? `Delete ${name}?` : `Delete ${count} items?`}
		body={`${count === 1 ? removing.paths[0] : `${count} items`} ${count === 1 ? "is" : "are"} deleted from ${rootLabel(root)}.${removing.dirs ? " A folder is deleted with everything in it." : ""} Blocks on a canvas that show ${count === 1 ? "it" : "them"} lose their file.${root.scope === "workspace" ? " The workspace history keeps every saved version." : ""}`}
		confirmLabel="Delete"
		tone="danger"
		busy={files.removing}
		onconfirm={() => void remove(removing.paths)}
		oncancel={() => (files.pendingRemove = null)}
	/>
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
