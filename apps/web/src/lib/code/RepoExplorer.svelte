<script lang="ts">
	/*
	 * The repository explorer: file tree or a search across the files
	 * (⌘/Ctrl+Shift+F), the code in Monaco (⌘/Ctrl+F finds in the file,
	 * ⌘/Ctrl+P opens a file by name, ⌘/Ctrl+click follows an import), and the
	 * list of highlights. Selecting lines makes them the target of "Extract" and
	 * "Highlight". It reads the repo's reference clone and reports what the
	 * person does; whoever mounts it writes the canvas.
	 */
	import { untrack } from "svelte";
	import type { Highlight } from "@yard/shared/canvas";
	import { Banner, Button, cx, HighlightCard, Composer, Icon, RepoTree, Segmented, Skeleton, Spinner, type IconName } from "@yard/shared/ui";
	import { useFiles } from "#lib/files/context.ts";
	import FileMenu from "#lib/files/FileMenu.svelte";
	import CodeEditor from "./CodeEditor.svelte";
	import { ExplorerState } from "./explorer.svelte.ts";
	import QuickOpen from "./QuickOpen.svelte";
	import { isImagePath, type CodeRoot } from "./roots.ts";
	import SearchPanel from "./SearchPanel.svelte";

	interface Props {
		workspaceId: string;
		repo: { slug: string; title: string; branch: string };
		highlights: Highlight[];
		/** View-only: highlights are shown but cannot be changed, and nothing can be extracted. */
		readOnly: boolean;
		onhighlightschange: (next: Highlight[]) => void;
		/** "Extract to canvas": a file, or the picked lines of it. */
		onextract: (excerpt: { path: string; from?: number; to?: number }) => void;
		onclose?: () => void;
		/** File (and lines) to open first, when started from a code block. */
		initial?: { path: string; from?: number; to?: number } | null;
	}

	let { workspaceId, repo, highlights, readOnly, onhighlightschange, onextract, onclose, initial = null }: Props = $props();

	// One explorer per repo: whoever mounts it keys it by the repo block.
	const explorer = untrack(
		() =>
			new ExplorerState({
				workspaceId,
				repo: repo.slug,
				highlights: () => highlights,
				onchange: (next) => onhighlightschange(next),
				initial,
			}),
	);
	$effect(() => untrack(() => explorer.start()));

	/** Below this width the three columns become one, switched with tabs. */
	const NARROW = 720;
	let width = $state(0); // ui-state: measured width
	let pane = $state<"files" | "code" | "highlights">("code"); // ui-state: the column shown on a narrow screen
	const narrow = $derived(width > 0 && width < NARROW);
	const shows = (which: typeof pane) => !narrow || pane === which;

	function open(path: string) {
		explorer.open(path);
		pane = "code";
	}

	/** Bumped to put the caret in the search box again. */
	let searchFocus = $state(0); // ui-state: bumped to focus the search box
	function openSearch(selected = "") {
		explorer.openSearch(selected);
		pane = "files";
		searchFocus += 1;
	}

	function hit(path: string, line: number) {
		explorer.openHit(path, line);
		pane = "code";
	}

	function quickPick(path: string) {
		explorer.quickOpen = false;
		open(path);
	}

	/** ⌘/Ctrl+P and ⌘/Ctrl+Shift+F outside the editor (which handles its own). */
	function keydown(event: KeyboardEvent) {
		if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return;
		const key = event.key.toLowerCase();
		if (key === "p" && !event.shiftKey) explorer.quickOpen = true;
		else if (key === "f" && event.shiftKey) openSearch();
		else return;
		event.preventDefault();
	}

	function jump(highlight: Highlight) {
		explorer.jump(highlight);
		pane = highlight.kind === "dir" ? "files" : "code";
	}

	// What a row can do besides being read: onto the canvas as a file, or copied into the workspace or a project.
	const files = useFiles();
	const root = $derived<CodeRoot>({ scope: "repo", repo: repo.slug });
	let menu = $state.raw<{ node: { path: string; dir: boolean }; anchor: HTMLElement } | null>(null); // ui-state: the tree menu that is open

	/** A right-click (or the menu key) on a row of the tree. */
	function treeMenu(event: MouseEvent) {
		const row = (event.target as HTMLElement).closest<HTMLElement>("[data-path]");
		if (!files || !row?.dataset.path) return;
		event.preventDefault();
		menu = { node: { path: row.dataset.path, dir: row.dataset.dir === "true" }, anchor: row };
	}

	/** "Extract": code becomes a read-only code block; a picture has no lines to show, so it is copied to the canvas's files and becomes an image block. */
	function extract(excerpt: { path: string; from?: number; to?: number }) {
		if (files && isImagePath(excerpt.path)) void files.addToCanvas({ root, path: excerpt.path }).then((added) => added && onclose?.());
		else onextract(excerpt);
	}

	function extractOpen() {
		if (!explorer.path) return;
		const picked = explorer.selection;
		extract(picked ? { path: explorer.path, from: picked.from, to: picked.to } : { path: explorer.path });
	}

	const list = $derived(explorer.highlights);
