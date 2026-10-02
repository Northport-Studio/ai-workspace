<script lang="ts">
	/*
	 * The repository explorer: file tree, code with pickable line numbers, and
	 * the list of highlights. It reads the repo's reference clone and reports
	 * what the person does; whoever mounts it writes the canvas.
	 */
	import { tick, untrack } from "svelte";
	import type { Highlight } from "@yard/shared/canvas";
	import { Banner, Button, CodeLines, cx, HighlightCard, HighlightComposer, RepoTree, Segmented, Skeleton, Spinner } from "@yard/shared/ui";
	import { useFiles } from "#lib/files/context.ts";
	import FileMenu from "#lib/files/FileMenu.svelte";
	import { ExplorerState } from "./explorer.svelte.ts";
	import { isImagePath, type CodeRoot } from "./roots.ts";
	import "./highlight.css";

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
	let width = $state(0);
	let pane = $state<"files" | "code" | "highlights">("code");
	const narrow = $derived(width > 0 && width < NARROW);
	const shows = (which: typeof pane) => !narrow || pane === which;

	let codeArea = $state<HTMLDivElement>();

	// A jump to a highlight brings its first line into view once the file is on screen.
	$effect(() => {
		const target = explorer.reveal;
		if (!target || explorer.loading || explorer.rows.length === 0) return;
		void tick().then(() => codeArea?.querySelector(`[aria-label="Line ${target.line}"]`)?.scrollIntoView({ block: "center" }));
	});

	function open(path: string) {
		explorer.open(path);
		pane = "code";
	}

	function jump(highlight: Highlight) {
		explorer.jump(highlight);
		pane = highlight.kind === "dir" ? "files" : "code";
	}

	// What a row can do besides being read: onto the canvas as a file, or copied into the workspace or a project.
	const files = useFiles();
	const root = $derived<CodeRoot>({ scope: "repo", repo: repo.slug });
	let menu = $state.raw<{ node: { path: string; dir: boolean }; anchor: HTMLElement } | null>(null);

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

