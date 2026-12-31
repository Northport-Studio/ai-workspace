<script lang="ts">
	import { FileFinder, FileTree, type FileFinderGroup, type FileTreeNode } from "@yard/shared/ui";
	import { SvelteSet } from "svelte/reactivity";

	let {
		kind = "FileTree",
		tone = "paper",
		folderOpen = true,
		browseOnly = false,
		over = false,
		blocked = false,
		hint = "Drop it on the canvas",
		query = "read",
		viewer = false,
		narrow = false,
		adding = false,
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
		query?: string;
		viewer?: boolean;
		narrow?: boolean;
		adding?: boolean;
	} = $props();

	let last = $state("");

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
{:else if kind === "FileFinder"}
	<div class="flex h-[260px] w-[460px] max-w-full items-start justify-end">
		<FileFinder variant={finder === "palette" ? "palette" : "field"} inline class="w-[260px]" query={finding} groups={finderGroups} onquery={(value) => (finding = value)} onpick={(id) => ((last = `open ${id}`), (finding = ""))} />
	</div>
{/if}
{#if last}<p class="m-0 mt-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-catalog-event>last: {last}</p>{/if}
