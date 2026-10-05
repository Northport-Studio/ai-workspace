<script lang="ts">
	/*
	 * What can be done with one row of a file tree: open it, put it on a
	 * canvas, copy or move it between a project and the workspace. The same
	 * menu in every tree; what it offers depends on where the file lives.
	 */
	import { Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { isImagePath, type CodeRoot } from "#lib/code/roots.ts";
	import type { WorkspaceFiles } from "./files.svelte.ts";

	interface Props {
		files: WorkspaceFiles;
		root: CodeRoot;
		node: { path: string; dir: boolean };
		/** The row the menu hangs off. */
		anchor: HTMLElement | null;
		/** "Open in Files", where the tree is not the Files view itself. */
		onopen?: () => void;
		/** "Extract as code block", where the tree is a repository's explorer on a canvas. */
		onextract?: () => void;
		onclose: () => void;
	}

	let { files, root, node, anchor, onopen, onextract, onclose }: Props = $props();

	/** Second step: which project. */
	let pick = $state<"copy" | "move" | "canvas" | null>(null);
	/** Set while the first step hands over to the second: that press must not close the menu. */
	let handing = false;

	const inProject = $derived(root.scope === "container" || root.scope === "worktree");
	const ownCanvas = $derived(files.canvasFor(root));
	/** Projects this could go to: every open one but the file's own. */
	const projects = $derived(files.projects.filter((project) => !(inProject && project.slug === root.container)));
	const movable = $derived(files.canMoveFrom(root));
	const source = $derived({ root, path: node.path, dir: node.dir });

	function step(next: typeof pick) {
		handing = true;
		pick = next;
	}

	function close() {
		if (handing) {
			handing = false;
			return;
		}
		onclose();
	}

	function toggleToCanvas() {
		handing = true;
		files.setCopiesToCanvas(!files.copiesToCanvas);
	}

	function toProject(slug: string) {
		const mode = pick;
		if (mode === "canvas") void files.addToCanvas(source, { canvas: slug });
		else void files.transfer(source, { scope: "container", container: slug }, mode === "move");
	}
</script>

<!-- Keyed: the second step is a menu of its own, focused on its first row. -->
{#key pick}
	<Menu {anchor} placement="bottom-start" label={pick ? "Choose a project" : `Actions for ${node.path.split("/").pop()}`} onclose={close}>
		{#if pick}
			<span class="px-[8px] pb-[4px] pt-[6px] font-mono text-[10px] font-medium uppercase tracking-[.06em] text-fg-4">{pick === "copy" ? "Copy to project" : pick === "move" ? "Move to project" : "Add to the canvas of"}</span>
			{#each projects as project (project.id)}
				<MenuItem onselect={() => toProject(project.slug)}>{project.title}</MenuItem>
			{/each}
		{:else}
			{#if onopen && !node.dir}
				<MenuItem onselect={onopen}>Open in Files</MenuItem>
			{/if}
			{#if !files.canEdit}
				<MenuItem disabled onselect={() => {}}>{files.readOnlyReason ?? "Read-only."}</MenuItem>
			{:else}
				{#if !node.dir}
					{#if onextract}
						<MenuItem onselect={onextract}>Extract as code block</MenuItem>
						<MenuItem onselect={() => void files.addToCanvas(source)}>Add to canvas as a file</MenuItem>
					{:else}
						<MenuItem onselect={() => void files.addToCanvas(source)}>Add to canvas</MenuItem>
					{/if}
					{#if isImagePath(node.path)}
						<MenuItem onselect={() => void files.useAsLogo(root, node.path)}>Use as workspace logo</MenuItem>
					{/if}
					{#if ownCanvas !== null}
						<MenuItem onselect={() => void files.addToCanvas(source, { canvas: null })}>Add to workspace canvas</MenuItem>
					{:else if projects.length === 1}
						<MenuItem onselect={() => void files.addToCanvas(source, { canvas: projects[0]!.slug })}>Add to canvas of {projects[0]!.title}</MenuItem>
					{:else if projects.length > 1}
						<MenuItem onselect={() => step("canvas")}>Add to project canvas ▸</MenuItem>
					{/if}
					<MenuDivider />
				{/if}
				{#if root.scope !== "workspace"}
					<MenuItem onselect={() => void files.transfer(source, { scope: "workspace" })}>Copy to workspace</MenuItem>
					{#if movable}
						<MenuItem onselect={() => void files.transfer(source, { scope: "workspace" }, true)}>Move to workspace</MenuItem>
					{/if}
					<!-- A choice for the two rows above, not an action: the menu stays open. Remembered on this browser. -->
					<span class="contents" data-menu-to-canvas>
						<MenuItem checked={files.copiesToCanvas} onselect={toggleToCanvas}><span class="text-[12px] text-fg-3">Add to the workspace canvas</span></MenuItem>
					</span>
				{/if}
				{#if !inProject}
					{#if projects.length === 1}
						<MenuItem onselect={() => void files.transfer(source, { scope: "container", container: projects[0]!.slug })}>Copy to project ▸ {projects[0]!.title}</MenuItem>
						{#if movable}
							<MenuItem onselect={() => void files.transfer(source, { scope: "container", container: projects[0]!.slug }, true)}>Move to project ▸ {projects[0]!.title}</MenuItem>
						{/if}
					{:else if projects.length > 1}
						<MenuItem onselect={() => step("copy")}>Copy to project ▸</MenuItem>
						{#if movable}
							<MenuItem onselect={() => step("move")}>Move to project ▸</MenuItem>
						{/if}
					{:else if root.scope === "workspace"}
						<MenuItem disabled onselect={() => {}}>No project to copy to yet</MenuItem>
					{/if}
				{/if}
			{/if}
		{/if}
	</Menu>
{/key}