<div class="flex min-h-0 flex-1 flex-col" bind:clientWidth={width} data-repo-explorer={repo.slug}>
	{#if narrow}
		<div class="flex flex-none border-b border-line-faint px-[10px] py-[8px]">
			<Segmented
				label="Explorer panes"
				value={pane}
				items={[
					{ value: "files", label: "Files" },
					{ value: "code", label: "Code" },
					{ value: "highlights", label: `Highlights · ${list.length}` },
				]}
				onchange={(value) => (pane = value as typeof pane)}
			/>
		</div>
	{/if}

	<div class={cx("min-h-0 flex-1", narrow ? "flex flex-col" : "grid grid-cols-[minmax(200px,260px)_minmax(0,1fr)_minmax(200px,280px)]")}>
		{#if shows("files")}
			<div class={cx("flex min-h-0 flex-col border-line-faint", narrow ? "flex-1" : "border-r")} data-explorer-tree>
				<div class="flex-none px-[8px] pt-[10px]">
					<input
						value={explorer.filter}
						placeholder="Filter files"
						aria-label="Filter files"
						spellcheck="false"
						class="w-full rounded-[6px] border border-line bg-surface px-[7px] py-[5px] font-mono text-[11.5px] text-fg-2 outline-none focus:border-accent/70"
						oninput={(event) => (explorer.filter = event.currentTarget.value)}
					/>
				</div>
				<div class="min-h-0 flex-1 overflow-auto px-[8px] py-[10px]">
					{#if explorer.listing}
						<div class="flex items-center gap-[8px] px-[6px] py-[4px] text-[12px] text-fg-4"><Spinner />Listing files…</div>
					{:else if explorer.listError}
						<div class="flex flex-col items-start gap-[8px] px-[6px] py-[4px] text-[12px] leading-[1.45] text-red-text">
							{explorer.listError}
							<div class="flex gap-[6px]">
								<Button size="xs" variant="outline" onclick={() => void explorer.loadFiles()}>Try again</Button>
								{#if onclose}<Button size="xs" variant="ghost" onclick={() => onclose()}>Close</Button>{/if}
							</div>
						</div>
					{:else if explorer.nodes.length === 0}
						<span class="px-[6px] text-[12px] text-fg-4">{explorer.filter.trim() ? "No file matches." : "This repository has no files yet."}</span>
					{:else}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div oncontextmenu={treeMenu}>
							<RepoTree nodes={explorer.nodes} readonly={readOnly} ontoggle={(path) => explorer.toggleDir(path)} onopen={open} onstar={(path) => explorer.toggleStar(path)} onextract={(path) => extract({ path })} />
						</div>
						{#if explorer.truncated}
							<span class="mt-[8px] block px-[6px] text-[11.5px] leading-[1.45] text-fg-5">Only the first files are listed: this repository is large.</span>
						{/if}
					{/if}
				</div>
			</div>
		{/if}

		{#if shows("code")}
			<div class={cx("flex min-h-0 min-w-0 flex-col", narrow && "flex-1")} data-explorer-code>
				<div class="flex flex-none items-center gap-[10px] border-b border-line-faint px-[14px] py-[8px] font-mono text-[12px] text-fg-3">
					<span class="min-w-0 flex-1 truncate" title={explorer.path ?? undefined}>{explorer.path ?? repo.title}</span>
					{#if explorer.path && !readOnly}
						<button
							type="button"
							class="flex-none rounded-[6px] border-none bg-hover-3 px-[9px] py-[3px] font-sans text-[11px] text-fg hover:brightness-115"
							title={explorer.selection ? "Extract the picked lines as a read-only block" : "Extract this file as a read-only block"}
							onclick={extractOpen}
						>
							{explorer.selection ? "Extract these lines" : "Extract this file"}
						</button>
					{/if}
				</div>
				<div bind:this={codeArea} class="min-h-0 flex-1 overflow-auto" data-explorer-lines>
					{#if explorer.fileError}
						<div class="p-[14px]"><Banner tone="red">{explorer.fileError}</Banner></div>
					{:else if explorer.loading}
						<div class="flex flex-col gap-[9px] px-[14px] py-[14px]" aria-busy="true">
							{#each [62, 48, 71, 39, 55] as size (size)}<Skeleton width="{size}%" />{/each}
						</div>
					{:else if !explorer.path}
						<p class="m-0 p-[14px] text-[12.5px] leading-[1.5] text-fg-4">{explorer.listing ? "" : "Choose a file on the left to read it."}</p>
					{:else}
						{#if explorer.notice}
							<p class="m-0 px-[14px] pt-[12px] text-[12.5px] leading-[1.5] text-fg-4">{explorer.notice}</p>
						{/if}
						{#if explorer.rows.length}
							<CodeLines lines={explorer.rows} selection={explorer.selection} highlighted={explorer.marked} onlineclick={(n, event) => explorer.pickLine(n, event.shiftKey)} />
						{/if}
					{/if}
				</div>
				{#if readOnly}
					<div class="flex-none border-t border-line-faint px-[14px] py-[9px] text-[12px] text-fg-4">Read-only: highlights cannot be changed here.</div>
				{:else}
					<HighlightComposer rangeLabel={explorer.targetLabel} note={explorer.note} buttonLabel={explorer.targetAction} onnote={(value) => (explorer.note = value)} onadd={() => explorer.add()} />
				{/if}
			</div>
		{/if}

		{#if shows("highlights")}
			<div class={cx("flex min-h-0 flex-col gap-[8px] overflow-auto border-line-faint bg-input p-[12px]", narrow ? "flex-1" : "border-l")} data-explorer-highlights>
				<span class="font-mono text-[10.5px] font-medium text-fg-4">HIGHLIGHTS · {list.length}</span>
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
				<span class="text-[11.5px] leading-[1.45] text-fg-4">Highlights set priority. The agent can still read the whole repo.</span>
			</div>
		{/if}
	</div>
</div>

{#if menu && files}
	{@const current = menu}
	<FileMenu {files} {root} node={current.node} anchor={current.anchor} onextract={readOnly || current.node.dir || isImagePath(current.node.path) ? undefined : () => extract({ path: current.node.path })} onclose={() => (menu = null)} />
{/if}
