<script lang="ts">
	import { AddMenu, Button, EdgeLayer, SpecBlock, SpecPanel, linkEdgePath, type AddTile, type CanvasEdge, type SpecLink } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");

	/** A stand-in for a sketch pasted into a spec: a grid of tiles, two of them selected. */
	const SKETCH = `data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 110"><rect width="320" height="110" fill="gray" fill-opacity="0.08"/>${[0, 1, 2, 3]
			.flatMap((col) => [0, 1].map((row) => `<rect x="${16 + col * 74}" y="${12 + row * 46}" width="62" height="36" rx="3" fill="gray" fill-opacity="${(col + row) % 3 === 1 ? 0.45 : 0.18}" stroke="${(col + row) % 3 === 1 ? "black" : "none"}" stroke-opacity="0.7" stroke-width="2"/>`))
			.join("")}</svg>`,
	)}`;

	const LINKS: SpecLink[] = [
		{ id: "a", kind: "Note", title: "Bulk select in the asset library" },
		{ id: "b", kind: "Link", title: "Support thread #4471" },
		{ id: "c", kind: "Prototype", title: "Bulk select, round 2, 4 screens" },
		{ id: "d", title: "BulkBar.svelte:1-6", mono: true },
	];
	let links = $state(LINKS);
	let picking = $state(false);

	const TILES: AddTile[] = [
		{ id: "note", name: "Note, upload or link", icon: "note", detail: "Anything you want to keep. Pasting onto the board does the same.", more: [{ id: "upload", label: "Upload files" }, { id: "link", label: "Link" }] },
		{ id: "repo", name: "Repository", icon: "repo", detail: "A repository of this workspace, to read or to give projects as a worktree." },
		{ id: "prototype", name: "Prototype", icon: "layers", detail: "The agent mocks a change on your own pages. You review the screens, then make a spec from them." },
		{ id: "spec", name: "Spec", icon: "file-text", detail: "A document for one piece of work. Link blocks to it, then make a project from it." },
		{ id: "stat", name: "Stat", icon: "table", detail: "Ask a question of a database. It stays on the board as a number, graph or table." },
		{ id: "monitor", name: "Monitor", icon: "activity", detail: "Draft flows, cron monitors and environments from a repository, or show one that is running.", more: [{ id: "flow", label: "Flow" }, { id: "cron", label: "Cron monitor" }, { id: "environment", label: "Environment" }] },
	];

	// A spec and the two blocks it is about: thin lines with a dot at each end, no arrow and no label. A connector being dragged is dashed.
	const SPEC = { x: 300, y: 20, w: 200, h: 96 };
	const edges: CanvasEdge[] = [
		{ id: "t1", kind: "link", thin: true, ...linkEdgePath(SPEC, { x: 20, y: 10, w: 180, h: 50 }) },
		{ id: "t2", kind: "link", thin: true, ...linkEdgePath(SPEC, { x: 20, y: 90, w: 180, h: 50 }) },
		{ id: "t3", kind: "link", thin: true, pending: true, ...linkEdgePath(SPEC, { x: 600, y: 120, w: 0, h: 0 }) },
		{ id: "l1", kind: "link", label: "depends on", ...linkEdgePath({ x: 20, y: 170, w: 180, h: 40 }, { x: 300, y: 170, w: 200, h: 40 }) },
	];
</script>




