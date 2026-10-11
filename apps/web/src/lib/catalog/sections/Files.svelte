<script lang="ts">
	import { FileDragGhost, FileFinder, FileTree, FileTreeSection, RepoFileHead, type FileFinderGroup, type FileTreeNode } from "@yard/shared/ui";
	import { SvelteSet } from "svelte/reactivity";
	import Demo from "../Demo.svelte";

	let open = $state(true);
	let selected = $state("uploads/report.md");
	let last = $state("nothing yet");
	let busy = $state<string | null>(null);
	/** Picked in the dark tree: Cmd/Ctrl-click adds or takes out, a plain click picks one. */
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
		{ path: "uploads", name: "uploads/", depth: 0, dir: true, open },
		...(open
			? [
					{ path: "uploads/report.md", name: "report.md", depth: 1, dir: false, badge: "A" as const },
					{ path: "uploads/sketch.png", name: "sketch.png", depth: 1, dir: false, onCanvas: true },
					{ path: "uploads/a-very-long-file-name-that-does-not-fit-the-column.csv", name: "a-very-long-file-name-that-does-not-fit-the-column.csv", depth: 1, dir: false, badge: "M" as const },
				]
			: []),
		{ path: "README.md", name: "README.md", depth: 0, dir: false },
	]);

	const toggle = (path: string) => {
		if (path === "uploads") open = !open;
	};

	function add(path: string) {
		busy = path;
		last = `add ${path}`;
		setTimeout(() => (busy = null), 600);
	}

	// The Files page: the workspace's own files, then its repositories, each unfolded to its files.
	const folded = new SvelteSet(["atlas", "atlas/docs"]);
	let reading = $state("atlas/docs/README.md");
	const fold = (key: string) => void (folded.delete(key) || folded.add(key));
	const workspaceNodes: FileTreeNode[] = [
		{ path: "canvas", name: "canvas", depth: 0, dir: true, open: false, meta: "7" },
		{ path: "uploads", name: "uploads", depth: 0, dir: true, open: false, meta: "12" },
		{ path: "notes.md", name: "notes.md", depth: 0, dir: false, icon: "file-text", onCanvas: true },
	];
	const repoNodes = $derived<FileTreeNode[]>([
		{ path: "atlas", name: "atlas", depth: 0, dir: true, open: folded.has("atlas"), icon: "repo", meta: "main" },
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
		{ path: "design-system", name: "design-system", depth: 0, dir: true, open: true, icon: "repo", meta: "Cloning…" },
		{ path: "design-system/", name: "Listing files…", depth: 1, dir: false, note: "plain" },
		{ path: "billing", name: "billing", depth: 0, dir: true, open: true, icon: "repo", meta: "release/2" },
		{ path: "billing/", name: "The runner is offline.", depth: 1, dir: false, note: "error" },
	]);

	let finding = $state("read");
	const finderGroups = $derived<FileFinderGroup[]>(
		finding.trim()
			? [
					{ id: "workspace", title: "Workspace files", hits: [{ id: "ws:uploads/reading-list.md", name: "reading-list.md", dir: "uploads" }] },
					{ id: "atlas", title: "atlas", hits: [{ id: "repo:atlas/README.md", name: "README.md" }, { id: "repo:atlas/docs/README.md", name: "README.md", dir: "docs" }] },
				]
			: [],
	);
</script>

<Demo name="FileTree" note="hover a row: + adds it to the canvas (⌘/Ctrl+Enter), ⋯ opens its menu (also right-click and the menu key); a dot marks a file that is on the canvas; the dark tree takes several rows (⌘/Ctrl-click, Shift-click, Delete, Escape); last: {last}" surface="deep">
	<div class="w-[230px] rounded-panel bg-bg p-[8px]">
		<FileTree tone="dark" {nodes} {busy} selection={picked} onpick={pick} ondelete={() => (last = `delete ${[...picked].join(", ")}`)} onclear={() => picked.clear()} onselect={(path) => (last = `open ${path}`)} ontoggle={toggle} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} onrowpointerdown={(node) => (last = `press ${node.path}`)} />
	</div>
	<div class="paper w-[230px] rounded-panel border border-line bg-surface p-[8px] text-fg">
		<FileTree {nodes} {selected} onselect={(path) => (selected = path)} ontoggle={toggle} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} />
	</div>
	<div class="paper w-[230px] rounded-panel border border-line bg-surface p-[8px] text-fg">
		<FileTree {nodes} {selected} label="Files, browse only" onselect={(path) => (selected = path)} ontoggle={toggle} />
	</div>
