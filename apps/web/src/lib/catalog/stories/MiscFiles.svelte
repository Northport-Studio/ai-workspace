<script lang="ts">
	import { FileDialog, FileFinder, FileTree, FileTreeSection, RepoFileHead, type FileFinderGroup, type FileTreeNode } from "@yard/shared/ui";
	import { SvelteSet } from "svelte/reactivity";

	let {
		kind = "FileTree",
		tone = "paper",
		folderOpen = true,
		browseOnly = false,
		over = false,
		blocked = false,
		hint = "Drop it on the canvas",
		repoState = "listed",
		query = "read",
		panelQuery = "",
		viewer = false,
		narrow = false,
		adding = false,
		open = false,
		dialogMode = "preview",
		dirty = false,
		empty = false,
		finder = "field",
	}: {
		finder?: string;
		kind?: string;
		tone?: string;
		folderOpen?: boolean;
		browseOnly?: boolean;
		over?: boolean;
		blocked?: boolean;
		hint?: string;
		repoState?: string;
		query?: string;
		panelQuery?: string;
		viewer?: boolean;
		narrow?: boolean;
		adding?: boolean;
		open?: boolean;
		dialogMode?: string;
		dirty?: boolean;
		empty?: boolean;
	} = $props();

	let last = $state("");
	const say = (text: string) => () => (last = text);

	// FileTree
	let treeOpen = $state(true);
	$effect(() => {
		treeOpen = folderOpen;
	});
	let selected = $state("uploads/report.md");
	let busy = $state<string | null>(null);
	const picked = new SvelteSet(["uploads/report.md", "uploads/sketch.png"]);
	function pick(node: FileTreeNode, mods: { toggle: boolean; range: boolean }) {
		if (mods.toggle || mods.range) {
			if (!picked.delete(node.path)) picked.add(node.path);
		} else {
			picked.clear();
			picked.add(node.path);
		}
		last = `${picked.size} picked`;
	}
	const nodes = $derived<FileTreeNode[]>([
		{ path: "canvas", name: "canvas/", depth: 0, dir: true, open: false },
		{ path: "uploads", name: "uploads/", depth: 0, dir: true, open: treeOpen },
		...(treeOpen
			? [
					{ path: "uploads/report.md", name: "report.md", depth: 1, dir: false, badge: "A" as const },
					{ path: "uploads/sketch.png", name: "sketch.png", depth: 1, dir: false, onCanvas: true },
					{ path: "uploads/a-very-long-file-name-that-does-not-fit-the-column.csv", name: "a-very-long-file-name-that-does-not-fit-the-column.csv", depth: 1, dir: false, badge: "M" as const },
				]
			: []),
		{ path: "README.md", name: "README.md", depth: 0, dir: false },
	]);
	const toggle = (path: string) => {
		if (path === "uploads") treeOpen = !treeOpen;
	};
	function add(path: string) {
		busy = path;
		last = `add ${path}`;
		setTimeout(() => (busy = null), 600);
	}

	// FileTreeSection
	const folded = new SvelteSet(["atlas", "atlas/docs"]);
	let reading = $state("atlas/docs/README.md");
	const fold = (key: string) => void (folded.delete(key) || folded.add(key));
	const workspaceNodes: FileTreeNode[] = [
		{ path: "canvas", name: "canvas", depth: 0, dir: true, open: false, meta: "7" },
		{ path: "uploads", name: "uploads", depth: 0, dir: true, open: false, meta: "12" },
		{ path: "notes.md", name: "notes.md", depth: 0, dir: false, icon: "file-text", onCanvas: true },
	];
	const repoNodes = $derived<FileTreeNode[]>([
		{ path: "atlas", name: "atlas", depth: 0, dir: true, open: folded.has("atlas"), icon: "book-marked", meta: "main" },
		...(folded.has("atlas")
			? [
					{ path: "atlas/apps", name: "apps", depth: 1, dir: true, open: false },
					{ path: "atlas/docs", name: "docs", depth: 1, dir: true, open: folded.has("atlas/docs") },
					...(folded.has("atlas/docs")
						? [
								{ path: "atlas/docs/README.md", name: "README.md", depth: 2, dir: false, icon: "file-text" as const },
								{ path: "atlas/docs/roadmap.md", name: "roadmap.md", depth: 2, dir: false, icon: "file-text" as const },
							]
						: []),
					{ path: "atlas/package.json", name: "package.json", depth: 1, dir: false, icon: "code" as const },
				]
			: []),
		...(repoState === "cloning" || repoState === "all"
			? [{ path: "design-system", name: "design-system", depth: 0, dir: true, open: true, icon: "book-marked" as const, meta: "Cloning…" }, { path: "design-system/", name: "Listing files…", depth: 1, dir: false, note: "plain" as const }]
			: []),
		...(repoState === "offline" || repoState === "all"
			? [{ path: "billing", name: "billing", depth: 0, dir: true, open: true, icon: "book-marked" as const, meta: "release/2" }, { path: "billing/", name: "The computer is offline.", depth: 1, dir: false, note: "error" as const }]
			: []),
	]);

	// FilesPanel
	const panelNodes: FileTreeNode[] = [
		{ path: "development", name: "development", depth: 0, dir: true, open: true, meta: "board" },
		{ path: "development/rethinking-the-board.md", name: "rethinking-the-board.md", depth: 1, dir: false, icon: "file-text" },
		{ path: "development/prototypes", name: "prototypes", depth: 1, dir: true, open: false },
		{ path: "development/research", name: "research", depth: 1, dir: true, open: false },
		{ path: "uploads", name: "uploads", depth: 0, dir: true, open: true },
		{ path: "uploads/sketch.png", name: "sketch.png", depth: 1, dir: false, meta: "182 KB" },
		{ path: "repos", name: "repos", depth: 0, dir: true, open: true },
		{ path: "repos/ai-workspace", name: "ai-workspace", depth: 1, dir: true, open: false, icon: "book-marked", meta: "read-only" },
		{ path: "monitors", name: "monitors", depth: 0, dir: true, open: false },
		{ path: "sources", name: "sources", depth: 0, dir: true, open: false },
	];
	let pq = $state("");
	$effect(() => {
		pq = panelQuery;
	});
	const visibleNodes = $derived(empty ? [] : pq.trim() ? panelNodes.filter((n) => n.name.toLowerCase().includes(pq.trim().toLowerCase())) : panelNodes);

	// FileFinder
	let finding = $state("");
	$effect(() => {
		finding = query;
	});
	const finderGroups = $derived<FileFinderGroup[]>(
		finding.trim()
			? [
					{ id: "workspace", title: "Workspace files", hits: [{ id: "ws:uploads/reading-list.md", name: "reading-list.md", dir: "uploads" }] },
					{ id: "atlas", title: "atlas", hits: [{ id: "repo:atlas/README.md", name: "README.md" }, { id: "repo:atlas/docs/README.md", name: "README.md", dir: "docs" }] },
				]
			: [],
	);

	// FileDialog
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	let mode = $state<"preview" | "edit">("preview");
	let isDirty = $state(false);
	$effect(() => {
		mode = dialogMode as "preview" | "edit";
	});
	$effect(() => {
		isDirty = dirty;
	});
