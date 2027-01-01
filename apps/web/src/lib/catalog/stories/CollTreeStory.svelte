<script lang="ts">
	import { Tree, TreeBranch, type TreeNode } from "@yard/shared/ui";

	let { rounded = false, focused = false, branch = false, level = 0 }: { rounded?: boolean; focused?: boolean; branch?: boolean; level?: number } = $props();

	const nodes: TreeNode[] = [
		{
			id: "apps",
			label: "apps",
			children: [
				{ id: "web", label: "web", children: [{ id: "app.html", label: "app.html" }, { id: "vite.config.ts", label: "vite.config.ts" }] },
				{ id: "runner", label: "runner", children: [{ id: "main.ts", label: "main.ts" }] },
			],
		},
		{ id: "packages", label: "packages", children: [{ id: "pane", label: "pane", children: [{ id: "pane.css", label: "pane.css" }] }] },
		{ id: "README.md", label: "README.md", icon: "file-text" },
	];

	// ui-state: the story's open folders and selected row, so twisties and arrow keys can be tried on the canvas.
	let expanded = $state<string[]>(["apps", "web"]);
	// ui-state: see above.
	let selected = $state("vite.config.ts");
	const ontoggle = (id: string) => (expanded = expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id]);
	const onselect = (id: string) => (selected = id);
</script>

{#if branch}
	<!-- One branch on its own, at a given depth: what Tree draws for each level. -->
	<div class="p-tree" role="tree" aria-label="One branch">
		<TreeBranch nodes={nodes[0]?.children ?? []} {expanded} {selected} {level} {ontoggle} {onselect} />
	</div>
{:else}
	<Tree label="Files" {nodes} {expanded} {selected} {rounded} {focused} {ontoggle} {onselect} />
{/if}