</Demo>

<Demo name="FileDragGhost" note="a sidebar row being dragged (pointer events): away from the canvas; over the canvas, where letting go adds it; over a read-only canvas" surface="deep">
	<div class="w-[280px]">
		<FileDragGhost inline x={0} y={0} name="uploads/report.md" hint="Drop it on the canvas" />
	</div>
	<div class="w-[280px]">
		<FileDragGhost inline x={0} y={0} name="uploads/sketch.png" over hint="Release to add it to the canvas" />
	</div>
	<div class="w-[280px]">
		<FileDragGhost inline x={0} y={0} name="main.rs" over tone="blocked" hint="The runner is offline: the canvas is read-only" />
	</div>
</Demo>

<Demo name="FileTreeSection" note="the column of the Files page: the workspace's own files, then its repositories with the branch each is read at; a repository lists its files when it is unfolded, and says so while it does or when it cannot; + on a file adds it to the canvas; last: {last}" surface="paper">
	<div class="flex w-[320px] flex-col gap-0.5 rounded-panel border border-line bg-surface p-2 text-fg">
		<FileTreeSection title="Workspace files">
			<FileTree icons label="Workspace files" nodes={workspaceNodes} onselect={(path) => (last = `open ${path}`)} ontoggle={() => {}} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} />
		</FileTreeSection>
		<FileTreeSection title="Repositories" count={3}>
			<FileTree icons label="Repositories" nodes={repoNodes} selected={reading} {busy} onselect={(path) => (reading = path)} ontoggle={fold} onadd={add} />
		</FileTreeSection>
	</div>
	<div class="flex w-[320px] flex-col gap-0.5 rounded-panel border border-line bg-surface p-2 text-fg">
		<FileTreeSection title="Repositories" count={0}>
			<p class="m-0 px-2 py-1.5 text-small text-fg-muted">No repository is on a board yet. Add one to a board, and its files can be read here.</p>
		</FileTreeSection>
	</div>
</Demo>

<Demo name="RepoFileHead" note="over a repository file on the Files page: where it is, its branch, that it is only read here; for a viewer without Add to canvas; in a narrow window with the button that opens the tree; last: {last}" surface="paper" column>
	<div class="w-full max-w-[860px] border border-line bg-surface text-fg">
		<RepoFileHead crumbs={["atlas", "docs", "design", "README.md"]} branch="main" href="https://github.com/northport/atlas/blob/main/docs/design/README.md" onadd={() => (last = "add to canvas")} />
	</div>
	<div class="w-full max-w-[860px] border border-line bg-surface text-fg">
		<RepoFileHead crumbs={["atlas", "apps", "web", "src", "lib", "components", "billing", "a-very-long-file-name-that-does-not-fit.svelte"]} branch="release/2026-10" href="https://github.com/northport/atlas" adding onadd={() => {}} />
	</div>
	<div class="w-[360px] max-w-full border border-line bg-surface text-fg">
		<RepoFileHead crumbs={["atlas", "README.md"]} branch="main" href="https://github.com/northport/atlas/blob/main/README.md" onfiles={() => (last = "open the tree")} />
	</div>
</Demo>

<Demo name="FileFinder" note="type a part of a file's name: the matches are listed by where they are (arrow keys, Enter, Escape); empty until something is typed; last: {last}" surface="deep">
	{#snippet children(theme)}
		<!-- The list hangs from the field's right edge, as in the head of the Files page. -->
		<div class="flex h-[260px] w-[460px] max-w-full items-start justify-end">
			<FileFinder class="w-[260px]" query={theme === "light" ? finding : ""} groups={finderGroups} onquery={(value) => (finding = value)} onpick={(id) => ((last = `open ${id}`), (finding = ""))} />
		</div>
	{/snippet}
</Demo>