</script>

{#snippet sideTab(which: "files" | "search", icon: IconName, label: string, keys: string)}
	<button
		type="button"
		role="tab"
		aria-selected={explorer.sidebar === which}
		title={`${label} (${keys})`}
		class={cx("flex h-8 items-center gap-[6px] rounded-control border-none px-[8px] font-sans text-small font-medium", explorer.sidebar === which ? "bg-surface-active text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg")}
		onclick={() => (which === "search" ? openSearch() : (explorer.sidebar = "files"))}
	>
		<Icon name={icon} size={16} />{label}
	</button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="relative flex min-h-0 flex-1 flex-col" bind:clientWidth={width} onkeydown={keydown} data-repo-explorer={repo.slug}>
	{#if narrow}
		<div class="flex flex-none border-b border-line px-[10px] py-[8px]">
			<Segmented
				label="Explorer panes"
				value={pane}
				items={[
					{ value: "files", label: "Files" },
					{ value: "code", label: "Code" },
					{ value: "highlights", label: `Highlights (${list.length})` },
				]}
				onchange={(value) => (pane = value as typeof pane)}
			/>
		</div>
	{/if}

	<div class={cx("min-h-0 flex-1", narrow ? "flex flex-col" : "grid grid-cols-[minmax(200px,260px)_minmax(0,1fr)_minmax(200px,280px)]")}>
		{#if shows("files")}
			<div class={cx("flex min-h-0 flex-col border-line", narrow ? "flex-1" : "border-r")} data-explorer-tree>
				<div class="flex flex-none items-center gap-[2px] border-b border-line px-[6px] py-[5px]" role="tablist" aria-label="Side bar">
					{@render sideTab("files", "folder", "Files", "⌘/Ctrl+P to open by name")}
					{@render sideTab("search", "search", "Search", "⌘/Ctrl+Shift+F")}
				</div>
				{#if explorer.sidebar === "search"}
					{@const finder = explorer.finder}
					<SearchPanel
						tone="dark"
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
				{:else}
					<div class="flex-none px-[8px] pt-[10px]">
						<input
							value={explorer.filter}
							placeholder="Filter files"
							aria-label="Filter files"
							spellcheck="false"
							class="w-full rounded-control border border-line bg-surface px-[7px] py-[5px] text-small text-fg"
							oninput={(event) => (explorer.filter = event.currentTarget.value)}
						/>
					</div>
					<div class="min-h-0 flex-1 overflow-auto px-[8px] py-[10px]">
						{#if explorer.listing}
							<div class="flex items-center gap-[8px] px-[6px] py-[4px] text-small text-fg-muted"><Spinner />Listing files…</div>
						{:else if explorer.listError}
							<div class="flex flex-col items-start gap-[8px] px-[6px] py-[4px] text-small text-danger-text">
								{explorer.listError}
								<div class="flex gap-[6px]">
									<Button size="sm" variant="secondary" onclick={() => void explorer.loadFiles()}>Try again</Button>
									{#if onclose}<Button size="sm" variant="ghost" onclick={() => onclose()}>Close</Button>{/if}
								</div>
							</div>
						{:else if explorer.nodes.length === 0}
							<span class="px-[6px] text-small text-fg-muted">{explorer.filter.trim() ? "No file matches." : "This repository has no files yet."}</span>
						{:else}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div oncontextmenu={treeMenu}>
								<RepoTree nodes={explorer.nodes} readonly={readOnly} ontoggle={(path) => explorer.toggleDir(path)} onopen={open} onstar={(path) => explorer.toggleStar(path)} onextract={(path) => extract({ path })} />
							</div>
							{#if explorer.truncated}
								<span class="mt-[8px] block px-[6px] text-small text-fg-muted">Only the first files are listed: this repository is large.</span>
							{/if}
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		{#if shows("code")}
			<div class={cx("flex min-h-0 min-w-0 flex-col", narrow && "flex-1")} data-explorer-code data-selection={explorer.selection ? `${explorer.selection.from}-${explorer.selection.to}` : undefined}>
				<div class="flex flex-none items-center gap-[10px] border-b border-line px-[14px] py-[8px] font-mono text-small text-fg-muted">
					<span class="min-w-0 flex-1 truncate" title={explorer.path ?? undefined}>{explorer.path ?? repo.title}</span>
					{#if explorer.path && !readOnly}
						<Button
							size="sm"
							variant="secondary"
							class="flex-none font-sans"
							title={explorer.selection ? "Extract the picked lines as a read-only block" : "Extract this file as a read-only block"}
							onclick={extractOpen}
						>
							{explorer.selection ? "Extract these lines" : "Extract this file"}
						</Button>
					{/if}
				</div>
				<div class="flex min-h-0 flex-1 flex-col" data-explorer-lines>
					{#if explorer.fileError}
						<div class="p-[14px]"><Banner tone="red">{explorer.fileError}</Banner></div>
					{:else if explorer.loading}
						<div class="flex flex-col gap-[9px] px-[14px] py-[14px]" aria-busy="true">
							{#each [62, 48, 71, 39, 55] as size (size)}<Skeleton width="{size}%" />{/each}
						</div>
					{:else if !explorer.path}
						<p class="m-0 p-[14px] text-small text-fg-muted">{explorer.listing ? "" : "Choose a file on the left to read it."}</p>
					{:else}
						{#if explorer.notice}
							<p class="m-0 px-[14px] pt-[12px] text-small text-fg-muted">{explorer.notice}</p>
						{/if}
						{#if explorer.hasText}
							{@const opened = explorer.path}
							<CodeEditor
								value={explorer.text}
								path={opened}
								readOnly
								theme="dark"
								reveal={explorer.reveal}
								selection={explorer.selection}
								marked={explorer.marked}
								onselectionchange={(range) => explorer.select(range)}
								onnavigate={(found) => void explorer.navigate(found, opened)}
								onquickopen={() => (explorer.quickOpen = true)}
								onsearch={openSearch}
							/>
						{/if}
					{/if}
				</div>
				{#if readOnly}
					<div class="flex-none border-t border-line px-[14px] py-[9px] text-small text-fg-muted">Read-only: highlights cannot be changed here.</div>
				{:else}
					<div class="border-t border-line px-[14px] py-2">
						<Composer variant="comment" layout="row" value={explorer.note} placeholder="Note (optional)" ariaLabel="Note" rows={1} maxRows={1} enterSends canSend oninput={(value) => (explorer.note = value)} onsend={() => explorer.add()}>
							{#snippet leading()}<span class="whitespace-nowrap font-mono text-small text-fg">{explorer.targetLabel}</span>{/snippet}
							{#snippet actions()}<Button variant="primary" onclick={() => explorer.add()}>{explorer.targetAction}</Button>{/snippet}
						</Composer>
					</div>
				{/if}
			</div>
		{/if}

		{#if shows("highlights")}
			<div class={cx("flex min-h-0 flex-col gap-[8px] overflow-auto border-line bg-bg p-[12px]", narrow ? "flex-1" : "border-l")} data-explorer-highlights>
				<span class="text-small font-medium text-fg-muted">Highlights ({list.length})</span>
				{#each list as highlight (highlight.id)}
					<HighlightCard
						kind={highlight.kind}
						label={explorer.label(highlight)}
						note={highlight.note}
						readonly={readOnly}
						onnote={(value) => explorer.setNote(highlight.id, value)}
						onremove={() => explorer.remove(highlight.id)}
						onopen={() => jump(highlight)}
					/>
				{/each}
				<span class="text-small text-fg-muted">Highlights set priority. The agent can still read the whole repo.</span>
			</div>
		{/if}
	</div>

	{#if explorer.quickOpen}
		<QuickOpen tone="dark" files={explorer.files} onpick={quickPick} onclose={() => (explorer.quickOpen = false)} />
	{/if}
</div>

{#if menu && files}
	{@const current = menu}
	<FileMenu {files} {root} node={current.node} anchor={current.anchor} onextract={readOnly || current.node.dir || isImagePath(current.node.path) ? undefined : () => extract({ path: current.node.path })} onclose={() => (menu = null)} />
{/if}
