<script lang="ts">
	import { FileDialog, FileDragGhost, FileFinder, FilesPanel, FileTree, FileTreeSection, RepoFileHead, type FileFinderGroup, type FileTreeNode } from "@yard/shared/ui";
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

	// The Files panel beside the sidebar: each board's folder, uploads, the repositories (read-only), monitors, sources.
	let panelQuery = $state("");
	const panelNodes: FileTreeNode[] = [
		{ path: "development", name: "development", depth: 0, dir: true, open: true, meta: "board" },
		{ path: "development/rethinking-the-board.md", name: "rethinking-the-board.md", depth: 1, dir: false, icon: "file-text" },
		{ path: "development/prototypes", name: "prototypes", depth: 1, dir: true, open: false },
		{ path: "development/research", name: "research", depth: 1, dir: true, open: false },
		{ path: "uploads", name: "uploads", depth: 0, dir: true, open: true },
		{ path: "uploads/sketch.png", name: "sketch.png", depth: 1, dir: false, meta: "182 KB" },
		{ path: "repos", name: "repos", depth: 0, dir: true, open: true },
		{ path: "repos/ai-workspace", name: "ai-workspace", depth: 1, dir: true, open: false, icon: "repo", meta: "read-only" },
		{ path: "monitors", name: "monitors", depth: 0, dir: true, open: false },
		{ path: "sources", name: "sources", depth: 0, dir: true, open: false },
	];
	// The file dialog over the page.
	let dialogOpen = $state(false);
	let dialogMode = $state<"preview" | "edit">("preview");
	let dialogDirty = $state(false);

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







