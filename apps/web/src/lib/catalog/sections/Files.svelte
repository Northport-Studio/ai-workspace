<script lang="ts">
	import { FileTree, type FileTreeNode } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let open = $state(true);
	let selected = $state("uploads/report.md");
	let last = $state("nothing yet");
	let busy = $state<string | null>(null);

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
</script>

<Demo name="FileTree" note="hover a row: + adds it to the canvas (⌘/Ctrl+Enter), ⋯ opens its menu (also right-click and the menu key); a dot marks a file that is on the canvas · last: {last}" surface="deep">
	<div class="w-[230px] rounded-[8px] bg-bg-deep p-[8px]">
		<FileTree tone="dark" {nodes} {busy} onselect={(path) => (last = `open ${path}`)} ontoggle={toggle} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} ondragstart={(node) => (last = `drag ${node.path}`)} />
	</div>
	<div class="paper w-[230px] rounded-[8px] border border-paper-line bg-paper-white p-[8px] text-ink">
		<FileTree {nodes} {selected} onselect={(path) => (selected = path)} ontoggle={toggle} onadd={add} onmenu={(node) => (last = `menu ${node.path}`)} />
	</div>
	<div class="paper w-[230px] rounded-[8px] border border-paper-line bg-paper-white p-[8px] text-ink">
		<FileTree {nodes} {selected} label="Files, browse only" onselect={(path) => (selected = path)} ontoggle={toggle} />
	</div>
</Demo>
