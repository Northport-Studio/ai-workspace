<script lang="ts">
	import { ConflictContext, ConflictFilePick, ConflictHunk, ConflictList, FileTree, type ConflictListItem, type DiffLine, type FileTreeNode, type HunkPick } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	const items: ConflictListItem[] = [
		{ id: "cfl_1", name: "launch-plan.md", path: "canvas/launch-plan.md", kind: "text", sides: 'Project "Grid dates" and The workspace', when: "2m ago" },
		{ id: "cfl_2", name: "hero.png", path: "uploads/hero.png", kind: "image", sides: 'Project "Hero art" and The workspace', when: "1h ago" },
		{ id: "cfl_3", name: "export.zip", path: "uploads/export.zip", kind: "binary", sides: "Agent and Alex Kim", when: "yesterday" },
	];
	let active = $state<string | null>("cfl_1");

	const tree: FileTreeNode[] = [
		{ path: "canvas", name: "canvas/", depth: 0, dir: true, open: true },
		{ path: "canvas/launch-plan.md", name: "launch-plan.md", depth: 1, dir: false, badge: "C" },
		{ path: "canvas/notes.md", name: "notes.md", depth: 1, dir: false, badge: "M" },
	];

	const ours: DiffLine[] = [
		{ type: "del", text: "Date: May" },
		{ type: "add", text: "Date: June 3" },
	];
	const theirs: DiffLine[] = [
		{ type: "del", text: "Date: May" },
		{ type: "add", text: "Date: July 1, after the beta" },
		{ type: "add", text: "Owner: Sam" },
	];
	let pick = $state<HunkPick>(null);
	let text = $state("Date: June 3 (July 1 at the latest)\n");
	let editing = $state(false);
	let picked = $state("nothing yet");
</script>