</script>

{#if kind === "FileTree"}
	{#if tone === "dark"}
		<div class="w-[260px] rounded-(--r-3) bg-bg p-[8px]">
			<FileTree tone="dark" {nodes} {busy} selection={picked} onpick={pick} ondelete={() => (last = `delete ${[...picked].join(", ")}`)} onclear={() => picked.clear()} onselect={(path) => (last = `open ${path}`)} ontoggle={toggle} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} onrowpointerdown={(node) => (last = `press ${node.path}`)} />
		</div>
	{:else}
		<div class="paper w-[260px] rounded-(--r-3) border border-line bg-(--panel) p-[8px] text-fg">
			{#if browseOnly}
				<FileTree {nodes} {selected} label="Files, browse only" onselect={(path) => (selected = path)} ontoggle={toggle} />
			{:else}
				<FileTree {nodes} {selected} onselect={(path) => (selected = path)} ontoggle={toggle} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} />
			{/if}
		</div>
	{/if}
{:else if kind === "FileTreeSection"}
	<div class="flex w-[320px] flex-col gap-0.5 rounded-(--r-3) border border-line bg-(--panel) p-2 text-fg">
		<FileTreeSection title="Workspace files">
			<FileTree icons label="Workspace files" nodes={workspaceNodes} onselect={(path) => (last = `open ${path}`)} ontoggle={() => {}} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} />
		</FileTreeSection>
		{#if empty}
			<FileTreeSection title="Repositories" count={0}>
				<p class="m-0 px-2 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">No repository is in the workspace yet. Add one, and its files can be read here.</p>
			</FileTreeSection>
		{:else}
			<FileTreeSection title="Repositories" count={3}>
				<FileTree icons label="Repositories" nodes={repoNodes} selected={reading} {busy} onselect={(path) => (reading = path)} ontoggle={fold} onadd={add} />
			</FileTreeSection>
		{/if}
	</div>
{:else if kind === "RepoFileHead"}
	<div class={narrow ? "w-[360px] max-w-full border border-line bg-(--panel) text-fg" : "w-full max-w-[860px] border border-line bg-(--panel) text-fg"}>
		<RepoFileHead
			crumbs={repoState === "long" ? ["atlas", "apps", "web", "src", "lib", "components", "billing", "a-very-long-file-name-that-does-not-fit.svelte"] : ["atlas", "docs", "design", "README.md"]}
			branch={repoState === "long" ? "release/2026-10" : "main"}
			href="https://github.com/northport/atlas/blob/main/docs/design/README.md"
			{adding}
			onadd={viewer ? undefined : say("add to canvas")}
			onfiles={narrow ? say("open the tree") : undefined}
		/>
	</div>
{:else if kind === "FileFinder"}
	<div class="flex h-[260px] w-[460px] max-w-full items-start justify-end">
		<FileFinder variant={finder === "palette" ? "palette" : "field"} inline class="w-[260px]" query={finding} groups={finderGroups} onquery={(value) => (finding = value)} onpick={(id) => ((last = `open ${id}`), (finding = ""))} />
	</div>
{:else}
	<button type="button" class="h-9 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) text-fg" onclick={() => (shown = true)}>Open notes.md</button>
	{#if shown}
		<FileDialog
			name="notes.md"
			location="development/notes.md"
			kind="Markdown"
			{mode}
			onmode={(m) => (mode = m)}
			dirty={isDirty}
			onsave={() => ((isDirty = false), (last = "saved"))}
			onbeside={say("open beside")}
			onclose={() => (shown = false)}
			facts={{ where: "Development board · doc “Rethinking the board”", edited: "2 h ago by you", refs: [{ id: "doc_1", label: "Rethinking the board", icon: "file-text" }], openNow: "Doc “Rethinking the board”, its chat “Pain points”" }}
			uses={[{ id: "chat", label: "Attach to chat", detail: "Pain points", icon: "paperclip" }, { id: "doc", label: "Add to this doc", icon: "file-text" }]}
			onuse={(id) => (last = `use ${id}`)}
			oncopy={say("copy path")}
		>
			<textarea class="h-full min-h-[240px] w-full resize-none border-0 bg-transparent p-4 font-mono text-(length:--text-sm)/(--lh) text-fg outline-none" readonly={mode === "preview"} oninput={() => (isDirty = true)}>{"# Notes\n\n- Start from the doc."}</textarea>
		</FileDialog>
	{/if}
{/if}
{#if last}<p class="m-0 mt-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-catalog-event>last: {last}</p>{/if}
